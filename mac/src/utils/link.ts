// Une seule liste de clients : chaque fiche piscine de l'iPhone est rattachée à un client du Mac (`macId`).
//
// - Rapprochement par e-mail ou téléphone, sinon par nom ; au moindre doute, rien n'est décidé :
//   la fiche est listée « à rattacher » dans la page Clients.
// - Une fiche sans équivalent crée le client sur le Mac.
// - Ensuite nom, téléphone et e-mail se suivent dans les deux sens. `macBase` garde les dernières valeurs
//   vues de chaque côté : seul ce qui a vraiment changé est reporté (le Mac l'emporte si les deux ont changé).
// - L'adresse du bassin peut différer de l'adresse de facturation : elle ne suit que si elles étaient
//   identiques, et jamais du Mac vers l'iPhone (le GPS de la fiche ne correspondrait plus).
import { invoke } from "@tauri-apps/api/core";
import { nanoid } from "nanoid";

import { generateClientCode } from "src/utils/client";
import { getCloud, isCloudReady, mergeCloudDoc } from "src/utils/cloud";
import { fullClientName, normClientName } from "src/utils/names";
import { clientEmails, nameTokens, simplify } from "src/utils/tournee";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const mail = (v: unknown) => str(v).toLowerCase();
const phone9 = (v: unknown) => {
  const d = str(v).replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
};
const familyWords = (name: string) =>
  normClientName(name)
    .name.split(/\s+/)
    .filter((w) => /\p{L}{3,}/u.test(w) && w === w.toLocaleUpperCase("fr-FR"))
    .map(simplify);

export type LinkMatch =
  | { kind: "match"; client: any }
  | { kind: "doubt"; candidates: any[] }
  | { kind: "none" };

/** Client du Mac correspondant à une fiche de l'iPhone */
export const findClientFor = (pool: any, clients: any[]): LinkMatch => {
  const tokens = nameTokens(str(pool.name));
  const sameName = clients.filter((c) => tokens && nameTokens(str(c.name)) === tokens);
  const contact = clients.filter(
    (c) =>
      (mail(pool.email) && clientEmails(c).some((e) => mail(e) === mail(pool.email))) ||
      (phone9(pool.phone) && phone9(c.phone) === phone9(pool.phone)),
  );
  if (contact.length === 1) return { kind: "match", client: contact[0] };
  if (contact.length > 1) {
    const both = contact.filter((c) => sameName.includes(c));
    return both.length === 1 ? { kind: "match", client: both[0] } : { kind: "doubt", candidates: contact };
  }
  if (sameName.length) {
    // Même nom, mais un téléphone ou un e-mail différent des deux côtés : peut-être quelqu'un d'autre
    const c = sameName[0];
    const conflict =
      (phone9(pool.phone) && phone9(c.phone)) || (mail(pool.email) && clientEmails(c).length > 0);
    return sameName.length === 1 && !conflict ? { kind: "match", client: c } : { kind: "doubt", candidates: sameName };
  }
  const family = familyWords(str(pool.name));
  const near = clients.filter((c) => familyWords(str(c.name)).some((w) => family.includes(w)));
  return near.length ? { kind: "doubt", candidates: near } : { kind: "none" };
};

type Side = { i: string; m: string };
type Base = { n: Side; p: Side; e: Side; a: Side };

const mapAddress = (v: string) => v.replace(/\s*,\s*/g, "\n");
const poolAddress = (v: string) => v.replace(/\s*\n+\s*/g, ", ");

