// Mise en forme des jours de passage pour les factures (en français)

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

// Séparateur entre le texte de la prestation et la liste des passages
export const PASSAGES_SEPARATOR = " – ";

type Parsed = { iso: string; year: number; month: number; day: number };

const parse = (iso: string): Parsed | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return { iso, year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) };
};

/** Dates uniques et triées au format AAAA-MM-JJ */
export const normalizeDates = (dates: string[] | null | undefined): string[] => {
  if (!dates) return [];
  return Array.from(new Set(dates.filter((d) => parse(d) !== null))).sort();
};

/** "a", "a et b", "a, b et c" */
export const joinFrench = (items: string[]): string => {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
};

const dayLabel = (day: number) => (day === 1 ? "1er" : String(day));

/**
 * "le 2 septembre 2026"
 * "les 2, 9 et 16 septembre 2026"
 * "les 28 et 30 septembre, 2 et 5 octobre 2026"
 * "les 29 décembre 2026, 2 et 5 janvier 2027"
 */
export const formatPassageDates = (dates: string[]): string => {
  const parsed = normalizeDates(dates).map(parse) as Parsed[];
  if (parsed.length === 0) return "";

  // Regroupe par année puis par mois, en gardant l'ordre chronologique
  const years: { year: number; months: { month: number; days: number[] }[] }[] = [];
  for (const date of parsed) {
    let year = years.find((y) => y.year === date.year);
    if (!year) {
      year = { year: date.year, months: [] };
      years.push(year);
    }
    let month = year.months.find((m) => m.month === date.month);
    if (!month) {
      month = { month: date.month, days: [] };
      year.months.push(month);
    }
    month.days.push(date.day);
  }

  const yearParts = years.map((year) => {
    const monthParts = year.months.map(
      (month) => `${joinFrench(month.days.map(dayLabel))} ${MONTHS[month.month]}`,
    );
    return `${monthParts.join(", ")} ${year.year}`;
  });

  const article = parsed.length === 1 ? "le" : "les";
  return `${article} ${yearParts.join(", ")}`;
};

/** "septembre", "septembre et octobre" (pour les messages d'envoi) */
export const formatMonths = (dates: string[]): string => {
  const parsed = normalizeDates(dates).map(parse) as Parsed[];
  const seen: string[] = [];
  for (const date of parsed) {
    const label = MONTHS[date.month];
    if (!seen.includes(label)) seen.push(label);
  }
  return joinFrench(seen);
};

/** Nom du mois en français pour une date JS ou un timestamp */
export const monthName = (date: Date | number | string): string => {
  const d = new Date(date);
  return isNaN(d.getTime()) ? "" : MONTHS[d.getMonth()];
};

/** "passage" -> "passages" quand il y en a plusieurs */
export const pluralizeUnit = (unit: string | null | undefined, quantity: number): string => {
  if (!unit) return "";
  const trimmed = unit.trim();
  if (Math.abs(quantity) <= 1) return trimmed;
  const [first, ...rest] = trimmed.split(" ");
  const plural = /[sxz]$/i.test(first) ? first : `${first}s`;
  return [plural, ...rest].join(" ");
};

// Repère la liste des passages déjà écrite (sur la même ligne après " – ",
// ou sur sa propre ligne quand la description fait plusieurs lignes)
const EXISTING_PASSAGES = /(?:\s+–\s+|\n)[a-zàâçéèêëîïôûùüÿœ' ]*\s(?:le|les)\s\d.*$/is;

/**
 * Remplace (ou ajoute) la liste des passages à la fin de la description,
 * en gardant le texte saisi avant.
 * - description d'une ligne : "Entretien complet – passages les 2 et 9 septembre 2026"
 * - description sur plusieurs lignes (liste à tirets) : les passages vont sur une ligne à part
 */
export const describePassages = (
  description: string | null | undefined,
  dates: string[],
  unit: string | null | undefined,
): string => {
  const base = (description || "").replace(EXISTING_PASSAGES, "").trimEnd();
  const normalized = normalizeDates(dates);
  if (normalized.length === 0) return base;
  const label = pluralizeUnit(unit || "passage", normalized.length);
  const passages = `${label} ${formatPassageDates(normalized)}`;
  if (!base) return capitalize(passages);
  return base.includes("\n")
    ? `${base}\n${capitalize(passages)}`
    : `${base}${PASSAGES_SEPARATOR}${passages}`;
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Lit le champ serviceDates (JSON en base, tableau dans le formulaire) */
export const parseServiceDates = (value: unknown): string[] => {
  if (Array.isArray(value)) return normalizeDates(value as string[]);
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? normalizeDates(parsed) : [];
    } catch {
      return [];
    }
  }
  return [];
};
