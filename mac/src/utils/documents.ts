// Textes imprimés sur les devis et factures, propres à chaque entreprise
// (stockés en JSON dans organizations.document_texts)

export type DocumentTexts = {
  activity: string; // ex. "Pisciniste", sous le nom de l'entreprise
  legalMentions: string; // sous le tableau, sur les devis ET les factures
  quoteTerms: string; // conditions du devis (validité, règlement…)
  quoteAcceptance: string; // phrase au-dessus du cadre Date / Signature
  invoiceTerms: string; // conditions de paiement en bas des factures
};

export const DEFAULT_DOCUMENT_TEXTS: DocumentTexts = {
  activity: "",
  legalMentions: "",
  quoteTerms:
    "Validité du devis : 1 mois.\n" +
    "Conditions de règlement : à réception de la facture.\n" +
    "Nous restons à votre disposition pour tout renseignement.",
  quoteAcceptance:
    "Si ce devis vous convient, merci de nous le retourner signé, précédé de la mention « Bon pour accord ».",
  invoiceTerms: "",
};

// Suggestions proposées dans les réglages (non imposées)
export const SUGGESTIONS = {
  legalMentionsMicro: "TVA non applicable, art. 293 B du CGI.",
  invoiceTermsPro:
    "Paiement à réception. En cas de retard de paiement, pénalités au taux de 3 fois le taux " +
    "d'intérêt légal et indemnité forfaitaire pour frais de recouvrement de 40 € " +
    "(art. L441-10 du Code de commerce). Pas d'escompte pour paiement anticipé.",
};

export const parseDocumentTexts = (raw: string | null | undefined): DocumentTexts => {
  if (!raw) return { ...DEFAULT_DOCUMENT_TEXTS };
  try {
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_DOCUMENT_TEXTS, ...(parsed || {}) };
  } catch {
    return { ...DEFAULT_DOCUMENT_TEXTS };
  }
};

/** Date longue en français : "mardi 20 octobre 2026" */
export const longFrenchDate = (value: unknown): string => {
  const date = new Date((value as any)?.valueOf?.() ?? (value as any));
  if (isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
};
