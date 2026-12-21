// Encaissements : rapprochement des virements reçus avec les factures en attente, et relances.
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
};
/** sure : montant et client (ou numéro) ; maybe : montant seul ; differs : client reconnu, montant différent */
export type Proposal = { credit: Credit; invoices: OpenInvoice[]; level: "sure" | "maybe" | "differs" };

export const isOpen = (i: any) => (i.kind || "invoice") === "invoice" && (i.state === "sent" || i.state === "overdue") && Number(i.total) > 0;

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

export const matchCredits = (credits: Credit[], invoices: OpenInvoice[], used: Set<string>): Proposal[] => {
  const free = new Map(invoices.filter(isOpen).map((i) => [i.id, i]));
  const out: Proposal[] = [];
  const take = (p: Proposal) => {
    out.push(p);
    if (p.level !== "differs") p.invoices.forEach((i) => free.delete(i.id));
  };
  // Du plus ancien au plus récent : le premier virement solde la première facture
  const todo = credits.filter((c) => !used.has(c.id)).sort((a, b) => a.date.localeCompare(b.date));
  // Une facture d'entretien est datée du dernier jour du mois : on tolère un règlement un peu en avance
  const eligible = (c: Credit) => [...free.values()].filter((i) => new Date(c.date).getTime() >= i.date - 7 * DAY);
  const about = (c: Credit) => {
    const text = simplify(`${c.from} ${c.text}`);
    const words = new Set(text.split(" "));
    const glued = compact(`${c.from} ${c.text}`);
    return (i: OpenInvoice) => {
      const n = compact(i.number);
      const byNumber = n.length >= 5 && glued.includes(n);
      return { byNumber, byName: familyOf(i.clientName).some((w) => (w.includes(" ") ? text.includes(w) : words.has(w))) };
    };
  };

  const rest: Credit[] = [];
  for (const c of todo) {
    const hit = about(c);
    const list = eligible(c);
    const numbered = list.filter((i) => hit(i).byNumber);
    const named = list.filter((i) => hit(i).byName || hit(i).byNumber);
    let set = numbered.length && numbered.reduce((s, i) => s + i.total, 0) === c.amount ? numbered : null;
    if (!set) {
      // Un seul client à la fois : deux homonymes ne sont jamais additionnés
      const clients = [...new Set(named.map((i) => i.clientId))];
      const sets = clients.map((id) => exactSet(named.filter((i) => i.clientId === id), c.amount)).filter((x): x is OpenInvoice[] => !!x);
      if (sets.length === 1) set = sets[0];
    }
    if (set) take({ credit: c, invoices: set, level: "sure" });
    else rest.push(c);
  }
  for (const c of rest) {
    const list = eligible(c);
    const hit = about(c);
    const named = list.filter((i) => hit(i).byName || hit(i).byNumber);
    const same = list.filter((i) => i.total === c.amount);
    if (named.length) take({ credit: c, invoices: named, level: "differs" });
    else if (same.length === 1) take({ credit: c, invoices: same, level: "maybe" });
  }
  return out.sort((a, b) => b.credit.date.localeCompare(a.credit.date));
};

// ---------- Relances ----------
export type Reminder = { at: string; level: number };
export type Late = { invoice: OpenInvoice; days: number; sent: Reminder[]; next: 1 | 2 | 3; ready: boolean };
export const REMINDER_DAYS = [7, 15, 30];

/** Factures dont l'échéance est passée, avec la prochaine relance à faire */
export const lateInvoices = (invoices: OpenInvoice[], reminders: Record<string, Reminder[]>, now = Date.now()): Late[] =>
  invoices
    .filter(isOpen)
    .map((invoice) => {
      const days = Math.floor((now - (invoice.dueDate || invoice.date)) / DAY);
      const sent = reminders[invoice.id] || [];
      const next = Math.min(3, sent.length + 1) as 1 | 2 | 3;
      const last = sent.length ? new Date(sent[sent.length - 1].at).getTime() : 0;
      // Une étape à la fois, et jamais deux relances la même semaine
      return { invoice, days, sent, next, ready: days >= REMINDER_DAYS[next - 1] && now - last >= 7 * DAY };
    })
    .filter((x) => x.days > 0)
    .sort((a, b) => b.days - a.days);

const END = "\n\nSi votre règlement est déjà parti, merci de ne pas tenir compte de ce message.\n\nBonne journée,\n{entreprise}";
export const REMINDER_TEXTS: Record<1 | 2 | 3, { label: string; subject: string; body: string }> = {
  1: {
    label: "Rappel amical",
    subject: "Rappel : facture {numero} – {entreprise}",
    body: `Bonjour {civilite} {nom},\n\nSauf erreur de ma part, la facture n° {numero} de {montant}, à régler avant le {echeance}, n'est pas encore soldée. Je vous la remets en pièce jointe, avec les coordonnées bancaires pour le virement.${END}`,
  },
  2: {
    label: "Deuxième relance",
    subject: "Facture {numero} en attente de règlement – {entreprise}",
    body: `Bonjour {civilite} {nom},\n\nJe reviens vers vous au sujet de la facture n° {numero} de {montant}, échue le {echeance} et toujours en attente de règlement. Pourriez-vous procéder au virement cette semaine ?\n\nSi quelque chose bloque, appelez-moi : nous trouverons une solution.${END}`,
  },
  3: {
    label: "Relance ferme",
    subject: "Facture {numero} impayée : règlement sous 8 jours – {entreprise}",
    body: `Bonjour {civilite} {nom},\n\nMalgré mes précédents messages, la facture n° {numero} de {montant}, échue le {echeance}, reste impayée. Je vous demande de la régler sous 8 jours.\n\nEn cas de désaccord sur la prestation, merci de me répondre par écrit dans le même délai.${END}`,
  },
};
