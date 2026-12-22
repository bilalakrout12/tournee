// Encaissements : chaque payeur est d'abord attribué à une fiche client, à la main ; ses virements suivants
// sont alors reconnus (ici et dans les notifications de l'iPhone) et rapprochés de ses factures en attente.
// Rien n'est décidé ici : chaque rapprochement est une proposition, validée à la main.
import { simplify } from "src/utils/tournee";

export type Credit = { id: string; date: string; amount: number; from: string; text: string }; // montant en centimes
export type OpenInvoice = {
  id: string;
  number: string;
  clientId: string;
  clientName: string;
  date: number;
  dueDate: number | null;
  total: number; // centimes
  state: string;
  paidAt?: number | null;
};
/** exact : le montant solde une ou plusieurs factures ; differs : client connu, montant différent */
export type Proposal = { credit: Credit; clientId: string; invoices: OpenInvoice[]; level: "exact" | "differs" };
/** Règle d'un payeur : tous ces mots figurent dans le virement → ce client (ou `ignore` : pas un client) */
export type Payer = { id: string; words: string; clientId: string | null; clientName?: string; ignore?: boolean };

export const isOpen = (i: any) => (i.kind || "invoice") === "invoice" && (i.state === "sent" || i.state === "overdue") && Number(i.total) > 0;

/** Déjà marquée payée, mais sans date : un virement reçu peut encore la renseigner */
export const isUndated = (i: any) => (i.kind || "invoice") === "invoice" && i.state === "paid" && !i.paidAt && Number(i.total) > 0;

const DAY = 864e5;
const NOISE = new Set(["et", "les", "des", "famille", "succession", "indivision", "sas", "sasu", "sarl", "sci", "host", "test", "monsieur", "madame"]);
/** Mots du nom de famille (en capitales dans la base) ; à défaut, tous les mots du nom */
const familyOf = (name: string) => {
  const words = String(name || "").split(/[\s,–/]+/).filter((w) => /\p{L}{3,}/u.test(w));
  const upper = words.filter((w) => w === w.toLocaleUpperCase("fr-FR"));
  return (upper.length ? upper : words).map(simplify).filter((w) => w.length >= 3 && !NOISE.has(w));
};
const compact = (s: string) => simplify(s).replace(/[^a-z0-9]/g, "");

/** Factures (10 au plus) dont le total fait exactement le montant ; la solution la plus courte, puis la plus ancienne */
const exactSet = (list: OpenInvoice[], amount: number): OpenInvoice[] | null => {
  const items = [...list].sort((a, b) => a.date - b.date).slice(0, 10);
  let best: OpenInvoice[] | null = null;
  for (let mask = 1; mask < 1 << items.length; mask++) {
    const set = items.filter((_, i) => mask & (1 << i));
    if (best && set.length >= best.length) continue;
    if (set.reduce((s, x) => s + x.total, 0) === amount) best = set;
  }
  return best;
};

const wordsOf = (s: string) => simplify(s).replace(/@/g, " ").split(" ").filter(Boolean);
/** Règle qui s'applique à un virement : la plus précise ; aucune si deux clients sont possibles (même règle que cloud/shared.js) */
export const payerOf = <T extends { words: string; clientId: string | null }>(credit: { from: string; text: string }, rules: T[]): T | null => {
  const has = new Set(wordsOf(`${credit.from} ${credit.text}`));
  const hits = rules.map((r) => ({ r, w: wordsOf(r.words) })).filter((x) => x.w.length && x.w.every((w) => has.has(w)));
  const max = Math.max(0, ...hits.map((x) => x.w.length));
  const best = hits.filter((x) => x.w.length === max).map((x) => x.r);
  return best.length && best.every((r) => (r.clientId || null) === (best[0].clientId || null)) ? best[0] : null;
};

// Mots des libellés bancaires qui n'identifient personne
const BANK_WORDS = new Set(
  "m mr mme mlle ou et monsieur madame vir virement virements sepa inst instantane recu de du des la le les pour par ref reference motif facture fact fac entretien piscine reglement paiement solde merci janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre".split(" "),
);
/** Texte proposé pour reconnaître ce payeur : son nom, sinon ce qui reste du libellé */
export const suggestWords = (credit: Credit): string => {
  const keep = (s: string) => wordsOf(s).filter((w) => w.length >= 2 && !/\d/.test(w) && !BANK_WORDS.has(w));
  const from = keep(credit.from);
  return [...new Set(from.length ? from : keep(credit.text))].slice(0, 4).join(" ");
};

