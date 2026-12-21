// Bilan de saison d'un client : chiffres tirés des passages saisis sur l'iPhone.
export type Range = { min: number; max: number };
export type Thresholds = Record<string, Partial<Range> | undefined>;
export type ParamKey = "ph" | "cl" | "tac" | "cya";
export type Status = "ideal" | "corrected" | "watch";

export const PARAMS: { key: ParamKey; label: string; unit: string; digits: number }[] = [
  { key: "ph", label: "pH", unit: "", digits: 1 },
  { key: "cl", label: "Chlore libre", unit: "ppm", digits: 1 },
  { key: "tac", label: "TAC", unit: "ppm", digits: 0 },
  { key: "cya", label: "Stabilisant", unit: "ppm", digits: 0 },
];
// Mêmes valeurs par défaut que l'iPhone
const DEFAULT_TH: Record<ParamKey, Range> = {
  ph: { min: 7.0, max: 7.6 },
  cl: { min: 1, max: 3 },
  tac: { min: 80, max: 150 },
  cya: { min: 20, max: 50 },
};
// Famille de produit → paramètre corrigé (REPORT_PARAM de l'iPhone)
const FIXES: Record<string, ParamKey> = {
  ph_minus: "ph",
  ph_plus: "ph",
  tac_plus: "tac",
  stab: "cya",
  choc: "cl",
  liquide: "cl",
  galet: "cl",
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const rangeOf = (th: Thresholds, key: ParamKey): Range => ({ ...DEFAULT_TH[key], ...(th[key] || {}) }) as Range;

export type VisitRow = {
  id: string;
  date: string;
  label: string;
  works: boolean; // intervention ponctuelle
  reads: Partial<Record<ParamKey, { value: number; status: Status }>>;
  photoId: string | null;
};
export type ProductTotal = { name: string; text: string };
export type Doubt = { date: string; name: string; used: string; needed: string };
export type Season = {
  from: string;
  to: string;
  visits: VisitRow[];
  passages: number;
  works: number;
  reads: number;
  ideal: number;
  corrected: number;
  products: ProductTotal[];
  doubts: Doubt[];
};

const fr = (n: number, digits = 2) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: digits }).format(n);

/** Quantité manifestement mal saisie (600 kg au lieu de 600 g) : plus de 10 fois la dose calculée */
const doseOf = (visit: any, product: any) =>
  (visit.doses || []).find((d: any) => d.productId && d.productId === product.productId && d.unit === product.usedUnit);

/** Résumé des passages entre deux mois inclus (« AAAA-MM ») */
export const buildSeason = (
  visits: any[],
  products: Record<string, any>,
  th: Thresholds,
  from: string,
  to: string,
): Season => {
  const list = visits
    .filter((v) => v && typeof v.date === "string" && v.date.slice(0, 7) >= from && v.date.slice(0, 7) <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.at || "").localeCompare(String(b.at || "")));
  const doubts: Doubt[] = [];
  const totals = new Map<string, { name: string; units: Map<string, number>; packs: Map<string, number> }>();
  const out: Season = { from, to, visits: [], passages: 0, works: 0, reads: 0, ideal: 0, corrected: 0, products: [], doubts };

  for (const v of list) {
    const works = v.type === "ponctuel";
    if (works) out.works += 1;
    else out.passages += 1;

    const fixed = new Set<ParamKey>();
    const mark = (id: string) => {
      const p = FIXES[products[id]?.kind];
      if (p) fixed.add(p);
    };
    (v.doses || []).forEach((d: any) => Number(d.added) > 0 && mark(d.productId));
    (v.products || []).forEach((p: any) => mark(p.productId));

    const reads: VisitRow["reads"] = {};
    for (const { key } of PARAMS) {
      const value = num(v[key]);
      if (value === null) continue;
      const r = rangeOf(th, key);
      const status: Status = value >= r.min && value <= r.max ? "ideal" : fixed.has(key) ? "corrected" : "watch";
      reads[key] = { value, status };
      out.reads += 1;
      if (status === "ideal") out.ideal += 1;
      if (status === "corrected") out.corrected += 1;
    }

    for (const p of v.products || []) {
      const name = String(p.name || "").trim();
      if (!name) continue;
      const used = num(p.used);
      const dose = doseOf(v, p);
      if (used !== null && dose && Number(dose.needed) > 0 && used > 10 * Number(dose.needed)) {
        doubts.push({
          date: v.date,
          name,
          used: `${fr(used)} ${p.usedUnit || ""}`.trim(),
          needed: `${fr(Number(dose.needed))} ${dose.unit || ""}`.trim(),
        });
        continue; // jamais dans un document remis au client
      }
      const t = totals.get(name) || { name, units: new Map(), packs: new Map() };
      if (used !== null && used > 0) {
        // Grammes et millilitres ramenés en kg et L, pour une seule ligne par produit
        const small = p.usedUnit === "g" ? "kg" : p.usedUnit === "ml" || p.usedUnit === "mL" ? "L" : null;
        const unit = small || p.usedUnit || "";
        t.units.set(unit, (t.units.get(unit) || 0) + (small ? used / 1000 : used));
      } else if (Number(p.packs) > 0) {
        t.packs.set(p.pack || "", (t.packs.get(p.pack || "") || 0) + Number(p.packs));
      } else continue;
      totals.set(name, t);
    }

    out.visits.push({
      id: v.id,
      date: v.date,
      label: String(v.label || (works ? "Intervention" : "Entretien")),
      works,
      reads,
      photoId: v.photoId || null,
    });
  }

  out.products = [...totals.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "fr"))
    .map((t) => ({
      name: t.name,
      text: [
        ...[...t.units].map(([u, q]) => `${fr(q)} ${u}`.trim()),
        ...[...t.packs].map(([u, q]) => (u ? `${fr(q)} × ${u}` : fr(q))),
      ].join(" + "),
    }));
  return out;
};

/** Mois couverts par les passages : la dernière année où il y en a, de son premier à son dernier mois */
export const defaultPeriod = (visits: any[]): { from: string; to: string } | null => {
  const months = visits
    .map((v) => String(v?.date || "").slice(0, 7))
    .filter((m) => /^\d{4}-\d{2}$/.test(m))
    .sort();
  if (!months.length) return null;
  const to = months[months.length - 1];
  const from = months.find((m) => m.slice(0, 4) === to.slice(0, 4)) as string;
  return { from, to };
};

/** Au plus `max` éléments, répartis sur toute la saison (le premier et le dernier compris) */
export const spread = <T>(list: T[], max: number): T[] => {
  if (list.length <= max) return list;
  if (max <= 1) return list.slice(0, max);
  return Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / (max - 1))]);
};

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** « avril à octobre 2027 », « décembre 2026 », « novembre 2026 à mars 2027 » */
export const periodLabel = (from: string, to: string) => {
  const [y1, m1] = from.split("-").map(Number);
  const [y2, m2] = to.split("-").map(Number);
  if (from === to) return `${MONTHS[m1 - 1]} ${y1}`;
  return y1 === y2 ? `${MONTHS[m1 - 1]} à ${MONTHS[m2 - 1]} ${y1}` : `${MONTHS[m1 - 1]} ${y1} à ${MONTHS[m2 - 1]} ${y2}`;
};
export const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const longDate = (iso: string) => {
  const d = Number(iso.slice(8, 10));
  return `${d === 1 ? "1er" : d} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
};
