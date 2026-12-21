// Lecture des fichiers exportés par l'app Tournée pour Ardoise
// (format "tournee-ardoise", version 1) : une facture par client pour le mois.
//
// {
//   "format": "tournee-ardoise", "version": 1, "month": "2026-11",
//   "currency": "EUR", "amounts": "cents",
//   "invoices": [{
//     "client": { "ardoiseId", "name", "address", "email", "phone" },
//     "date": "2026-11-30", "month": "2026-11", "alreadyInvoiced": false,
//     "lines": [{ "kind": "entretien" | "ponctuel" | "autre" | …,
//                 "description", "quantity", "unitPrice" (centimes), "dates": [] }],
//     "total": 7000
//   }]
// }

import { describePassages } from "./passages";

export type TourneeClient = {
  macId?: string; // client du Mac auquel la fiche est rattachée
  ardoiseId: string;
  name: string;
  address: string;
  email: string;
  phone: string;
  tourneeKey?: string; // clé du client dans Tournée (synchronisation directe)
};

export type TourneeLine = {
  kind: string;
  description: string;
  quantity: number;
  unitPrice: number; // centimes
  dates: string[]; // AAAA-MM-JJ
};

export type TourneeInvoice = {
  key: string; // clé d'import : "tournee:<client>:<AAAA-MM>"
  client: TourneeClient;
  date: string; // date de la facture, AAAA-MM-JJ
  month: string; // AAAA-MM
  alreadyInvoiced: boolean; // marquée "facturé" dans Tournée
  lines: TourneeLine[];
  total: number; // centimes
};

export type TourneeFile = {
  month: string;
  currency: string;
  exportedAt: string;
  invoices: TourneeInvoice[];
};

export class TourneeFileError extends Error {}

const MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

export const monthLabel = (month: string) => {
  const [year, m] = String(month).split("-").map(Number);
  return m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${year}` : String(month);
};

/** minuscules, sans accents ni ponctuation */
export const simplify = (value: string) =>
  (value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9@]+/g, " ")
    .trim();

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value).trim());
const isoDay = (value: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(text(value)) ? text(value).slice(0, 10) : "");
const integer = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
};

/** Lit un export Tournée ; lève TourneeFileError si le fichier n'en est pas un */
export const parseTourneeFile = (content: string): TourneeFile => {
  let data: any;
  try {
    data = JSON.parse(content.replace(/^﻿/, ""));
  } catch {
    throw new TourneeFileError("Ce fichier n'est pas un export de Tournée (JSON illisible).");
  }
  if (!data || data.format !== "tournee-ardoise") {
    throw new TourneeFileError("Ce fichier n'est pas un export de Tournée pour Ardoise.");
  }
  if (Number(data.version) !== 1) {
    throw new TourneeFileError(
      `Ce fichier vient d'une version plus récente de Tournée (format ${data.version}) : mets Ardoise à jour.`,
    );
  }
  if (data.amounts && data.amounts !== "cents") {
    throw new TourneeFileError("Montants dans un format inattendu (centimes attendus).");
  }

  const invoices = (Array.isArray(data.invoices) ? data.invoices : [])
    .map((raw: any): TourneeInvoice | null => {
      const client: TourneeClient = {
        macId: text(raw?.client?.macId) || undefined,
        ardoiseId: text(raw?.client?.ardoiseId),
        name: text(raw?.client?.name),
        address: text(raw?.client?.address),
        email: text(raw?.client?.email),
        phone: text(raw?.client?.phone),
        tourneeKey: text(raw?.client?.tourneeKey) || undefined,
      };
      const lines: TourneeLine[] = (Array.isArray(raw?.lines) ? raw.lines : [])
        .map((line: any) => ({
          kind: text(line?.kind) || "autre",
          description: text(line?.description),
          quantity: Number(line?.quantity) || 0,
          unitPrice: integer(line?.unitPrice),
          dates: (Array.isArray(line?.dates) ? line.dates : [])
            .map(isoDay)
            .filter(Boolean)
            .sort(),
        }))
        .filter((line: TourneeLine) => line.quantity !== 0 && (line.description || line.unitPrice));
      if (!client.name || lines.length === 0) return null;
      const month = text(raw?.month).slice(0, 7) || text(data.month).slice(0, 7);
      const total = lines.reduce((sum, line) => sum + Math.round(line.quantity * line.unitPrice), 0);
      return {
        key: `tournee:${client.ardoiseId || simplify(client.name)}:${month}`,
        client,
        date: isoDay(raw?.date) || `${month}-01`,
        month,
        alreadyInvoiced: Boolean(raw?.alreadyInvoiced),
        lines,
        total,
      };
    })
    .filter((invoice: TourneeInvoice | null): invoice is TourneeInvoice => invoice !== null);

  if (invoices.length === 0) throw new TourneeFileError("Aucune facture à créer dans ce fichier.");
  return {
    month: text(data.month).slice(0, 7),
    currency: text(data.currency) || "EUR",
    exportedAt: text(data.exportedAt),
    invoices,
  };
};

