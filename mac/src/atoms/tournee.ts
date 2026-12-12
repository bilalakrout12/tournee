import { atom } from "jotai";
import { nanoid } from "nanoid";
import dayjs from "dayjs";
import { invoke } from "@tauri-apps/api/core";

import { organizationIdAtom } from "./organization";
import { setClientsAtom } from "./client";
import { setInvoicesAtom } from "./invoice";
import { generateClientCode } from "src/utils/client";
import { generateInvoiceNumber } from "src/utils/invoice";
import { clientEmails, invoiceLines, monthLabel, type TourneeInvoice } from "src/utils/tournee";

export const NEW_CLIENT = "__new__";

export type ImportChoice = {
  invoice: TourneeInvoice;
  clientId: string; // id d'un client Ardoise ou NEW_CLIENT
};

export type ImportResult = {
  invoiceId: string;
  number: string;
  clientName: string;
  total: number; // euros
  newClient: boolean;
};

/** Champs complets d'un client pour update_client (qui réécrit toutes les colonnes) */
const fullClient = (client: any, extra: Record<string, unknown>) => ({
  name: client.name ?? null,
  code: client.code ?? null,
  address: client.address ?? null,
  emails: JSON.stringify(clientEmails(client)),
  phone: client.phone ?? null,
  website: client.website ?? null,
  registration_number: client.registration_number ?? null,
  vatin: client.vatin ?? null,
  civility: client.civility ?? null,
  ...extra,
});

/**
 * Crée en brouillon les factures d'un fichier Tournée, et les clients qui manquent.
 * - Un client nouveau reprend l'identifiant Ardoise que Tournée lui a donné (s'il est
 *   libre), pour être reconnu directement aux imports suivants.
 * - Une fiche existante n'est jamais écrasée : seuls les champs vides sont complétés.
 * - Les numéros suivent le compteur de l'entreprise, comme une facture faite à la main.
 */
export const importTourneeAtom = atom(
  null,
  async (
    get,
    set,
    {
      choices,
      clients,
      maintenanceId,
    }: { choices: ImportChoice[]; clients: any[]; maintenanceId?: string | null },
  ): Promise<{ results: ImportResult[]; error: string | null }> => {
    const organizationId = get(organizationIdAtom);
    const results: ImportResult[] = [];
    let error: string | null = null;
    let knownClients = [...clients];

    try {
      if (!organizationId) throw new Error("Aucune entreprise sélectionnée");
      // Relu à chaque import : le compteur de factures doit être à jour
      const organization = await invoke<any>("get_organization", { organizationId });
      if (!organization) throw new Error("Entreprise introuvable");
      const format = organization.invoiceNumberFormat || "{number}";
      let counter = Number(organization.invoiceNumberCounter) || 0;

      for (const { invoice, clientId } of choices) {
        // 1. Client
        let client = knownClients.find((c) => c.id === clientId);
        let newClient = false;
        if (clientId === NEW_CLIENT || !client) {
          let id = invoice.client.ardoiseId || nanoid();
          if (invoice.client.ardoiseId) {
            // L'identifiant peut déjà servir (client d'une autre entreprise) : on en prend un neuf
            const taken = await invoke<any>("get_client", { clientId: id });
            if (taken) id = nanoid();
          }
          client = await invoke<any>("create_client", {
            client: {
              id,
              organizationId,
              name: invoice.client.name,
              code: generateClientCode(invoice.client.name),
              address: invoice.client.address || null,
              emails: JSON.stringify(invoice.client.email ? [invoice.client.email] : []),
              phone: invoice.client.phone || null,
              website: null,
              registration_number: null,
              vatin: null,
              civility: null,
            },
          });
          knownClients = [...knownClients, client];
          newClient = true;
        } else {
          const extra: Record<string, unknown> = {};
          if (invoice.client.phone && !client.phone) extra.phone = invoice.client.phone;
          if (invoice.client.address && !client.address) extra.address = invoice.client.address;
          if (invoice.client.email && clientEmails(client).length === 0) {
            extra.emails = JSON.stringify([invoice.client.email]);
          }
          if (Object.keys(extra).length) {
            client = await invoke<any>("update_client", {
              clientId: client.id,
              updates: fullClient(client, extra),
            });
            knownClients = knownClients.map((c) => (c.id === client.id ? client : c));
          }
        }

        // 2. Lignes (montants déjà en centimes dans le fichier)
        // Entretien regroupé sur une ligne avec les dates, produits ligne par ligne
        const lineItems = invoiceLines(invoice).map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxRate: null,
          serviceId: line.unit === "passage" ? maintenanceId || null : null,
          serviceDates: line.dates ? JSON.stringify(line.dates) : null,
          unit: line.unit,
        }));
        const total = lineItems.reduce(
          (sum, line) => sum + Math.round(line.quantity * line.unitPrice),
          0,
        );

        // 3. Facture en brouillon, datée comme dans Tournée
        const date = dayjs(invoice.date);
        counter += 1;
        const number = generateInvoiceNumber(format, counter, date.toDate(), client.code || "");
        const hasPassages = invoice.lines.some((line) => line.kind === "entretien");
        const created = await invoke<any>("create_invoice", {
          invoice: {
            id: nanoid(),
            organizationId,
            number,
            state: "draft",
            clientId: client.id,
            date: date.valueOf(),
            dueDate: date.add(Number(organization.due_days) || 0, "day").valueOf(),
            currency: organization.currency || "EUR",
            customerNotes: organization.customerNotes ?? null,
            overdueCharge: organization.overdueCharge ?? 0,
            total,
            taxTotal: 0,
            subTotal: total,
            lineItems,
            kind: "invoice",
            subject: `${hasPassages ? "Entretien de piscine" : "Prestations"} – ${monthLabel(invoice.month)}`,
            importKey: invoice.key,
          },
        });
        results.push({
          invoiceId: created.id,
          number: created.number,
          clientName: client.name,
          total: total / 100,
          newClient,
        });
      }
    } catch (err) {
      // Arrêt au premier problème : ce qui est déjà créé reste listé
      console.error("Tournée import failed:", err);
      error = String(err);
    }

    // Rafraîchit le compteur de factures, les clients et la liste des factures
    if (organizationId) {
      set(organizationIdAtom, null);
      set(organizationIdAtom, organizationId);
    }
    await set(setClientsAtom);
    await set(setInvoicesAtom, "invoice");
    return { results, error };
  },
);