/** Client probable d'un payeur inconnu (nom de famille ou numéro de facture), seulement s'il n'y en a qu'un */
export const suggestClient = (credit: Credit, clients: any[], invoices: OpenInvoice[]): string | null => {
  const glued = compact(`${credit.from} ${credit.text}`);
  const numbered = [...new Set(invoices.filter((i) => compact(i.number).length >= 5 && glued.includes(compact(i.number))).map((i) => i.clientId))];
  if (numbered.length === 1) return numbered[0];
  const has = new Set(wordsOf(`${credit.from} ${credit.text}`));
  const named = clients.filter((c) => familyOf(c.name).some((w) => has.has(w)));
  return named.length === 1 ? named[0].id : null;
};

export type Unknown = { words: string; credits: Credit[] };
/** Virements dont le payeur n'est pas encore attribué, regroupés par payeur, le plus récent d'abord */
export const unknownPayers = (credits: Credit[], rules: Payer[]): Unknown[] => {
  const by = new Map<string, Unknown>();
  [...credits]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((c) => !payerOf(c, rules))
    .forEach((c) => {
      const words = suggestWords(c);
      const key = words || c.id;
      const u = by.get(key) || { words, credits: [] };
      u.credits.push(c);
      by.set(key, u);
    });
  return [...by.values()];
};

/** Factures qu'un virement peut régler, la plus récente d'abord. Une facture d'entretien est datée du dernier jour du mois : on tolère un règlement un peu en avance */
export const candidates = (credit: Credit, clientId: string, invoices: OpenInvoice[]): OpenInvoice[] =>
  invoices
    .filter((i) => i.clientId === clientId && (isOpen(i) || isUndated(i)) && new Date(credit.date).getTime() >= i.date - 7 * DAY)
    .sort((a, b) => b.date - a.date);
export const sumOf = (list: OpenInvoice[]) => list.reduce((s, i) => s + i.total, 0);

/** Virements des payeurs attribués, rapprochés des factures de leur client : en attente, ou déjà payées sans date */
export const matchCredits = (credits: Credit[], invoices: OpenInvoice[], used: Set<string>, rules: Payer[]): Proposal[] => {
  const free = new Map(invoices.map((i) => [i.id, i]));
  const out: Proposal[] = [];
  const rest: { c: Credit; clientId: string }[] = [];
  const eligible = (c: Credit, clientId: string) => candidates(c, clientId, [...free.values()]);
  // Du plus ancien au plus récent : le premier virement solde la première facture
  for (const c of credits.filter((x) => !used.has(x.id)).sort((a, b) => a.date.localeCompare(b.date))) {
    const clientId = payerOf(c, rules)?.clientId;
    if (!clientId) continue;
    const list = eligible(c, clientId);
    const glued = compact(`${c.from} ${c.text}`);
    const numbered = list.filter((i) => compact(i.number).length >= 5 && glued.includes(compact(i.number)));
    // Une facture récente déjà marquée payée a forcément été réglée avant celles qui attendent encore :
    // la plus ancienne d'abord, et jamais par un virement antérieur à son émission
    const at = new Date(c.date).getTime();
    const settled = list.filter((i) => isUndated(i) && i.total === c.amount && at + DAY >= i.date && at - i.date <= 60 * DAY).pop();
    const set = numbered.length && sumOf(numbered) === c.amount ? numbered : settled ? [settled] : exactSet(list.filter(isOpen), c.amount);
    if (!set) {
      rest.push({ c, clientId });
      continue;
    }
    out.push({ credit: c, clientId, invoices: set, level: "exact" });
    set.forEach((i) => free.delete(i.id));
  }
  for (const { c, clientId } of rest) {
    const list = eligible(c, clientId).filter(isOpen);
    if (list.length) out.push({ credit: c, clientId, invoices: list, level: "differs" });
  }
  return out.sort((a, b) => b.credit.date.localeCompare(a.credit.date));
};
