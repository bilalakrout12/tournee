// Contenu d'un devis d'entretien : la prestation (ce qui est inclus, prix par
// passage) et un planning Période / Fréquence de passage.
// Stocké en JSON dans invoices.quoteDetails.

export type Frequency = "weekly" | "biweekly" | "monthly" | "custom";

export type ScheduleRow = {
  period?: [string, string]; // mois de début et de fin, "AAAA-MM"
  frequency?: Frequency;
  custom?: string; // texte libre quand frequency = "custom"
};

export type QuoteDetails = {
  serviceId?: string | null;
  title?: string; // ex. "Entretien complet"
  included?: string; // une ligne par élément inclus
  pricePerPassage?: number; // en euros
  schedule?: ScheduleRow[];
};

export const FREQUENCY_OPTIONS: { value: Frequency; label: string }[] = [
  { value: "weekly", label: "1 fois par semaine" },
  { value: "biweekly", label: "1 fois toutes les 2 semaines" },
  { value: "monthly", label: "1 fois par mois" },
  { value: "custom", label: "Autre (texte libre)…" },
];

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

const parseMonth = (value?: string) => {
  const match = /^(\d{4})-(\d{2})/.exec(value || "");
  if (!match) return null;
  const month = Number(match[2]) - 1;
  if (month < 0 || month > 11) return null;
  return { year: Number(match[1]), month };
};

// "de" devient "d'" devant une voyelle : d'avril, d'août, d'octobre
const from = (word: string) => (/^[aeiouyéèêàâîôû]/i.test(word) ? `D'${word}` : `De ${word}`);

/**
 * ["2027-05", "2027-09"] -> "De mai à septembre 2027"
 * ["2026-10", "2027-03"] -> "D'octobre 2026 à mars 2027"
 * ["2027-06", "2027-06"] -> "Juin 2027"
 */
export const formatPeriod = (period?: [string, string] | null): string => {
  if (!period) return "";
  const start = parseMonth(period[0]);
  const end = parseMonth(period[1]) || start;
  if (!start || !end) return "";
  const startName = MONTHS[start.month];
  const endName = MONTHS[end.month];
  if (start.year === end.year && start.month === end.month) {
    return `${startName.charAt(0).toUpperCase()}${startName.slice(1)} ${start.year}`;
  }
  if (start.year === end.year) return `${from(startName)} à ${endName} ${end.year}`;
  return `${from(startName)} ${start.year} à ${endName} ${end.year}`;
};

export const formatFrequency = (row: ScheduleRow): string => {
  if (row.frequency === "custom") return (row.custom || "").trim();
  return FREQUENCY_OPTIONS.find((option) => option.value === row.frequency)?.label || "";
};

/** Éléments inclus, une ligne chacun, sans tirets ni puces en tête */
export const includedItems = (included?: string): string[] =>
  (included || "")
    .split("\n")
    .map((line) => line.replace(/^\s*[-–•*]\s*/, "").trim())
    .filter(Boolean);

export const emptyQuoteDetails = (): QuoteDetails => ({
  title: "",
  included: "",
  pricePerPassage: undefined,
  schedule: [{ frequency: "weekly" }],
});

export const parseQuoteDetails = (raw: unknown): QuoteDetails | null => {
  if (!raw) return null;
  if (typeof raw === "object") return raw as QuoteDetails;
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

/** Sorte de devis : « works » = devis de travaux (lignes détaillées), sinon devis d'entretien */
export const quoteModeOf = (raw: unknown): "maintenance" | "works" =>
  (parseQuoteDetails(raw) as any)?.mode === "works" ? "works" : "maintenance";

/** Garde uniquement les lignes de planning remplies */
export const cleanQuoteDetails = (details: QuoteDetails | null | undefined): QuoteDetails => ({
  serviceId: details?.serviceId || null,
  title: (details?.title || "").trim(),
  included: (details?.included || "").trim(),
  pricePerPassage: Number(details?.pricePerPassage) || 0,
  schedule: (details?.schedule || []).filter(
    (row) => row && (row.period || formatFrequency(row)),
  ),
});
