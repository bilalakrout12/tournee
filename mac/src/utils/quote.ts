// Contenu d'un devis d'entretien : la prestation (ce qui est inclus, prix par
// passage) et un planning Période / Fréquence de passage.
// Stocké en JSON dans invoices.quoteDetails.

export type Frequency = "weekly" | "biweekly" | "monthly" | "custom";

export type ScheduleRow = {
  // Mois de début et de fin, sans année : le devis vaut chaque année.
  // Stocké en "AAAA-MM" pour rester lisible par les anciennes versions ; l'année est ignorée.
  period?: [string, string];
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

/** Mois (0 à 11) d'une valeur "AAAA-MM", "MM" ou "M" ; null si illisible */
export const monthIndex = (value?: string | number | null): number | null => {
  const match = /^(?:\d{4}-)?(\d{1,2})$/.exec(String(value ?? "").trim().slice(0, 7));
  if (!match) return null;
  const month = Number(match[1]) - 1;
  return month >= 0 && month <= 11 ? month : null;
};

/**
 * Période sans année, au format stocké. L'année n'a pas de sens : 2000, ou 2001 pour
 * la fin quand la période passe par le 1er janvier (d'octobre à mars).
 */
export const makePeriod = (start: number, end: number = start): [string, string] => {
  const mm = (m: number) => String(m + 1).padStart(2, "0");
  return [`2000-${mm(start)}`, `${end < start ? 2001 : 2000}-${mm(end)}`];
};

export const MONTH_OPTIONS = MONTHS.map((name, index) => ({
  value: index,
  label: name.charAt(0).toUpperCase() + name.slice(1),
}));

/** Mois couverts par une période, dans l'ordre, en passant le 1er janvier si besoin */
export const periodMonths = (period?: [string, string] | null): number[] => {
  const start = monthIndex(period?.[0]);
  if (start == null) return [];
  const end = monthIndex(period?.[1]) ?? start;
  const months = [start];
  for (let m = start; m !== end; ) months.push((m = (m + 1) % 12));
  return months;
};

// "de" devient "d'" devant une voyelle : d'avril, d'août, d'octobre
const from = (word: string) => (/^[aeiouyéèêàâîôû]/i.test(word) ? `D'${word}` : `De ${word}`);

/**
 * Sans année (le devis vaut pour ces mois chaque année) :
 * ["2000-05", "2000-09"] -> "De mai à septembre"
 * ["2000-10", "2001-03"] -> "D'octobre à mars"
 * ["2000-06", "2000-06"] -> "Juin"
 */
export const formatPeriod = (period?: [string, string] | null): string => {
  const start = monthIndex(period?.[0]);
  if (start == null) return "";
  const end = monthIndex(period?.[1]) ?? start;
  const startName = MONTHS[start];
  if (start === end) return startName.charAt(0).toUpperCase() + startName.slice(1);
  return `${from(startName)} à ${MONTHS[end]}`;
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

/** Contenu proposé par défaut dans « Ce qui est inclus » d'un nouveau devis d'entretien (modifiable) */
export const DEFAULT_INCLUDED =
  "Aspiration du bassin\nNettoyage de la poche filtrante\nÉquilibrage de l'eau\nVérification des installations";

/** Nouveau devis d'entretien : éléments inclus déjà remplis */
export const newQuoteDetails = (): QuoteDetails => ({ ...emptyQuoteDetails(), included: DEFAULT_INCLUDED });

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
