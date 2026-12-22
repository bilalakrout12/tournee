// Ventes de produits (lignes « produit » de Tournée) : quantités, chiffre, prix d'achat pro, marge.
// Même règle que l'iPhone : coût enregistré sur la ligne, sinon prix pro actuel de la marque/magasin.

export type SaleLine = {
  kind?: string;
  label?: string;
  variant?: string;
  unit?: string;
  qty?: number | string;
  unitPrice?: number | string;
  unitCost?: number | string | null;
  date?: string;
  month?: string;
};
export type Product = { name?: string; variants?: { name?: string; cost?: number | string | null }[] };

export type Totals = { qty: number; sold: number; cost: number; soldKnown: number; unknown: number; margin: number };
export type ProductRow = Totals & { key: string; name: string; unit: string };
export type StoreRow = Totals & { key: string; store: string; products: ProductRow[]; months: Totals[] };

export const NO_STORE = "Sans magasin";
const num = (v: unknown) => (v == null || v === "" || !isFinite(Number(v)) ? null : Number(v));
/** Somme en centimes, pour éviter les erreurs d'arrondi */
const add = (a: number, b: number) => (Math.round(a * 100) + Math.round(b * 100)) / 100;
export const emptyTotals = (): Totals => ({ qty: 0, sold: 0, cost: 0, soldKnown: 0, unknown: 0, margin: 0 });

export function lineCost(line: SaleLine, products: Product[]): number | null {
  const own = num(line.unitCost);
  if (own != null) return own;
  const product = products.find((p) => p && p.name === line.label);
  const variants = product && Array.isArray(product.variants) ? product.variants : [];
  const variant = line.variant ? variants.find((v) => v && v.name === line.variant) : variants.length === 1 ? variants[0] : undefined;
  return variant ? num(variant.cost) : null;
}

function addLine(t: Totals, line: SaleLine, cost: number | null) {
  const qty = num(line.qty) || 0;
  const sold = qty * (num(line.unitPrice) || 0);
  t.qty += qty;
  t.sold = add(t.sold, sold);
  if (cost == null) t.unknown = add(t.unknown, sold);
  else {
    t.cost = add(t.cost, qty * cost);
    t.soldKnown = add(t.soldKnown, sold);
  }
  t.margin = add(t.soldKnown, -t.cost);
}

/** Magasin d'une ligne : celui indiqué, sinon la marque unique du produit, sinon « Sans magasin » */
export function storeOf(line: SaleLine, products: Product[]) {
  const own = (line.variant || "").trim();
  if (own) return own;
  const product = products.find((p) => p && p.name === line.label);
  const variants = product && Array.isArray(product.variants) ? product.variants.filter((v) => v && v.name) : [];
  return variants.length === 1 ? String(variants[0].name).trim() : NO_STORE;
}

/** Année (AAAA) d'une ligne : date, sinon mois */
export const lineYear = (l: SaleLine) => Number(String(l.date || l.month || "").slice(0, 4)) || null;
export const lineMonthIndex = (l: SaleLine) => {
  const m = Number(String(l.date || l.month || "").slice(5, 7));
  return m >= 1 && m <= 12 ? m - 1 : null;
};

export const saleYears = (lines: SaleLine[]) =>
  [...new Set(lines.filter((l) => l.kind === "produit").map(lineYear).filter((y): y is number => !!y))].sort((a, b) => b - a);

/** Résumé d'une année, ou d'un seul de ses mois (0 à 11) : total, par mois (12 cases), par magasin (détail par produit et par mois) */
export function summarize(lines: SaleLine[], products: Product[], year: number, month: number | null = null) {
  const total = emptyTotals();
  const months = Array.from({ length: 12 }, emptyTotals);
  const stores = new Map<string, StoreRow>();
  lines.forEach((line) => {
    if (line.kind !== "produit" || lineYear(line) !== year) return;
    const mi = lineMonthIndex(line);
    if (month != null && mi !== month) return;
    const cost = lineCost(line, products);
    addLine(total, line, cost);
    if (mi != null) addLine(months[mi], line, cost);
    const storeName = storeOf(line, products);
    const store = stores.get(storeName) || { ...emptyTotals(), key: storeName, store: storeName, products: [], months: Array.from({ length: 12 }, emptyTotals) };
    addLine(store, line, cost);
    if (mi != null) addLine(store.months[mi], line, cost);
    const pname = line.label || "Produit";
    let prod = store.products.find((p) => p.name === pname);
    if (!prod) {
      prod = { ...emptyTotals(), key: `${storeName}/${pname}`, name: pname, unit: line.unit || "" };
      store.products.push(prod);
    }
    addLine(prod, line, cost);
    stores.set(storeName, store);
  });
  const storeRows = [...stores.values()].sort((a, b) => b.sold - a.sold);
  storeRows.forEach((s) => s.products.sort((a, b) => b.sold - a.sold));
  return { total, months, stores: storeRows };
}

/** Marge en % du chiffre dont le prix d'achat est connu */
export const marginRate = (t: Totals) => (t.soldKnown > 0 ? t.margin / t.soldKnown : null);
