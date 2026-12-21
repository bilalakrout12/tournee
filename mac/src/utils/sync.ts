// Base partagée : les clients, factures, devis et prestations du Mac sont copiés en entier dans le cloud
// (users/<uid>/mac_clients, mac_docs, mac_services) et les modifications faites ailleurs (connecteur
// Claude, iPhone) y sont reprises. Le Mac garde sa base locale pour travailler hors ligne ; il reste le
// seul à numéroter les factures (numérotation continue, obligation légale).
//
// Règles :
// - chaque document porte `by` (« mac », « claude », « iphone »), `updatedAt` (ISO) et `organizationId` ;
// - le Mac pousse ses lignes modifiées depuis la dernière synchronisation (empreinte locale) ;
// - il applique les documents modifiés ailleurs plus récents que sa dernière version connue ;
// - une facture émise (état autre que brouillon) ne change plus de contenu : seul son état peut évoluer ;
// - un refus est écrit dans le document (`syncError`) pour que l'auteur le voie.
import { invoke } from "@tauri-apps/api/core";
import { nanoid } from "nanoid";

import { getCloud, isCloudReady, mergeCloudDoc, putCloudDoc } from "src/utils/cloud";
import { generateInvoiceNumber } from "src/utils/invoice";
import { generateClientCode } from "src/utils/client";
import { normClientName } from "src/utils/names";

type Col = "mac_clients" | "mac_docs" | "mac_services";
// h : empreinte de la version envoyée ; t : date de la dernière version traitée ;
// x : refusé alors qu'il n'existe pas sur le Mac (à laisser tel quel dans le cloud, avec la raison)
type Mark = { h: string; t: string; x?: true };
type Marks = Record<string, Mark>;

const STATES = ["draft", "sent", "paid", "overdue", "void", "accepted", "declined", "expired"];
const nowIso = () => new Date().toISOString();
const key = (org: string, col: Col) => `tournee-sync:${org}:${col}`;
const loadMarks = (org: string, col: Col): Marks => {
  try {
    return JSON.parse(localStorage.getItem(key(org, col)) || "{}");
  } catch {
    return {};
  }
};
const saveMarks = (org: string, col: Col, m: Marks) => {
  try {
    localStorage.setItem(key(org, col), JSON.stringify(m));
  } catch {
    /* stockage plein : la prochaine passe renverra tout, sans perte */
  }
};
// Empreinte stable (ordre des clés trié)
const stable = (v: any): string =>
  v === null || typeof v !== "object"
    ? JSON.stringify(v ?? null)
    : Array.isArray(v)
      ? `[${v.map(stable).join(",")}]`
      : `{${Object.keys(v)
          .filter((k) => v[k] !== undefined)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
          .join(",")}}`;