// ---------- Rapprochement avec les clients d'Ardoise ----------

// Mots ignorés pour comparer les noms ("M. et Mme DURAND" = "Durand")
const NAME_NOISE = new Set(["m", "mr", "mme", "mlle", "monsieur", "madame", "et", "mm", "les", "famille"]);

export const nameTokens = (name: string) =>
  simplify(name)
    .replace(/@/g, " ")
    .split(" ")
    .filter((token) => token && !NAME_NOISE.has(token))
    .sort()
    .join(" ");

const phoneDigits = (phone: string) => {
  const d = (phone || "").replace(/\D/g, "");
  if (d.startsWith("0033")) return `0${d.slice(4)}`;
  if (d.startsWith("33") && d.length === 11) return `0${d.slice(2)}`;
  return d;
};

export const clientEmails = (client: any): string[] => {
  try {
    const raw = typeof client?.emails === "string" ? JSON.parse(client.emails) : client?.emails;
    return Array.isArray(raw) ? raw.filter(Boolean) : [];
  } catch {
    return [];
  }
};

/**
 * Client Ardoise correspondant : d'abord l'identifiant Ardoise que porte le fichier,
 * puis (pour un client créé dans Tournée) l'e-mail, le téléphone et enfin le nom
 * (mêmes mots dans n'importe quel ordre, civilités ignorées). Seulement si une
 * seule fiche correspond : sinon undefined, et l'import propose de créer le client.
 */
export const matchClient = (client: TourneeClient, clients: any[]): any | undefined => {
  if (client.macId) {
    const linked = clients.find((c) => c.id === client.macId);
    if (linked) return linked;
  }
  if (client.ardoiseId) {
    const byId = clients.find((c) => c.id === client.ardoiseId);
    if (byId) return byId;
  }
  const unique = (list: any[]) => (list.length === 1 ? list[0] : undefined);
  if (client.email) {
    const mail = client.email.toLowerCase();
    const found = unique(
      clients.filter((c) => clientEmails(c).some((e) => String(e).toLowerCase() === mail)),
    );
    if (found) return found;
  }
  if (phoneDigits(client.phone).length >= 9) {
    const found = unique(
      clients.filter((c) => phoneDigits(c.phone || "") === phoneDigits(client.phone)),
    );
    if (found) return found;
  }
  const tokens = nameTokens(client.name);
  return tokens ? unique(clients.filter((c) => nameTokens(c.name || "") === tokens)) : undefined;
};

export type InvoiceLine = {
  description: string;
  quantity: number;
  unitPrice: number; // centimes
  unit: string | null;
  dates: string[] | null; // jours de passage (lignes d'entretien)
};

/**
 * Lignes de la facture Ardoise :
 * - tous les passages d'entretien du mois sur UNE ligne (une par prix si le prix a changé
 *   en cours de mois), libellé "ENTRETIEN COMPLET – passages les 3, 10 et 17 novembre 2026",
 *   quantité = nombre de passages ;
 * - une ligne par produit ou intervention, les lignes identiques (même libellé, même prix)
 *   étant additionnées.
 */
export const invoiceLines = (invoice: TourneeInvoice): InvoiceLine[] => {
  const lines: InvoiceLine[] = [];

  const passages = invoice.lines.filter((line) => line.kind === "entretien");
  const byPrice = new Map<number, TourneeLine[]>();
  passages.forEach((line) => byPrice.set(line.unitPrice, [...(byPrice.get(line.unitPrice) || []), line]));
  byPrice.forEach((group, unitPrice) => {
    // Libellé de la prestation : 1re ligne de la description de Tournée ("ENTRETIEN COMPLET")
    const label =
      group.map((line) => line.description.split("\n")[0].trim()).find(Boolean) || "Entretien";
    const dates = Array.from(new Set(group.flatMap((line) => line.dates))).sort();
    const quantity = Math.round(group.reduce((sum, line) => sum + line.quantity, 0) * 100) / 100;
    lines.push({
      description: dates.length ? describePassages(label, dates, "passage") : label,
      quantity,
      unitPrice,
      unit: "passage",
      dates: dates.length ? dates : null,
    });
  });

  const others = new Map<string, InvoiceLine>();
  invoice.lines
    .filter((line) => line.kind !== "entretien")
    .forEach((line) => {
      const key = `${simplify(line.description)}|${line.unitPrice}`;
      const existing = others.get(key);
      if (existing) {
        existing.quantity = Math.round((existing.quantity + line.quantity) * 100) / 100;
      } else {
        others.set(key, {
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          unit: null,
          dates: null,
        });
      }
    });
  lines.push(...others.values());
  return lines;
};
