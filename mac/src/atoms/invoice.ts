import { atom } from "jotai";
import { message } from "antd";
import { nanoid } from "nanoid";
import { t } from "@lingui/core/macro";
import dayjs from "dayjs";
import isEqual from "lodash/isEqual";
import omit from "lodash/omit";
import orderBy from "lodash/orderBy";
import keyBy from "lodash/keyBy";
import map from "lodash/map";
import reject from "lodash/reject";
import { invoke } from "@tauri-apps/api/core";

import { centsToUnits, unitsToCents, multiplyDecimal } from "src/utils/currency";
import { organizationIdAtom, organizationAtom, nextInvoiceNumberAtom, nextQuoteNumberAtom } from "./organization";
import { parseServiceDates } from "src/utils/passages";
import { parseQuoteDetails } from "src/utils/quote";

export type DocumentKind = "invoice" | "quote";

// Prépare une ligne pour l'enregistrement (centimes, dates de passage en JSON)
const serializeLineItem = (item: any) => ({
  ...omit(item, ["id", "total"]),
  unitPrice: unitsToCents(item.unitPrice),
  serviceDates: Array.isArray(item.serviceDates)
    ? JSON.stringify(item.serviceDates)
    : (item.serviceDates ?? null),
});

// Invoices
export const invoicesAtom = atom<any[]>([]);
export const setInvoicesAtom = atom(null, async (get, set, kind: DocumentKind = "invoice") => {
  const organizationId = get(organizationIdAtom);
  try {
    const response = await invoke<any[]>("get_invoices", { organizationId, kind });
    // Convert cents to units for display
    const invoicesWithUnits = response.map((invoice) => ({
      ...invoice,
      total: centsToUnits(invoice.total),
      taxTotal: centsToUnits(invoice.taxTotal),
      subTotal: centsToUnits(invoice.subTotal),
    }));
    set(invoicesAtom, invoicesWithUnits);
  } catch (error) {
    console.error("Failed to fetch invoices:", error);
    message.error(t`Failed to fetch invoices`);
    set(invoicesAtom, []);
  }
});

// Invoice
export const invoiceIdAtom = atom<string | null>(null);
/** Une facture ou un devis complet (lignes comprises), montants en euros */
export const loadInvoice = async (invoiceId: string) => {
    try {
      const [invoice, lineItems] = await Promise.all([
        invoke<any>("get_invoice", { invoiceId }),
        invoke<any[]>("get_invoice_line_items", { invoiceId }),
      ]);

      if (!invoice) return null;

      return {
        ...invoice,
        date: dayjs(invoice.date),
        dueDate: invoice.dueDate ? dayjs(invoice.dueDate) : null,
        // Convert cents to currency units for display
        total: centsToUnits(invoice.total),
        taxTotal: centsToUnits(invoice.taxTotal),
        subTotal: centsToUnits(invoice.subTotal),
        lineItems: (lineItems || []).map((item: any) => ({
          ...item,
          unitPrice: centsToUnits(item.unitPrice),
          total: centsToUnits(multiplyDecimal(item.quantity, item.unitPrice)),
          serviceDates: parseServiceDates(item.serviceDates),
        })),
      };
    } catch (error) {
      console.error("Failed to fetch invoice:", error);
      return null;
    }
};
export const invoiceAtom = atom(
  async (get) => {
    const invoiceId = get(invoiceIdAtom);
    return invoiceId ? loadInvoice(invoiceId) : null;
  },
  async (get, set, newValues: any) => {
    const invoiceId = get(invoiceIdAtom);

    const invoice = omit(newValues, "lineItems");
    const lineItems = newValues.lineItems || [];

    try {
      if (!invoiceId) {
        // Insert
        const invoiceData = {
          ...invoice,
          id: nanoid(),
          organizationId: get(organizationIdAtom),
          kind: invoice.kind || "invoice",
          state: invoice.state || "draft", // Default to draft if not specified
          // Convert dayjs objects to unix timestamps
          date: invoice.date?.valueOf ? invoice.date.valueOf() : invoice.date,
          dueDate: invoice.dueDate?.valueOf ? invoice.dueDate.valueOf() : invoice.dueDate,
          // Convert currency units to cents for storage
          total: unitsToCents(invoice.total),
          taxTotal: unitsToCents(invoice.taxTotal),
          subTotal: unitsToCents(invoice.subTotal),
          overdueCharge: invoice.overdueCharge,
          lineItems: lineItems.map(serializeLineItem),
        };

        const createdInvoice = await invoke<any>("create_invoice", {
          invoice: invoiceData,
        });

        set(invoiceIdAtom, createdInvoice.id);
        message.success(invoiceData.kind === "quote" ? "Devis créé" : t`Invoice created`);

        // Update the invoices list
        const invoices: any = get(invoicesAtom);
        set(invoicesAtom, [createdInvoice, ...invoices]);

        // Force refresh organization data to get updated invoice counter
        const currentOrgId = get(organizationIdAtom);
        if (currentOrgId) {
          set(organizationIdAtom, null);
          set(organizationIdAtom, currentOrgId);
        }
      } else {
        // Update
        const updateData = {
          ...invoice,
          // Convert dayjs objects to unix timestamps
          date: invoice.date?.valueOf ? invoice.date.valueOf() : invoice.date,
          dueDate: invoice.dueDate?.valueOf ? invoice.dueDate.valueOf() : invoice.dueDate,
          // Convert currency units to cents for storage
          total: invoice.total ? unitsToCents(invoice.total) : undefined,
          taxTotal: invoice.taxTotal ? unitsToCents(invoice.taxTotal) : undefined,
          subTotal: invoice.subTotal ? unitsToCents(invoice.subTotal) : undefined,
          overdueCharge: invoice.overdueCharge,
          lineItems: lineItems ? lineItems.map(serializeLineItem) : undefined,
        };

        const updatedInvoice = await invoke<any>("update_invoice", {
          invoiceId,
          updates: updateData,
        });

        message.success(updatedInvoice.kind === "quote" ? "Devis enregistré" : t`Invoice updated successfully`);

        // Update the invoices list
        const invoices: any = get(invoicesAtom);
        const mergedInvoices: any = keyBy([...invoices, updatedInvoice], "id");
        set(invoicesAtom, orderBy(map(mergedInvoices), "date", "desc"));
      }
    } catch (error) {
      console.error("Invoice operation failed:", error);
      if (!invoiceId) {
        message.error(t`Invoice creation failed`);
      } else {
        message.error(t`Invoice update failed`);
      }
    }
  },
);

