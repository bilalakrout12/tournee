// Devis à distance : le Mac copie dans le cloud ce dont l'iPhone a besoin pour faire un devis
// (entreprise, textes, apparence, numérotation, prestations, clients), puis reprend dans sa base
// les devis faits sur l'iPhone, avec le même numéro.
import { invoke } from "@tauri-apps/api/core";
import { nanoid } from "nanoid";

import { getCloud, isCloudReady, markQuoteAcceptedOnMac, markQuoteImported, putMac } from "src/utils/cloud";
import { generateClientCode } from "src/utils/client";
import { parseAppearance } from "src/utils/appearance";
import { parseDocumentTexts } from "src/utils/documents";
import { parseTemplates } from "src/utils/messages";
import { clientEmails } from "src/utils/tournee";
import { findClientFor } from "src/utils/link";
import { normClientName } from "src/utils/names";

// État de la dernière copie, affiché dans l'encart Tournée (page Factures)
export type MirrorStatus = { at: number | null; error: string };
let mirror: MirrorStatus = { at: null, error: "" };
const mirrorListeners = new Set<() => void>();
const setMirror = (m: MirrorStatus) => {
  mirror = m;
  mirrorListeners.forEach((l) => l());
};
export const subscribeMirror = (l: () => void) => {
  mirrorListeners.add(l);
  return () => {
    mirrorListeners.delete(l);
  };
};
export const getMirror = () => mirror;

const LOGO_MAX = 600_000; // un document Firestore est limité à 1 Mo
const lastKey = (orgId: string, part: string) => `tournee-mac-mirror:${orgId}:${part}`;

const decodeLogo = (logo: unknown): string | null => {
  if (!logo) return null;
  if (typeof logo === "string") return logo;
  if (Array.isArray(logo)) return new TextDecoder("utf-8").decode(new Uint8Array(logo));
  return null;
};