const hash = (v: any) => {
  const s = stable(v);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length}:${(h >>> 0).toString(36)}`;
};
const emailsOf = (c: any): string[] => {
  if (Array.isArray(c?.emails)) return c.emails;
  try {
    const v = JSON.parse(c?.emails || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

// ---------- Forme des données dans le cloud ----------
const clientRow = (c: any) => ({
  name: c.name || "",
  civility: c.civility || "",
  code: c.code || "",
  address: c.address || "",
  emails: emailsOf(c),
  phone: c.phone || "",
  website: c.website || "",
  registrationNumber: c.registration_number || "",
  vatin: c.vatin || "",
});
const serviceRow = (s: any) => ({
  name: s.name || "",
  description: s.description || "",
  unit: s.unit || "",
  unitPrice: Number(s.unitPrice) || 0, // centimes
  taxRate: s.taxRate || null,
  usesCalendar: !!s.usesCalendar,
});
const lineRow = (l: any) => ({
  description: l.description || "",
  quantity: Number(l.quantity) || 0,
  unitPrice: Number(l.unitPrice) || 0, // centimes
  taxRate: l.taxRate || null,
  serviceId: l.serviceId || null,
  serviceDates: l.serviceDates || null,
  unit: l.unit || null,
});
const docRow = (inv: any, lines: any[]) => ({
  kind: inv.kind || "invoice",
  number: inv.number || "",
  state: inv.state || "draft",
  clientId: inv.clientId || "",
  clientName: inv.clientName || "",
  date: Number(inv.date) || null,
  dueDate: inv.dueDate != null ? Number(inv.dueDate) : null,
  currency: inv.currency || "EUR",
  customerNotes: inv.customerNotes || "",
  subject: inv.subject || "",
  quoteDetails: inv.quoteDetails || null,
  importKey: inv.importKey || null,
  sourceQuoteId: inv.sourceQuoteId || null,
  total: Number(inv.total) || 0, // centimes
  subTotal: Number(inv.subTotal) || 0,
  taxTotal: Number(inv.taxTotal) || 0,
  paidAt: inv.paidAt != null ? Number(inv.paidAt) : null, // date du paiement (ms)
  lineItems: (lines || []).map(lineRow),
});

// ---------- Lecture de la base locale ----------
const localClients = async (org: string) => {
  const list = await invoke<any[]>("get_clients", { organizationId: org });
  return new Map((list || []).map((c) => [c.id, c]));
};
const localServices = async (org: string) => {
  const list = await invoke<any[]>("get_services", { organizationId: org });
  return new Map((list || []).map((s) => [s.id, s]));
};
const localDocs = async (org: string) => {
  const [inv, quo] = await Promise.all([
    invoke<any[]>("get_invoices", { organizationId: org, kind: "invoice" }),
    invoke<any[]>("get_invoices", { organizationId: org, kind: "quote" }),
  ]);
  const all = [...(inv || []), ...(quo || [])];
  const out = new Map<string, any>();
  for (const d of all) {
    const lines = await invoke<any[]>("get_invoice_line_items", { invoiceId: d.id });
    out.set(d.id, docRow(d, lines || []));
  }
  return out;
};
/** Une seule facture ou un seul devis (après une modification reçue), sans relire toute la base */
const localDoc = async (id: string) => {
  const inv = await invoke<any>("get_invoice", { invoiceId: id });
  if (!inv) return null;
  const lines = await invoke<any[]>("get_invoice_line_items", { invoiceId: id });
  return docRow(inv, lines || []);
};

// ---------- Écritures locales à partir du cloud ----------
const clientUpdates = (r: any) => {
  const n = normClientName(r.name || "", r.civility);
  return {
    name: n.name || r.name || "Client",
    civility: n.civility || null,
    code: r.code || generateClientCode(r.name || "Client"),
    address: r.address || null,
    emails: JSON.stringify(Array.isArray(r.emails) ? r.emails : r.email ? [r.email] : []),
    phone: r.phone || null,
    website: r.website || null,
    registration_number: r.registrationNumber || null,
    vatin: r.vatin || null,
  };
};
const totalsOf = (lines: any[]) => {
  const sub = lines.reduce((s, l) => s + Math.round((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0)), 0);
  return { subTotal: sub, taxTotal: 0, total: sub }; // franchise de TVA
};
const linesForMac = (r: any) =>
  (Array.isArray(r.lineItems) ? r.lineItems : []).map((l: any) => ({
    description: l.description || "",
    quantity: Number(l.quantity) || 0,
    unitPrice: Math.round(Number(l.unitPrice) || 0),
    taxRate: l.taxRate || null,
    serviceId: l.serviceId || null,
    serviceDates: l.serviceDates || null,
    unit: l.unit || null,
  }));

let running = false;
export type SyncReport = { pushed: number; applied: number; refused: number; at: number; error: string };
let report: SyncReport = { pushed: 0, applied: 0, refused: 0, at: 0, error: "" };
const listeners = new Set<() => void>();
export const subscribeSync = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const getSyncReport = () => report;

/** Une passe complète : reprise des changements du cloud puis envoi des changements locaux */
export const syncShared = async (org: string): Promise<SyncReport> => {
  if (running || !isCloudReady()) return report;
  running = true;
  const r: SyncReport = { pushed: 0, applied: 0, refused: 0, at: Date.now(), error: "" };
  try {
    await syncClients(org, r);
    await syncServices(org, r);
    await syncDocs(org, r);
  } catch (error: any) {
    r.error = String(error?.message || error);
    console.error("Synchronisation de la base partagée :", error);
  } finally {
    running = false;
    report = r;
    listeners.forEach((l) => l());
  }
  return r;
};

const remoteOf = (col: Col, org: string) =>
  Object.values((getCloud() as any)[col] || {}).filter((d: any) => d && (!d.organizationId || d.organizationId === org)) as any[];

// Refus gardés en mémoire pour être réécrits avec la version du Mac
const refusals = new Map<string, string>();
const refuse = async (col: Col, id: string, why: string, r: SyncReport) => {
  r.refused += 1;
  refusals.set(`${col}:${id}`, why);
  await mergeCloudDoc(col, id, { syncError: why, syncErrorAt: nowIso() });
};
const errField = (col: Col, id: string) => {
  const e = refusals.get(`${col}:${id}`);
  refusals.delete(`${col}:${id}`);
  return e ? { syncError: e, syncErrorAt: nowIso() } : { syncError: null };
};

// ---------- Clients ----------
const syncClients = async (org: string, r: SyncReport) => {
  const col: Col = "mac_clients";
  const marks = loadMarks(org, col);
  let local = await localClients(org);
  // 1. Changements venus d'ailleurs
  for (const d of remoteOf(col, org)) {
    if (d.by === "mac" || !d.updatedAt || (marks[d.id] && d.updatedAt <= marks[d.id].t)) continue;
    try {
      if (d.deleted) {
        if (local.has(d.id)) {
          const count = await invoke<number>("get_client_invoice_count", { clientId: d.id });
          if (count > 0) {
            await refuse(col, d.id, `Client lié à ${count} facture(s) ou devis : suppression refusée.`, r);
            marks[d.id] = { h: "", t: d.updatedAt }; // renvoyé tel quel (avec le refus) juste après
            continue;
          }
          await invoke("delete_client", { clientId: d.id });
          local.delete(d.id);
        }
        delete marks[d.id];
        r.applied += 1;
        continue;
      }
      const updates = clientUpdates(d);
      if (local.has(d.id)) await invoke("update_client", { clientId: d.id, updates });
      else await invoke("create_client", { client: { id: d.id, organizationId: org, ...updates } });
      r.applied += 1;
      local = await localClients(org);
      const row = clientRow(local.get(d.id));
      const t = nowIso();
      await putCloudDoc(col, d.id, { ...row, organizationId: org, by: "mac", updatedAt: t, appliedFrom: d.by || null, ...errField(col, d.id) });
      marks[d.id] = { h: hash(row), t };
    } catch (error: any) {
      await refuse(col, d.id, String(error?.message || error), r);
      marks[d.id] = local.has(d.id) ? { h: marks[d.id]?.h || "", t: d.updatedAt } : { h: "", t: d.updatedAt, x: true };
    }
  }
  // 2. Changements faits sur le Mac
  for (const [id, c] of local) {
    const row = clientRow(c);
    const h = hash(row);
    if (marks[id]?.h === h) continue;
    const t = nowIso();
    await putCloudDoc(col, id, { ...row, organizationId: org, by: "mac", updatedAt: t, ...errField(col, id) });
    marks[id] = { h, t };
    r.pushed += 1;
  }
  for (const id of Object.keys(marks)) {
    if (local.has(id) || marks[id].x) continue;
    await putCloudDoc(col, id, { organizationId: org, by: "mac", updatedAt: nowIso(), deleted: true });
    delete marks[id];
    r.pushed += 1;
  }
  saveMarks(org, col, marks);
};

// ---------- Prestations ----------
const syncServices = async (org: string, r: SyncReport) => {
  const col: Col = "mac_services";
  const marks = loadMarks(org, col);
  let local = await localServices(org);
  for (const d of remoteOf(col, org)) {
    if (d.by === "mac" || !d.updatedAt || (marks[d.id] && d.updatedAt <= marks[d.id].t)) continue;
    try {
      if (d.deleted) {
        if (local.has(d.id)) {
          await invoke("delete_service", { serviceId: d.id });
          local.delete(d.id);
        }
        delete marks[d.id];
        r.applied += 1;
        continue;
      }
      await invoke("save_service", {
        service: {
          id: d.id,
          organizationId: org,
          name: d.name || "Prestation",
          description: d.description || null,
          unit: d.unit || null,
          unitPrice: Math.round(Number(d.unitPrice) || 0),
          taxRate: d.taxRate || null,
          usesCalendar: !!d.usesCalendar,
        },
      });
      r.applied += 1;
      local = await localServices(org);
      const row = serviceRow(local.get(d.id) || d);
      const t = nowIso();
      await putCloudDoc(col, d.id, { ...row, organizationId: org, by: "mac", updatedAt: t, appliedFrom: d.by || null, ...errField(col, d.id) });
      marks[d.id] = { h: hash(row), t };
    } catch (error: any) {
      await refuse(col, d.id, String(error?.message || error), r);
      marks[d.id] = local.has(d.id) ? { h: marks[d.id]?.h || "", t: d.updatedAt } : { h: "", t: d.updatedAt, x: true };
    }
  }
  for (const [id, s] of local) {
    const row = serviceRow(s);
    const h = hash(row);
    if (marks[id]?.h === h) continue;
    const t = nowIso();
    await putCloudDoc(col, id, { ...row, organizationId: org, by: "mac", updatedAt: t, ...errField(col, id) });
    marks[id] = { h, t };
    r.pushed += 1;
  }
  for (const id of Object.keys(marks)) {
    if (local.has(id) || marks[id].x) continue;
    await putCloudDoc(col, id, { organizationId: org, by: "mac", updatedAt: nowIso(), deleted: true });
    delete marks[id];
    r.pushed += 1;
  }
  saveMarks(org, col, marks);
};

// ---------- Factures et devis ----------
const syncDocs = async (org: string, r: SyncReport) => {
  const col: Col = "mac_docs";
  const marks = loadMarks(org, col);
  const local = await localDocs(org);
  const remote = remoteOf(col, org).sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
  for (const d of remote) {
    if (d.by === "mac" || !d.updatedAt || (marks[d.id] && d.updatedAt <= marks[d.id].t)) continue;
    try {
      const cur = local.get(d.id);
      if (d.deleted) {
        if (cur) {
          if (cur.kind === "invoice" && cur.state !== "draft") {
            await refuse(col, d.id, "Facture émise : suppression interdite (faire un avoir).", r);
            marks[d.id] = { h: "", t: d.updatedAt }; // renvoyé tel quel (avec le refus) juste après
            continue;
          }
          await invoke("delete_invoice", { invoiceId: d.id });
          local.delete(d.id);
        }
        delete marks[d.id];
        r.applied += 1;
        continue;
      }
      const state = STATES.includes(d.state) ? d.state : "draft";
      const lineItems = linesForMac(d);
      const totals = totalsOf(lineItems);
      if (!cur) {
        // Création : le Mac attribue le numéro (factures) ; un devis garde le sien s'il en a un
        const orgRow = await invoke<any>("get_organization", { organizationId: org });
        const kind = d.kind === "quote" ? "quote" : "invoice";
        const number =
          kind === "quote" && d.number
            ? d.number
            : kind === "quote"
              ? generateInvoiceNumber(orgRow.quoteNumberFormat || "DEV-{year}-{number}", (Number(orgRow.quoteNumberCounter) || 0) + 1)
              : generateInvoiceNumber(orgRow.invoiceNumberFormat || "{number}", (Number(orgRow.invoiceNumberCounter) || 0) + 1);
        if (!d.clientId) throw new Error("Client manquant");
        const client = await invoke<any>("get_client", { clientId: d.clientId });
        if (!client) throw new Error("Client introuvable dans Tournée Mac (crée-le d'abord)");
        await invoke("create_invoice", {
          invoice: {
            id: d.id || nanoid(),
            organizationId: org,
            number,
            state: kind === "invoice" ? "draft" : state,
            clientId: d.clientId,
            date: Number(d.date) || Date.now(),
            dueDate: d.dueDate != null ? Number(d.dueDate) : null,
            currency: d.currency || "EUR",
            customerNotes: d.customerNotes || null,
            overdueCharge: 0,
            ...totals,
            lineItems,
            kind,
            subject: d.subject || null,
            quoteDetails: d.quoteDetails || null,
            importKey: d.importKey || null,
          },
        });
      } else {
        const issued = cur.kind === "invoice" && cur.state !== "draft";
        const contentChanged =
          hash({ ...cur, state: null, paidAt: null, clientName: null, number: null }) !==
          hash({ ...docRow({ ...d, kind: cur.kind }, d.lineItems || []), state: null, paidAt: null, clientName: null, number: null, total: cur.total, subTotal: cur.subTotal, taxTotal: cur.taxTotal });
        if (issued && contentChanged) {
          await refuse(col, d.id, "Facture émise : contenu non modifiable (seul l'état peut changer ; faire un avoir).", r);
        } else if (contentChanged) {
          await invoke("update_invoice", {
            invoiceId: d.id,
            updates: {
              clientId: d.clientId || cur.clientId,
              date: Number(d.date) || cur.date,
              dueDate: d.dueDate != null ? Number(d.dueDate) : null,
              currency: d.currency || cur.currency,
              customerNotes: d.customerNotes || null,
              subject: d.subject || null,
              quoteDetails: d.quoteDetails || null,
              lineItems,
              ...totals,
            },
          });
        }
        const paidAt = state === "paid" && Number(d.paidAt) > 0 ? Number(d.paidAt) : null;
        if (state !== cur.state || (paidAt && paidAt !== cur.paidAt)) await invoke("update_invoice_state", { invoiceId: d.id, state, paidAt });
      }
      r.applied += 1;
      const row = await localDoc(d.id);
      if (row) local.set(d.id, row);
      else local.delete(d.id);
      if (row) {
        const t = nowIso();
        await putCloudDoc(col, d.id, { ...row, organizationId: org, by: "mac", updatedAt: t, appliedFrom: d.by || null, ...errField(col, d.id) });
        marks[d.id] = { h: hash(row), t };
      }
    } catch (error: any) {
      await refuse(col, d.id, String(error?.message || error), r);
      marks[d.id] = local.has(d.id) ? { h: marks[d.id]?.h || "", t: d.updatedAt } : { h: "", t: d.updatedAt, x: true };
    }
  }
  for (const [id, row] of local) {
    const h = hash(row);
    if (marks[id]?.h === h) continue;
    const t = nowIso();
    await putCloudDoc(col, id, { ...row, organizationId: org, by: "mac", updatedAt: t, ...errField(col, id) });
    marks[id] = { h, t };
    r.pushed += 1;
  }
  for (const id of Object.keys(marks)) {
    if (local.has(id) || marks[id].x) continue;
    await putCloudDoc(col, id, { organizationId: org, by: "mac", updatedAt: nowIso(), deleted: true });
    delete marks[id];
    r.pushed += 1;
  }
  saveMarks(org, col, marks);
};
