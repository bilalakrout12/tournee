import { Font } from "@react-pdf/renderer";

// Réglages d'apparence du PDF (stockés en JSON dans organizations.pdf_appearance)
export type PdfAppearance = {
  fontFamily: string; // Montserrat, Helvetica, Times-Roman, Courier ou "custom"
  fontSize: number; // taille de base du texte (le reste suit proportionnellement)
  textColor: string;
  titleColor: string;
  accentColor: string; // traits du tableau et séparateurs
  tableHeaderFilled?: boolean; // en-tête du tableau sur fond coloré (couleur des titres)
  customFontName?: string;
  customFontRegular?: string; // data URL .ttf / .otf
  customFontBold?: string; // data URL .ttf / .otf (facultatif)
};

export const CUSTOM_FONT_FAMILY = "PoliceImportee";

export const DEFAULT_APPEARANCE: PdfAppearance = {
  fontFamily: "Montserrat",
  fontSize: 10,
  textColor: "#000000",
  titleColor: "#000000",
  accentColor: "#868686",
  tableHeaderFilled: false,
};

export const FONT_OPTIONS = [
  { value: "Montserrat", label: "Montserrat (moderne, police d'origine)" },
  { value: "Helvetica", label: "Helvetica (classique, sobre)" },
  { value: "Times-Roman", label: "Times (traditionnelle, avec empattements)" },
  { value: "Courier", label: "Courier (machine à écrire)" },
];

export const parseAppearance = (raw: string | null | undefined): PdfAppearance => {
  if (!raw) return { ...DEFAULT_APPEARANCE };
  try {
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_APPEARANCE, ...(parsed || {}) };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
};

const registeredCustomFonts = new Set<string>();

const quickHash = (text: string): string => {
  let hash = 0;
  for (let i = 0; i < text.length; i += Math.max(1, Math.floor(text.length / 2000))) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return `${(hash >>> 0).toString(36)}${text.length.toString(36)}`;
};

/**
 * Renvoie le nom de famille à utiliser dans le PDF.
 * Enregistre la police importée auprès de react-pdf si nécessaire
 * (un nom unique par fichier, pour qu'un changement de police soit pris en compte).
 */
export const resolveFontFamily = (appearance: PdfAppearance): string => {
  if (appearance.fontFamily !== "custom") return appearance.fontFamily || "Montserrat";
  if (!appearance.customFontRegular) return "Montserrat";

  const family = `${CUSTOM_FONT_FAMILY}-${quickHash(
    appearance.customFontRegular + (appearance.customFontBold || ""),
  )}`;
  if (!registeredCustomFonts.has(family)) {
    Font.register({
      family,
      fonts: [
        { src: appearance.customFontRegular, fontWeight: 400 },
        { src: appearance.customFontBold || appearance.customFontRegular, fontWeight: 700 },
      ],
    });
    registeredCustomFonts.add(family);
  }
  return family;
};

/**
 * Les polices standard du PDF (Helvetica, Times, Courier) ne savent pas afficher
 * l'espace fine insécable utilisée par Intl en français (1 234,56 €) : on la
 * remplace par une espace insécable classique.
 */
export const pdfSafe = (text: unknown): string =>
  text === null || text === undefined ? "" : String(text).replace(/ /g, " ");
