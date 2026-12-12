// Modèles des messages envoyés avec les factures et devis

export type MessageTemplates = {
  invoiceSubject: string;
  invoiceBody: string;
  quoteSubject: string;
  quoteBody: string;
  /** Signature ajoutée sous les e-mails envoyés directement (vide : nom, téléphone, site) */
  signature: string;
};

export const DEFAULT_TEMPLATES: MessageTemplates = {
  invoiceSubject: "Facture {numero} – {entreprise}",
  invoiceBody:
    "Bonjour {civilite} {nom},\n\n" +
    "Voici votre facture n° {numero} pour l'entretien du mois de {mois}, " +
    "d'un montant de {montant}.\n\n" +
    "Bonne journée,\n{entreprise}",
  quoteSubject: "Devis {numero} – {entreprise}",
  quoteBody:
    "Bonjour {civilite} {nom},\n\n" +
    "Voici votre devis n° {numero} pour la prestation « {prestation} » ({montant}), " +
    "valable jusqu'au {echeance}.\n" +
    "N'hésitez pas à me contacter pour toute question.\n\n" +
    "Bonne journée,\n{entreprise}",
  signature: "",
};

export const TEMPLATE_VARIABLES: { key: string; label: string }[] = [
  { key: "{civilite}", label: "M., Mme… (fiche client)" },
  { key: "{nom}", label: "Nom du client" },
  { key: "{numero}", label: "Numéro de la facture ou du devis" },
  { key: "{mois}", label: "Mois des passages (sinon mois de la facture)" },
  { key: "{montant}", label: "Montant total (devis : prix par passage)" },
  { key: "{echeance}", label: "Date d'échéance / de validité" },
  { key: "{prestation}", label: "Première prestation de la facture" },
  { key: "{entreprise}", label: "Nom de ton entreprise" },
];

export const CIVILITIES = ["M.", "Mme", "M. et Mme", "Mlle"];

export const parseTemplates = (raw: string | null | undefined): MessageTemplates => {
  if (!raw) return { ...DEFAULT_TEMPLATES };
  try {
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_TEMPLATES, ...(parsed || {}) };
  } catch {
    return { ...DEFAULT_TEMPLATES };
  }
};

/** Remplace les {variables} et nettoie les espaces laissés par une variable vide */
export const renderTemplate = (template: string, values: Record<string, string>): string => {
  const filled = template.replace(/\{([a-z]+)\}/g, (match, key) =>
    key in values ? values[key] || "" : match,
  );
  return filled
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t]{2,}/g, " ")
        .replace(/ +([,.])/g, "$1")
        .trimEnd(),
    )
    .join("\n")
    .trim();
};

/** Première adresse e-mail d'un client (stockées en JSON) */
export const clientEmails = (client: any): string[] => {
  const raw = client?.emails;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch {
    return [];
  }
};