/** Ce qu'il faut écrire de chaque côté pour qu'une fiche et son client se suivent */
export const planSync = (pool: any, client: any, shareName = true) => {
  const base: Base | null = pool.macBase && pool.macId === client.id ? pool.macBase : null;
  const toPool: Record<string, string> = {};
  const toMac: Record<string, string> = {};
  const emails = clientEmails(client);
  const now = {
    n: { i: str(pool.name), m: fullClientName(client).trim() },
    p: { i: str(pool.phone), m: str(client.phone) },
    // Une adresse de la fiche qui figure déjà parmi celles du client est considérée comme la même
    e: { i: str(pool.email), m: emails.find((x) => mail(x) === mail(pool.email)) || str(emails[0]) },
    a: { i: str(pool.address), m: str(client.address) },
  };
  const same = {
    n: (x: string, y: string) => normClientName(x).full === normClientName(y).full,
    p: (x: string, y: string) => x.replace(/\D/g, "") === y.replace(/\D/g, ""),
    e: (x: string, y: string) => mail(x) === mail(y),
    a: (x: string, y: string) => simplify(x) === simplify(y),
  };
  const field = { n: "name", p: "phone", e: "email", a: "address" } as const;
  (["n", "p", "e", "a"] as const).forEach((k) => {
    const { i, m } = now[k];
    if (same[k](i, m) || (k === "n" && !shareName)) return;
    if (!i || !m) {
      // Un côté est vide : on complète, sauf si c'est un effacement volontaire
      if (!i && !base?.[k]?.i) toPool[field[k]] = k === "a" ? poolAddress(m) : m;
      if (!m && !base?.[k]?.m) toMac[field[k]] = k === "a" ? mapAddress(i) : i;
      return;
    }
    if (!base?.[k]) return; // premier rattachement : deux valeurs différentes, on ne choisit pas
    const macMoved = !same[k](m, base[k].m);
    const poolMoved = !same[k](i, base[k].i);
    if (k === "a") {
      if (poolMoved && !macMoved && same.a(base.a.i, base.a.m)) toMac.address = mapAddress(i);
      return;
    }
    if (macMoved) toPool[field[k]] = m;
    else if (poolMoved) toMac[field[k]] = i;
  });
  // Champ vidé volontairement : l'ancienne valeur reste en mémoire, pour ne pas le remplir à nouveau
  const after = (k: keyof typeof field): Side => ({
    i: toPool[field[k]] ?? (now[k].i || base?.[k]?.i || ""),
    m: toMac[field[k]] ?? (now[k].m || base?.[k]?.m || ""),
  });
  const next: Base = { n: after("n"), p: after("p"), e: after("e"), a: after("a") };
  const baseChanged = !base || JSON.stringify(next) !== JSON.stringify({ n: base.n, p: base.p, e: base.e, a: base.a });
  return { toPool, toMac, base: next, baseChanged };
};

const macUpdates = (client: any, ch: Record<string, string>, oldEmail: string) => {
  const n = ch.name ? normClientName(ch.name) : null;
  const emails = clientEmails(client);
  return {
    name: n ? n.name || ch.name : (client.name ?? null),
    civility: n ? n.civility || null : (client.civility ?? null),
    code: client.code ?? null,
    address: ch.address ?? client.address ?? null,
    emails: JSON.stringify(
      ch.email ? [ch.email, ...emails.filter((e) => mail(e) !== mail(oldEmail) && mail(e) !== mail(ch.email))] : emails,
    ),
    phone: ch.phone ?? client.phone ?? null,
    website: client.website ?? null,
    registration_number: client.registration_number ?? null,
    vatin: client.vatin ?? null,
  };
};

const createFrom = async (organizationId: string, pool: any) => {
  const n = normClientName(str(pool.name) || "Client");
  return invoke<any>("create_client", {
    client: {
      id: nanoid(),
      organizationId,
      name: n.name || str(pool.name) || "Client",
      civility: n.civility || null,
      code: generateClientCode(n.name || str(pool.name)),
      address: str(pool.address) ? mapAddress(str(pool.address)) : null,
      emails: JSON.stringify(str(pool.email) ? [str(pool.email)] : []),
      phone: str(pool.phone) || null,
      website: null,
      registration_number: null,
      vatin: null,
    },
  });
};

