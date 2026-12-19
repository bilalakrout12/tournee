/**
 * Modes de facturation des fiches, même logique que l'iPhone (L.billing) :
 * mensuel = le mois ; trimestriel = les 3 mois, seulement en fin de trimestre civil ;
 * comptant = jamais de facture sur le Mac ; forfait = sans l'entretien ni la remise en route
 * (ni les produits posés ce jour-là), déjà facturés depuis le devis.
 */
export type BillMode = "mensuelle" | "trimestrielle" | "comptant" | "forfait";
const MODES: string[] = ["mensuelle", "trimestrielle", "comptant", "forfait"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Une ligne à 0 € ne s'affiche pas en facturation et ne part sur aucune facture */
export const billable = (l: any) => Math.round((Number(l.qty) || 0) * (Number(l.unitPrice) || 0) * 100) !== 0;

export const billModeOf = (pools: Record<string, any>, key: string): BillMode => {
  const m = pools[key]?.billing;
  return MODES.includes(m) ? (m as BillMode) : "mensuelle";
};

export const quarterOf = (month: string) => {
  const [y, mo] = month.split("-").map(Number);
  const e = Math.ceil(mo / 3) * 3;
  return { start: `${y}-${pad(e - 2)}`, end: `${y}-${pad(e)}` };
};

export const inForfait = (l: any) => l.kind === "passage" || (l.kind === "ponctuel" && /remise en route/i.test(l.label || ""));

export const dueByClient = (pools: Record<string, any>, lines: any[], month: string, keyOf: (l: any) => string) => {
  const all: Record<string, any[]> = {};
  lines.filter(billable).forEach((l) => {
    (all[keyOf(l)] = all[keyOf(l)] || []).push(l);
  });
  const q = quarterOf(month);
  const out: Record<string, { lines: any[]; invKey: string }> = {};
  Object.entries(all).forEach(([key, ls]) => {
    const mode = billModeOf(pools, key);
    if (mode === "comptant") return;
    if (mode === "trimestrielle") {
      if (month !== q.end) return;
      const inQ = ls.filter((l) => l.month >= q.start && l.month <= month);
      if (inQ.length) out[key] = { lines: inQ, invKey: `${key}_${q.end}` };
      return;
    }
    let mine = ls.filter((l) => l.month === month);
    if (mode === "forfait") {
      const rr = new Set(mine.filter((l) => l.kind === "ponctuel" && inForfait(l)).map((l) => l.date));
      mine = mine.filter((l) => !(inForfait(l) || (l.kind === "produit" && rr.has(l.date))));
    }
    if (mine.length) out[key] = { lines: mine, invKey: `${key}_${month}` };
  });
  return out;
};