// Delete invoice
export const deleteInvoiceAtom = atom(null, async (get, set, invoiceId: string) => {
  try {
    const success = await invoke<boolean>("delete_invoice", { invoiceId });

    if (success) {
      // Remove invoice from the list
      const invoices: any = reject(get(invoicesAtom), (obj: any) => isEqual(obj.id, invoiceId));
      set(invoicesAtom, invoices);
      message.success(t`Invoice deleted`);
    } else {
      message.error(t`Invoice deletion failed`);
    }
  } catch (error) {
    console.error("Failed to delete invoice:", error);
    message.error(t`Invoice deletion failed`);
  }
});

// Update invoice state only
export const updateInvoiceStateAtom = atom(
  null,
  async (get, set, { invoiceId, state }: { invoiceId: string; state: string }) => {
    try {
      const updatedInvoice = await invoke<any>("update_invoice_state", {
        invoiceId,
        state,
      });

      message.success(t`Invoice state updated`);

      // Update the invoices list
      const invoices: any = get(invoicesAtom);
      const invoiceWithUnits = {
        ...updatedInvoice,
        total: centsToUnits(updatedInvoice.total),
        taxTotal: centsToUnits(updatedInvoice.taxTotal),
        subTotal: centsToUnits(updatedInvoice.subTotal),
      };
      const mergedInvoices: any = keyBy([...invoices, invoiceWithUnits], "id");
      set(invoicesAtom, orderBy(map(mergedInvoices), "date", "desc"));
    } catch (error) {
      console.error("Failed to update invoice state:", error);
      message.error(t`Failed to update invoice state`);
    }
  },
);

// Duplicate invoice
export const duplicateInvoiceAtom = atom(null, async (get, set, invoiceId: string) => {
  try {
    // Fetch the original invoice with line items
    const [originalInvoice, lineItems] = await Promise.all([
      invoke<any>("get_invoice", { invoiceId }),
      invoke<any[]>("get_invoice_line_items", { invoiceId }),
    ]);

    if (!originalInvoice) {
      message.error(t`Invoice not found`);
      return null;
    }

    // Generate new invoice (or quote) number
    const isQuote = originalInvoice.kind === "quote";
    const nextNumber = await get(isQuote ? nextQuoteNumberAtom : nextInvoiceNumberAtom);
    if (!nextNumber) {
      message.error(t`Failed to generate invoice number`);
      return null;
    }

    // Create new invoice data with duplicated information
    const newInvoiceId = nanoid();
    const currentDate = dayjs();
    const duplicatedInvoice = {
      id: newInvoiceId,
      organizationId: get(organizationIdAtom),
      number: nextNumber,
      kind: originalInvoice.kind || "invoice",
      subject: originalInvoice.subject ?? null,
      quoteDetails: originalInvoice.quoteDetails ?? null,
      state: "draft", // Always start as draft
      clientId: originalInvoice.clientId,
      date: currentDate.valueOf(),
      dueDate: originalInvoice.dueDate
        ? currentDate
            .add(dayjs(originalInvoice.dueDate).diff(dayjs(originalInvoice.date), "day"), "day")
            .valueOf()
        : null,
      currency: originalInvoice.currency,
      total: originalInvoice.total,
      taxTotal: originalInvoice.taxTotal,
      subTotal: originalInvoice.subTotal,
      customerNotes: originalInvoice.customerNotes,
      overdueCharge: originalInvoice.overdueCharge,
      lineItems: (lineItems || []).map((item: any) => ({
        ...omit(item, ["id", "invoiceId", "createdAt"]),
      })),
    };

    // Create the duplicated invoice
    const createdInvoice = await invoke<any>("create_invoice", {
      invoice: duplicatedInvoice,
    });

    message.success(t`Invoice duplicated successfully`);

    // Update the invoices list
    const invoices: any = get(invoicesAtom);
    const invoiceWithUnits = {
      ...createdInvoice,
      total: centsToUnits(createdInvoice.total),
      taxTotal: centsToUnits(createdInvoice.taxTotal),
      subTotal: centsToUnits(createdInvoice.subTotal),
    };
    set(invoicesAtom, [invoiceWithUnits, ...invoices]);

    // Force refresh organization data to get updated invoice counter
    const currentOrgId = get(organizationIdAtom);
    if (currentOrgId) {
      set(organizationIdAtom, null);
      set(organizationIdAtom, currentOrgId);
    }

    return createdInvoice.id;
  } catch (error) {
    console.error("Failed to duplicate invoice:", error);
    message.error(t`Invoice duplication failed`);
    return null;
  }
});

