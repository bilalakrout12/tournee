import { atom } from "jotai";
import { message } from "antd";
import { invoke } from "@tauri-apps/api/core";

import { centsToUnits, unitsToCents } from "src/utils/currency";
import { organizationIdAtom } from "./organization";

export type Service = {
  id: string;
  organizationId: string;
  name: string;
  description?: string | null;
  unit?: string | null;
  unitPrice: number; // en euros (converti depuis les centimes)
  taxRate?: string | null;
  usesCalendar: boolean;
};

// Catalogue des prestations
export const servicesAtom = atom<Service[]>([]);
servicesAtom.debugLabel = "servicesAtom";

export const setServicesAtom = atom(null, async (get, set) => {
  const organizationId = get(organizationIdAtom);
  if (!organizationId) return;
  try {
    const response = await invoke<any[]>("get_services", { organizationId });
    set(
      servicesAtom,
      response.map((service) => ({
        ...service,
        unitPrice: centsToUnits(service.unitPrice),
        usesCalendar: Boolean(service.usesCalendar),
      })),
    );
  } catch (error) {
    console.error("Failed to fetch services:", error);
    message.error("Impossible de charger les prestations");
    set(servicesAtom, []);
  }
});

export const saveServiceAtom = atom(null, async (get, set, values: Partial<Service>) => {
  try {
    await invoke<any>("save_service", {
      service: {
        id: values.id || null,
        organizationId: get(organizationIdAtom),
        name: values.name,
        description: values.description || null,
        unit: values.unit || null,
        unitPrice: unitsToCents(values.unitPrice || 0),
        taxRate: values.taxRate || null,
        usesCalendar: Boolean(values.usesCalendar),
      },
    });
    message.success("Prestation enregistrée");
    await set(setServicesAtom);
    return true;
  } catch (error) {
    console.error("Failed to save service:", error);
    message.error("Enregistrement de la prestation impossible");
    return false;
  }
});

export const deleteServiceAtom = atom(null, async (_get, set, serviceId: string) => {
  try {
    await invoke<boolean>("delete_service", { serviceId });
    message.success("Prestation supprimée");
    await set(setServicesAtom);
    await set(setClientServicePricesAtom);
  } catch (error) {
    console.error("Failed to delete service:", error);
    message.error("Suppression impossible");
  }
});

// Tarifs spécifiques par client : { [clientId]: { [serviceId]: prix en euros } }
export type ClientPrices = Record<string, Record<string, number>>;

export const clientServicePricesAtom = atom<ClientPrices>({});
clientServicePricesAtom.debugLabel = "clientServicePricesAtom";

export const setClientServicePricesAtom = atom(null, async (get, set) => {
  const organizationId = get(organizationIdAtom);
  if (!organizationId) return;
  try {
    const rows = await invoke<any[]>("get_client_service_prices", { organizationId });
    const prices: ClientPrices = {};
    for (const row of rows) {
      prices[row.clientId] = prices[row.clientId] || {};
      prices[row.clientId][row.serviceId] = centsToUnits(row.unitPrice);
    }
    set(clientServicePricesAtom, prices);
  } catch (error) {
    console.error("Failed to fetch client prices:", error);
    set(clientServicePricesAtom, {});
  }
});

/** Enregistre les tarifs d'un client ; les cases vides reprennent le prix du catalogue */
export const saveClientServicePrices = async (
  clientId: string,
  prices: Record<string, number | null | undefined> | undefined,
) => {
  const list = Object.entries(prices || {})
    .filter(([, price]) => price !== null && price !== undefined && !Number.isNaN(Number(price)))
    .map(([serviceId, price]) => ({ serviceId, unitPrice: unitsToCents(Number(price)) }));
  await invoke<boolean>("set_client_service_prices", { clientId, prices: list });
};

/** Prix d'une prestation pour un client : tarif du client, sinon prix du catalogue */
export const priceForClient = (
  service: Service | undefined,
  clientId: string | undefined,
  prices: ClientPrices,
): number | undefined => {
  if (!service) return undefined;
  const specific = clientId ? prices[clientId]?.[service.id] : undefined;
  return specific !== undefined ? specific : service.unitPrice;
};