export type LinkTodo = { poolId: string; name: string; candidates: string[] };
export type LinkReport = { linked: number; created: number; updated: number; todo: LinkTodo[] };
let report: LinkReport = { linked: 0, created: 0, updated: 0, todo: [] };
const listeners = new Set<() => void>();
export const subscribeLinks = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const getLinkReport = () => report;

const apply = async (pool: any, client: any, shareName: boolean) => {
  const { toPool, toMac, base, baseChanged } = planSync(pool, client, shareName);
  const macMoved = Object.keys(toMac).length > 0;
  if (macMoved) {
    await invoke("update_client", {
      clientId: client.id,
      updates: macUpdates(client, toMac, str(pool.macBase?.e?.m)),
    });
  }
  if (Object.keys(toPool).length || baseChanged || pool.macId !== client.id) {
    await mergeCloudDoc("pools", pool.id, { ...toPool, macId: client.id, macBase: base });
  }
  return macMoved || Object.keys(toPool).length > 0;
};

let running = false;
/** Une passe : rattache les fiches, crée les clients manquants, reporte les coordonnées modifiées */
export const syncLinks = async (organizationId: string): Promise<LinkReport> => {
  if (running || !isCloudReady()) return { linked: 0, created: 0, updated: 0, todo: report.todo };
  running = true;
  const r: LinkReport = { linked: 0, created: 0, updated: 0, todo: [] };
  try {
    const pools = (Object.values(getCloud().pools || {}) as any[]).filter((p) => p && !p.demo && str(p.name));
    const load = async () => (await invoke<any[]>("get_clients", { organizationId })) || [];
    let clients = await load();
    const missing: any[] = [];
    let here = 0;
    for (const pool of pools) {
      let client = pool.macId ? clients.find((c) => c.id === pool.macId) : undefined;
      if (pool.macId && !client) {
        // Client d'une autre entreprise du Mac : cette fiche ne nous concerne pas
        const elsewhere = await invoke<any>("get_client", { clientId: pool.macId }).catch(() => null);
        if (elsewhere) continue;
      }
      if (!client) {
        const m = findClientFor(pool, clients);
        if (m.kind === "match") {
          client = m.client;
          r.linked += 1;
        } else if (pool.active !== false) {
          // Client supprimé du Mac : on ne le recrée pas dans le dos de l'utilisateur
          if (m.kind === "none" && !pool.macId) missing.push(pool);
          else r.todo.push({ poolId: pool.id, name: str(pool.name), candidates: m.kind === "doubt" ? m.candidates.map((c) => c.id) : [] });
        }
      }
      if (!client) continue;
      here += 1;
      const id = client.id;
      const shareName = pools.filter((p) => p.macId === id || p.id === pool.id).length === 1;
      if (await apply(pool, client, shareName)) {
        r.updated += 1;
        clients = await load();
      }
    }
    if (missing.length) {
      // Plusieurs entreprises sur ce Mac : on ne crée que dans celle qui a déjà des clients piscine
      const orgs = (await invoke<any[]>("get_organizations")) || [];
      if (orgs.length <= 1 || here > 0) {
        for (const pool of missing) {
          const client = await createFrom(organizationId, pool);
          await apply(pool, client, true);
          r.created += 1;
        }
      }
    }
    report = r;
  } catch (error) {
    console.error("Rattachement des fiches :", error);
  } finally {
    running = false;
    listeners.forEach((l) => l());
  }
  return r;
};

/** Choix fait à la main dans la page Clients : client existant, ou null pour en créer un */
export const linkPool = async (organizationId: string, poolId: string, clientId: string | null) => {
  const pool = (getCloud().pools || {})[poolId];
  if (!pool) throw new Error("Fiche introuvable");
  const client = clientId ? await invoke<any>("get_client", { clientId }) : await createFrom(organizationId, pool);
  if (!client) throw new Error("Client introuvable");
  await apply({ ...pool, macBase: null }, client, true);
  report = { ...report, todo: report.todo.filter((x) => x.poolId !== poolId) };
  listeners.forEach((l) => l());
};
