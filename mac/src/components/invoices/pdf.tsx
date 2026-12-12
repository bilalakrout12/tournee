import { I18nProvider } from "@lingui/react";
import { Document, Font, Page, Text, View, StyleSheet, Image } from "@react-pdf/renderer";

import { getFormattedNumber } from "src/utils/currencies";
import { parseAppearance, resolveFontFamily, pdfSafe, type PdfAppearance } from "src/utils/appearance";
import { longFrenchDate, parseDocumentTexts } from "src/utils/documents";
import { pluralizeUnit } from "src/utils/passages";
import {
  formatFrequency,
  formatPeriod,
  includedItems,
  parseQuoteDetails,
  quoteModeOf,
  type QuoteDetails,
} from "src/utils/quote";

Font.register({
  family: "Montserrat",
  fonts: [
    {
      src: "/fonts/montserrat/Montserrat-Thin.ttf",
      fontWeight: 100,
    },
    {
      src: "/fonts/montserrat/Montserrat-ExtraLight.ttf",
      fontWeight: 200,
    },
    {
      src: "/fonts/montserrat/Montserrat-Light.ttf",
      fontWeight: 300,
    },
    {
      src: "/fonts/montserrat/Montserrat-Regular.ttf",
      fontWeight: 400,
    },
    {
      src: "/fonts/montserrat/Montserrat-Medium.ttf",
      fontWeight: 500,
    },
    {
      src: "/fonts/montserrat/Montserrat-SemiBold.ttf",
      fontWeight: 600,
    },
    {
      src: "/fonts/montserrat/Montserrat-Bold.ttf",
      fontWeight: 700,
    },
    {
      src: "/fonts/montserrat/Montserrat-ExtraBold.ttf",
      fontWeight: 800,
    },
    {
      src: "/fonts/montserrat/Montserrat-Black.ttf",
      fontWeight: 900,
    },
  ],
});

// Pas de césure automatique des mots (évite "entre-\ntien" dans les descriptions)
Font.registerHyphenationCallback((word) => [word]);

// Les styles dépendent des réglages d'apparence : police, taille et couleurs
const makeStyles = (appearance: PdfAppearance) => {
  const fontFamily = resolveFontFamily(appearance);
  const scale = (appearance.fontSize || 10) / 10;
  const size = (base: number) => Math.round(base * scale * 10) / 10;
  const accent = appearance.accentColor || "#868686";
  const titleColor = appearance.titleColor || "#000000";
  const filledHeader = Boolean(appearance.tableHeaderFilled);

  return StyleSheet.create({
    page: {
      flexDirection: "column",
      padding: 50,
      paddingBottom: 80,
      fontFamily,
      fontSize: size(10),
      color: appearance.textColor || "#000000",
    },
    title: { fontFamily, fontSize: size(24), fontWeight: "semibold", color: titleColor },
    subject: { fontFamily, fontSize: size(11), marginTop: 6, color: titleColor },
    subtitle: { fontFamily, fontSize: size(12), marginBottom: 4, color: titleColor },
    activity: { fontFamily, fontSize: size(9), fontWeight: "semibold", marginBottom: 6 },
    text: { fontFamily, fontSize: size(10), marginBottom: 2 },
    small: { fontFamily, fontSize: size(8), marginBottom: 2, lineHeight: 1.35 },
    label: { fontFamily, fontSize: size(8), marginBottom: 8, color: titleColor },
    bold: { fontFamily, fontWeight: "bold" },
    medium: { fontFamily, fontWeight: "medium" },

    row: { flexDirection: "row", marginBottom: 32 },
    half: { width: "50%" },

    /* Tableau */
    tableHeader: {
      flexDirection: "row",
      ...(filledHeader
        ? { backgroundColor: titleColor }
        : { borderBottomStyle: "solid", borderBottomWidth: 2, borderBottomColor: accent }),
    },
    headerCell: {
      fontFamily,
      fontSize: size(8),
      fontWeight: "medium",
      padding: 8,
      color: filledHeader ? "#FFFFFF" : titleColor,
    },
    tableRow: {
      flexDirection: "row",
      borderBottomStyle: "solid",
      borderBottomWidth: 0.5,
      borderBottomColor: accent,
    },
    tableRowLast: { borderBottomWidth: filledHeader ? 0.5 : 2 },
    cell: { fontFamily, fontSize: size(8), padding: 8, lineHeight: 1.35 },
    first: filledHeader ? {} : { paddingLeft: 0 },
    last: filledHeader ? { textAlign: "right" } : { paddingRight: 0, textAlign: "right" },

    totalsSeparator: { borderTopWidth: 2, borderTopColor: accent, marginTop: 8 },
    totalLine: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 },

    legal: {
      fontFamily,
      fontSize: size(8),
      textAlign: "center",
      marginTop: 4,
      marginBottom: 16,
      lineHeight: 1.35,
    },
    terms: { fontFamily, fontSize: size(8), lineHeight: 1.45, marginBottom: 10 },

    signatureRow: { flexDirection: "row", marginTop: 6 },
    signatureBox: {
      width: "50%",
      height: 80,
      borderStyle: "solid",
      borderWidth: 0.5,
      borderColor: accent,
      padding: 8,
    },

    footer: {
      position: "absolute",
      bottom: 30,
      left: 50,
      right: 50,
      borderTopStyle: "solid",
      borderTopWidth: 0.5,
      borderTopColor: accent,
      paddingTop: 8,
      flexDirection: "row",
      justifyContent: "space-between",
    },
  });
};