// Lignes de la facture issue d'un devis. Pour un devis d'entretien : une ligne
// "prestation" au prix par passage, quantité 0 (les jours de passage se cochent
// ensuite avec le calendrier).
const quoteLineItems = (quote: any, lineItems: any[]) => {
  const details = maintenanceDetails(quote.quoteDetails);
  if (!details) {
    return (lineItems || []).map((item: any) => ({
      ...omit(item, ["id", "invoiceId", "createdAt", "position"]),
    }));
  }
  return [
    {
      description: details.title || "Prestation",
      quantity: 0,
      unit: "passage",
      // create_invoice reçoit des centimes (comme les lignes lues en base)
      unitPrice: unitsToCents(details.pricePerPassage || 0),
      serviceId: details.serviceId || null,
      serviceDates: null,
      taxRate: null,
    },
  ];
};

// Devis de travaux (mode « works ») : on reprend ses lignes telles quelles
function maintenanceDetails(raw: unknown) {
  const d = parseQuoteDetails(raw);
  return d && (d as any).mode === "works" ? null : d;
}

// Transforme un devis accepté en facture (mêmes lignes, nouveau numéro de facture)
export const convertQuoteToInvoiceAtom = atom(null, async (get, set, quoteId: string) => {
  try {
    const [quote, lineItems] = await Promise.all([
      invoke<any>("get_invoice", { invoiceId: quoteId }),
      invoke<any[]>("get_invoice_line_items", { invoiceId: quoteId }),
    ]);
    if (!quote) {
      message.error("Devis introuvable");
      return null;
    }

    const organization = await get(organizationAtom);
    const nextNumber = await get(nextInvoiceNumberAtom);
    if (!nextNumber) {
      message.error(t`Failed to generate invoice number`);
      return null;
    }

    const today = dayjs();
    const dueDays = organization?.due_days || 0;
    const details = maintenanceDetails(quote.quoteDetails);
    const invoiceData = {
      id: nanoid(),
      organizationId: get(organizationIdAtom),
      number: nextNumber,
      kind: "invoice",
      sourceQuoteId: quote.id,
      subject: quote.subject ?? null,
      state: "draft",
      clientId: quote.clientId,
      date: today.valueOf(),
      dueDate: today.add(dueDays, "day").valueOf(),
      currency: quote.currency,
      // Devis d'entretien : la facture démarre à 0, on coche ensuite les jours de passage
      total: details ? 0 : quote.total,
      taxTotal: details ? 0 : quote.taxTotal,
      subTotal: details ? 0 : quote.subTotal,
      customerNotes: organization?.customerNotes ?? quote.customerNotes,
      overdueCharge: organization?.overdueCharge ?? 0,
      lineItems: quoteLineItems(quote, lineItems),
    };

    const createdInvoice = await invoke<any>("create_invoice", { invoice: invoiceData });
    await invoke<any>("update_invoice_state", { invoiceId: quote.id, state: "accepted" });
    message.success(`Facture ${createdInvoice.number} créée à partir du devis`);

    // Rafraîchit le compteur de factures
    const currentOrgId = get(organizationIdAtom);
    if (currentOrgId) {
      set(organizationIdAtom, null);
      set(organizationIdAtom, currentOrgId);
    }
    return createdInvoice.id as string;
  } catch (error) {
    console.error("Failed to convert quote:", error);
    message.error("Transformation du devis impossible");
    return null;
  }
});
