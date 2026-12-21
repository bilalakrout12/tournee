// Chiffre d'affaires par mois : facturé à la date de la facture, encaissé à la date du paiement
// (c'est l'encaissé qui se déclare à l'URSSAF en micro-entreprise).
export type Doc = {
  id: string;
  date: number;
  paidAt: number | null; // inconnue pour les factures payées avant l'ajout de cette date
  total: number; // en euros
  state: string;
  clientId: string;
  clientName: string;
};
/** due : reste à encaisser sur les factures datées de cette période */
export type Bucket = { count: number; billed: number; paid: number; due: number };
export const emptyBucket = (): Bucket => ({ count: 0, billed: 0, paid: 0, due: 0 });

// Additions en centimes pour éviter les erreurs d'arrondi
const plus = (a: number, b: number) => (Math.round(a * 100) + Math.round(b * 100)) / 100;
const at = (ms: number) => {
  const d = new Date(ms);
  return { year: d.getFullYear(), month: d.getMonth() };
};
export const addBilled = (b: Bucket, doc: Doc) => {
  b.count += 1;
  b.billed = plus(b.billed, doc.total);
  if (doc.state !== "paid") b.due = plus(b.due, doc.total);
};
/** Date d'encaissement ; à défaut, celle de la facture (signalé à l'écran) */
export const cashedAt = (doc: Doc) => doc.paidAt || doc.date;

export const byMonth = (docs: Doc[], year: number): Bucket[] => {
  const months = Array.from({ length: 12 }, emptyBucket);
  docs.forEach((doc) => {
    const d = at(doc.date);
    if (d.year === year) addBilled(months[d.month], doc);
    if (doc.state !== "paid") return;
    const p = at(cashedAt(doc));
    if (p.year === year) months[p.month].paid = plus(months[p.month].paid, doc.total);
  });
  return months;
};
export const sumBuckets = (list: Bucket[]): Bucket =>
  list.reduce((t, b) => ({ count: t.count + b.count, billed: plus(t.billed, b.billed), paid: plus(t.paid, b.paid), due: plus(t.due, b.due) }), emptyBucket());
export const yearsOf = (docs: Doc[]) => new Set(docs.flatMap((d) => [at(d.date).year, ...(d.state === "paid" ? [at(cashedAt(d)).year] : [])]));