// Valeur texte non vide (évite les chaînes vides dans une <View>, que react-pdf refuse)
const filled = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

const parseEmails = (emails: unknown): string[] => {
  if (Array.isArray(emails)) return emails.filter(Boolean);
  if (typeof emails === "string" && emails) {
    try {
      const parsed = JSON.parse(emails);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
};

const InvoicePDF = ({
  invoice,
  client,
  organization,
  taxRates,
  i18n,
  appearance: appearanceOverride,
  texts: textsOverride,
}: {
  invoice: any;
  client: any;
  organization: any;
  taxRates: any;
  i18n: any;
  // Aperçus des réglages, avant enregistrement
  appearance?: PdfAppearance;
  texts?: ReturnType<typeof parseDocumentTexts>;
}) => {
  const appearance = appearanceOverride || parseAppearance(organization?.pdf_appearance);
  const texts = textsOverride || parseDocumentTexts(organization?.document_texts);
  const styles = makeStyles(appearance);
  const isQuote = invoice.kind === "quote";
  // Devis de travaux (mode « works ») : tableau de lignes comme une facture
  const quoteDetails: QuoteDetails | null =
    isQuote && quoteModeOf(invoice.quoteDetails) === "maintenance" ? parseQuoteDetails(invoice.quoteDetails) : null;
  const lineItems: any[] = invoice.lineItems || [];
  const showTax = lineItems.some((item) => item.taxRate);

  const money = (amount: number) =>
    pdfSafe(getFormattedNumber(amount, invoice.currency, i18n.locale, organization));
  const quantityLabel = (lineItem: any) => {
    const quantity = Number(lineItem.quantity);
    const formatted = Number.isFinite(quantity)
      ? new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 2 }).format(quantity)
      : "";
    const unit = pluralizeUnit(lineItem.unit, quantity);
    return pdfSafe(unit ? `${formatted} ${unit}` : formatted);
  };

  // Largeur des colonnes : sans TVA, la désignation récupère la place
  const widths = showTax
    ? { n: "5%", description: "48%", quantity: "14%", price: "12%", tax: "9%", total: "12%" }
    : { n: "5%", description: "55%", quantity: "14%", price: "13%", tax: "0%", total: "13%" };

  // Regroupe les lignes par taux de TVA
  const taxGroups = (() => {
    const groups: { [key: string]: { taxRate: any; subtotal: number; tax: number } } = {};
    lineItems.forEach((item: any) => {
      if (!item.total) return;
      const taxRateId = item.taxRate || "no-tax";
      const taxRate = item.taxRate ? taxRates?.find((rate: any) => rate.id === taxRateId) : null;
      if (!groups[taxRateId]) groups[taxRateId] = { taxRate, subtotal: 0, tax: 0 };
      groups[taxRateId].subtotal += item.total;
      groups[taxRateId].tax = taxRate?.percentage
        ? (groups[taxRateId].subtotal * taxRate.percentage) / 100
        : 0;
    });
    return Object.values(groups);
  })();

  const clientName = [client?.civility, client?.name].filter(Boolean).join(" ");
  const clientEmail = parseEmails(client?.emails)[0];
  const title = isQuote ? `Devis ${filled(invoice.number)}` : `Facture ${filled(invoice.number)}`;
  const legal = filled(texts.legalMentions);
  const terms = filled(isQuote ? texts.quoteTerms : texts.invoiceTerms);
  const acceptance = filled(texts.quoteAcceptance);
  const footerParts = [
    [filled(organization.bank_name), filled(organization.iban)].filter(Boolean).join(" "),
    filled(organization.registration_number) ? `SIRET ${filled(organization.registration_number)}` : "",
    filled(organization.vatin) ? `TVA ${filled(organization.vatin)}` : "",
  ].filter(Boolean);

  return (
    <I18nProvider i18n={i18n}>
      <Document title={title}>
        <Page size="A4" style={styles.page}>
          {/* Titre, intitulé et logo */}
          <View style={styles.row}>
            <View style={{ width: "60%" }}>
              <Text style={styles.title}>{title}</Text>
              {filled(invoice.subject) ? (
                <Text style={styles.subject}>{filled(invoice.subject)}</Text>
              ) : null}
            </View>
            <View style={{ width: "40%" }}>
              {organization.logo ? (
                <Image
                  src={organization.logo}
                  style={{ maxWidth: 120, maxHeight: 90, marginLeft: "auto", objectFit: "contain" }}
                />
              ) : null}
            </View>
          </View>

          {/* Client à gauche, entreprise à droite */}
          <View style={styles.row}>
            <View style={styles.half}>
              <Text style={styles.subtitle}>{clientName}</Text>
              {filled(client?.address) ? <Text style={styles.small}>{client.address}</Text> : null}
              {clientEmail ? <Text style={styles.small}>{clientEmail}</Text> : null}
              {filled(client?.phone) ? <Text style={styles.small}>{client.phone}</Text> : null}
            </View>
            <View style={[styles.half, { textAlign: "right" }]}>
              <Text style={styles.subtitle}>{filled(organization.name)}</Text>
              {filled(texts.activity) ? (
                <Text style={styles.activity}>{filled(texts.activity)}</Text>
              ) : null}
              {filled(organization.address) ? (
                <Text style={styles.small}>{organization.address}</Text>
              ) : null}
              {filled(organization.registration_number) ? (
                <Text style={styles.small}>SIRET : {organization.registration_number}</Text>
              ) : null}
              {filled(organization.phone) ? (
                <Text style={styles.small}>Tél : {organization.phone}</Text>
              ) : null}
              {filled(organization.email) ? (
                <Text style={styles.small}>{organization.email}</Text>
              ) : null}
              {filled(organization.website) ? (
                <Text style={styles.small}>{organization.website}</Text>
              ) : null}
            </View>
          </View>

          {/* Dates */}
          <View style={styles.row}>
            <View style={{ width: "22%" }}>
              <Text style={styles.label}>Date</Text>
              {invoice.dueDate ? (
                <Text style={styles.label}>{isQuote ? "Valable jusqu'au" : "Échéance"}</Text>
              ) : null}
              {!isQuote && invoice.overdueCharge ? (
                <Text style={styles.label}>Pénalités de retard</Text>
              ) : null}
            </View>
            <View>
              <Text style={[styles.small, { marginBottom: 8 }]}>{longFrenchDate(invoice.date)}</Text>
              {invoice.dueDate ? (
                <Text style={[styles.small, { marginBottom: 8 }]}>
                  {longFrenchDate(invoice.dueDate)}
                </Text>
              ) : null}
              {!isQuote && invoice.overdueCharge ? (
                <Text style={[styles.small, { marginBottom: 8 }]}>
                  {invoice.overdueCharge} % par jour
                </Text>
              ) : null}
            </View>
          </View>

{quoteDetails ? (
          <>
          {/* Devis d'entretien : prestation, puis planning */}
          <View wrap={false}>
            <View style={styles.tableHeader}>
              <Text style={[styles.headerCell, styles.first, { width: "72%" }]}>Prestation</Text>
              <Text style={[styles.headerCell, styles.last, { width: "28%" }]}>
                Prix par passage
              </Text>
            </View>
            <View style={[styles.tableRow, styles.tableRowLast]}>
              <View style={[styles.cell, styles.first, { width: "72%" }]}>
                <Text style={[styles.text, styles.bold, { marginBottom: 4 }]}>
                  {filled(quoteDetails?.title)}
                </Text>
                {includedItems(quoteDetails?.included).map((item, index) => (
                  <Text key={index} style={styles.small}>
                    -  {item}
                  </Text>
                ))}
              </View>
              <View style={[styles.cell, styles.last, { width: "28%", justifyContent: "center" }]}>
                <Text style={[styles.text, styles.bold, { textAlign: "right" }]}>
                  {money(Number(quoteDetails?.pricePerPassage) || 0)}
                </Text>
              </View>
            </View>
          </View>

          {legal ? <Text style={styles.legal}>{legal}</Text> : <View style={{ height: 16 }} />}

          {(quoteDetails?.schedule || []).length > 0 ? (
            <View wrap={false} style={{ marginBottom: 20 }}>
              <View style={styles.tableHeader}>
                <Text style={[styles.headerCell, styles.first, { width: "50%" }]}>Période</Text>
                <Text style={[styles.headerCell, { width: "50%" }]}>Fréquence de passage</Text>
              </View>
              {(quoteDetails?.schedule || []).map((row, index, rows) => (
                <View
                  key={index}
                  style={[styles.tableRow, ...(index === rows.length - 1 ? [styles.tableRowLast] : [])]}
                >
                  <Text style={[styles.cell, styles.first, { width: "50%" }]}>
                    {formatPeriod(row.period)}
                  </Text>
                  <Text style={[styles.cell, { width: "50%" }]}>{formatFrequency(row)}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {filled(invoice.customerNotes) ? (
            <Text style={[styles.terms, { marginBottom: 16 }]}>{invoice.customerNotes}</Text>
          ) : null}

          </>
          ) : (
          <>
          {/* Lignes */}
          <View>
            <View style={styles.tableHeader} fixed>
              <Text style={[styles.headerCell, styles.first, { width: widths.n }]}>#</Text>
              <Text style={[styles.headerCell, { width: widths.description }]}>Désignation</Text>
              <Text style={[styles.headerCell, { width: widths.quantity }]}>Qté</Text>
              <Text style={[styles.headerCell, { width: widths.price }]}>Prix unit.</Text>
              {showTax ? (
                <Text style={[styles.headerCell, { width: widths.tax }]}>TVA</Text>
              ) : null}
              <Text style={[styles.headerCell, styles.last, { width: widths.total }]}>Total</Text>
            </View>
            {lineItems.map((lineItem: any, index: number) => {
              const taxRate = taxRates?.find((rate: any) => rate.id === lineItem.taxRate);
              const isLast = index === lineItems.length - 1;
              // Ligne sans quantité ni prix = titre de lot (« Lot 1 – … »)
              const heading = !Number(lineItem.quantity) && !Number(lineItem.unitPrice);
              const num = lineItems.slice(0, index + 1).filter((l: any) => Number(l.quantity) || Number(l.unitPrice)).length;
              if (heading)
                return (
                  <View key={lineItem.id || index} wrap={false} style={[styles.tableRow, ...(isLast ? [styles.tableRowLast] : [])]}>
                    <Text style={[styles.cell, styles.first, styles.bold, { width: "100%", paddingTop: 10 }]}>
                      {filled(lineItem.description)}
                    </Text>
                  </View>
                );
              return (
                <View
                  key={lineItem.id || index}
                  wrap={false}
                  style={[styles.tableRow, ...(isLast ? [styles.tableRowLast] : [])]}
                >
                  <Text style={[styles.cell, styles.first, { width: widths.n }]}>{num}</Text>
                  <Text style={[styles.cell, { width: widths.description }]}>
                    {filled(lineItem.description)}
                  </Text>
                  <Text style={[styles.cell, { width: widths.quantity }]}>
                    {quantityLabel(lineItem)}
                  </Text>
                  <Text style={[styles.cell, { width: widths.price }]}>
                    {money(lineItem.unitPrice)}
                  </Text>
                  {showTax ? (
                    <Text style={[styles.cell, { width: widths.tax }]}>
                      {taxRate ? `${taxRate.percentage} %` : ""}
                    </Text>
                  ) : null}
                  <Text style={[styles.cell, styles.last, { width: widths.total }]}>
                    {money(lineItem.total)}
                  </Text>
                </View>
              );
            })}
          </View>

          {legal ? <Text style={styles.legal}>{legal}</Text> : <View style={{ height: 16 }} />}

          {/* Notes à gauche, totaux à droite */}
          <View style={[styles.row, { marginBottom: 24 }]} wrap={false}>
            <View style={{ width: "60%", paddingRight: 20 }}>
              {filled(invoice.customerNotes) ? (
                <Text style={styles.terms}>{invoice.customerNotes}</Text>
              ) : null}
            </View>
            <View style={{ width: "40%" }}>
              <View style={styles.totalLine}>
                <Text style={styles.small}>Sous-total</Text>
                <Text style={styles.small}>{money(invoice.subTotal)}</Text>
              </View>
              {showTax
                ? taxGroups.map((group, index) => (
                    <View key={`tax-${index}`} style={styles.totalLine}>
                      <Text style={styles.small}>
                        {group.taxRate
                          ? `${group.taxRate.name} ${group.taxRate.percentage} %`
                          : "TVA 0 %"}
                      </Text>
                      <Text style={styles.small}>{money(group.tax)}</Text>
                    </View>
                  ))
                : null}
              <View style={styles.totalsSeparator}>
                <View style={[styles.totalLine, { paddingTop: 8 }]}>
                  <Text style={[styles.text, styles.bold]}>
                    {isQuote ? "Total" : "Total à payer"}
                  </Text>
                  <Text style={[styles.text, styles.bold]}>{money(invoice.total)}</Text>
                </View>
              </View>
            </View>
          </View>

          </>
          )}

          {/* Conditions (devis ou facture) */}
          {terms ? <Text style={styles.terms}>{terms}</Text> : null}

          {/* Bon pour accord */}
          {isQuote ? (
            <View wrap={false}>
              {acceptance ? <Text style={styles.terms}>{acceptance}</Text> : null}
              <View style={styles.signatureRow}>
                <View style={styles.signatureBox}>
                  <Text style={styles.small}>Date :</Text>
                  <Text style={[styles.small, { marginTop: 18 }]}>Signature :</Text>
                </View>
              </View>
            </View>
          ) : null}

          {footerParts.length > 0 ? (
            <View style={styles.footer} fixed>
              {footerParts.map((part, index) => (
                <Text
                  key={index}
                  style={[
                    styles.small,
                    {
                      textAlign:
                        footerParts.length === 1
                          ? "center"
                          : index === 0
                            ? "left"
                            : index === footerParts.length - 1
                              ? "right"
                              : "center",
                    },
                  ]}
                >
                  {part}
                </Text>
              ))}
            </View>
          ) : null}
        </Page>
      </Document>
    </I18nProvider>
  );
};

export default InvoicePDF;