/** Logo en JPEG sur fond blanc (pour le PDF du connecteur Claude, qui n'a pas de canvas) */
const logoJpeg = (src: string | null): Promise<{ b64: string; w: number; h: number } | null> =>
  new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 480 / Math.max(img.naturalWidth || 480, img.naturalHeight || 360));
        const w = Math.max(1, Math.round((img.naturalWidth || 480) * k));
        const h = Math.max(1, Math.round((img.naturalHeight || 360) * k));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d");
        if (!g) return resolve(null);
        g.fillStyle = "#FFFFFF";
        g.fillRect(0, 0, w, h);
        g.drawImage(img, 0, 0, w, h);
        resolve({ b64: c.toDataURL("image/jpeg", 0.9).split(",")[1], w, h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** N'écrit que ce qui a changé depuis la dernière copie */
const putIfChanged = async (orgId: string, part: string, data: Record<string, unknown>) => {
  const json = JSON.stringify(data);
  try {
    if (localStorage.getItem(lastKey(orgId, part)) === json) return;
  } catch {
    /* stockage indisponible : on écrit quand même */
  }
  if (await putMac(part, data)) {
    try {
      localStorage.setItem(lastKey(orgId, part), json);
    } catch {
      /* rien */
    }
  }
};

export const pushMirror = async (organizationId: string) => {
  if (!isCloudReady()) return;
  try {
    await pushMirrorNow(organizationId);
    setMirror({ at: Date.now(), error: "" });
  } catch (error: any) {
    console.error("Copie des réglages pour l'iPhone :", error);
    setMirror({ at: mirror.at, error: String(error?.message || error) });
  }
};

const pushMirrorNow = async (organizationId: string) => {
  const org = await invoke<any>("get_organization", { organizationId });
  if (!org) return;
  const logo = decodeLogo(org.logo);
  const appearance = parseAppearance(org.pdf_appearance);
  // La police importée (fichier entier) reste sur le Mac ; l'iPhone utilise une police standard
  const { customFontRegular: _r, customFontBold: _b, ...appearanceLight } = appearance as any;
  await putIfChanged(organizationId, "org", {
    organizationId,
    name: org.name || "",
    address: org.address || "",
    email: org.email || "",
    phone: org.phone || "",
    website: org.website || "",
    registrationNumber: org.registration_number || "",
    vatin: org.vatin || "",
    bankName: org.bank_name || "",
    iban: org.iban || "",
    currency: org.currency || "EUR",
    logo: logo && logo.length <= LOGO_MAX ? logo : null,
    logoJpeg: await logoJpeg(logo),
    texts: parseDocumentTexts(org.document_texts),
    messages: parseTemplates(org.message_templates),
    appearance: appearanceLight,
    quoteNumberFormat: org.quoteNumberFormat || "DEV-{year}-{number}",
    quoteNumberCounter: Number(org.quoteNumberCounter) || 0,
  });
  const services = await invoke<any[]>("get_services", { organizationId });
  await putIfChanged(organizationId, "services", {
    list: (services || []).map((s) => ({
      id: s.id,
      name: s.name || "",
      description: s.description || "",
      unit: s.unit || "",
      price: (Number(s.unitPrice) || 0) / 100,
    })),
  });
  const clients = await invoke<any[]>("get_clients", { organizationId });
  await putIfChanged(organizationId, "clients", {
    list: (clients || []).map((c) => ({
      id: c.id,
      name: c.name || "",
      civility: c.civility || "",
      address: c.address || "",
      email: clientEmails(c)[0] || "",
      phone: c.phone || "",
    })),
  });
};

let importing = false;
/** Date « AAAA-MM-JJ » de l'iPhone → millisecondes (aujourd'hui si illisible) */
const msOf = (iso: unknown, fallback: number | null) => {
  const t = new Date(String(iso || "")).getTime();
  return Number.isFinite(t) ? t : fallback;
};
/** Reprend dans la base du Mac les devis faits sur l'iPhone ; renvoie le nombre de devis repris */
export const importRemoteQuotes = async (organizationId: string): Promise<number> => {
  if (importing || !isCloudReady()) return 0;
  // Devis déjà repris puis acceptés sur l'iPhone : état « Accepté » dans le Mac
  for (const q of Object.values(getCloud().quotes) as any[]) {
    if (q.macId && q.acceptedAt && !q.macAccepted && q.organizationId === organizationId) {
      try {
        await invoke("update_invoice_state", { invoiceId: q.macId, state: "accepted" });
        await markQuoteAcceptedOnMac(q.id);
      } catch (error) {
        console.error("Devis accepté non reporté :", error);
      }
    }
  }
  const pending = Object.values(getCloud().quotes)
    .filter((q: any) => !q.macId && q.organizationId === organizationId && q.number)
    .sort((a: any, b: any) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  if (!pending.length) return 0;
  importing = true;
  let done = 0;
  const failures: string[] = [];
  try {
    const existing = await invoke<any[]>("get_invoices", { organizationId, kind: "quote" });
    for (const q of pending as any[]) {
      try {
        // Déjà repris (coupure réseau avant la marque) : on remet juste la marque
        const twin = (existing || []).find((inv) => inv.importKey === `iphone:${q.id}`);
        if (twin) {
          await markQuoteImported(q.id, twin.id);
          continue;
        }
        let clientId = q.client?.macId || null;
        if (clientId) {
          const found = await invoke<any>("get_client", { clientId }).catch(() => null);
          if (!found) clientId = null;
        }
        if (!clientId) {
          // « Nouveau client » sur l'iPhone, mais déjà connu ici : pas de doublon
          const known = await invoke<any[]>("get_clients", { organizationId });
          const match = findClientFor(q.client || {}, known || []);
          if (match.kind === "match") clientId = match.client.id;
        }
        if (!clientId) {
          const created = await invoke<any>("create_client", {
            client: {
              id: nanoid(),
              organizationId,
              name: normClientName(q.client?.name || "Client", q.client?.civility).name || "Client",
              code: generateClientCode(q.client?.name || "Client"),
              address: q.client?.address || null,
              emails: JSON.stringify(q.client?.email ? [q.client.email] : []),
              phone: q.client?.phone || null,
              website: null,
              registration_number: null,
              vatin: null,
              civility: normClientName(q.client?.name || "Client", q.client?.civility).civility || null,
            },
          });
          clientId = created.id;
        }
        const details = q.details || {};
        const cents = Math.round((Number(details.pricePerPassage) || 0) * 100);
        const created = await invoke<any>("create_invoice", {
          invoice: {
            id: nanoid(),
            organizationId,
            number: q.number,
            state: q.acceptedAt ? "accepted" : q.sentAt ? "sent" : "draft",
            clientId,
            date: msOf(q.date, Date.now()),
            dueDate: q.validUntil ? msOf(q.validUntil, null) : null,
            currency: q.currency || "EUR",
            customerNotes: q.notes || null,
            overdueCharge: 0,
            total: cents,
            taxTotal: 0,
            subTotal: cents,
            lineItems: [],
            kind: "quote",
            subject: q.subject || null,
            quoteDetails: JSON.stringify({
              serviceId: details.serviceId || null,
              title: details.title || "",
              included: details.included || "",
              pricePerPassage: Number(details.pricePerPassage) || 0,
              schedule: details.schedule || [],
            }),
            importKey: `iphone:${q.id}`,
          },
        });
        await markQuoteImported(q.id, created.id);
        if (q.acceptedAt) await markQuoteAcceptedOnMac(q.id);
        done += 1;
      } catch (error: any) {
        // Un devis en échec ne bloque pas les suivants ; il sera retenté à la prochaine passe
        failures.push(`${q.number} : ${String(error?.message || error)}`);
      }
    }
  } finally {
    importing = false;
  }
  if (failures.length) throw new Error(failures.join(" ; "));
  return done;
};
