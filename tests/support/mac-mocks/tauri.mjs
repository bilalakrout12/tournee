// Faux `invoke` de Tauri : la base SQLite du Mac en mémoire, avec les mêmes commandes et règles utiles aux tests.
export const db = { org: null, clients: new Map(), services: new Map(), invoices: new Map(), lines: new Map(), calls: [], otherOrgs: [] };
export function resetDb(org) {
  db.org = { id: 'o1', invoiceNumberFormat: 'F-{number}', invoiceNumberCounter: 0, quoteNumberFormat: 'DEV-{year}-{number}', quoteNumberCounter: 0, ...org };
  for (const k of ['clients', 'services', 'invoices', 'lines']) db[k] = new Map();
  db.calls = [];
  db.otherOrgs = [];
}
const withName = inv => ({ ...inv, clientName: (db.clients.get(inv.clientId) || {}).name });
export async function invoke(cmd, a = {}) {
  db.calls.push(cmd);
  switch (cmd) {
    case 'get_organization': return { ...db.org };
    case 'get_organizations': return [{ ...db.org }, ...db.otherOrgs];
    case 'get_clients': return [...db.clients.values()].filter(c => c.organizationId === a.organizationId).map(c => ({ ...c }));
    case 'get_client': return db.clients.has(a.clientId) ? { ...db.clients.get(a.clientId) } : null;
    case 'get_client_invoice_count': return [...db.invoices.values()].filter(i => i.clientId === a.clientId).length;
    case 'create_client': db.clients.set(a.client.id, { ...a.client }); return a.client;
    case 'update_client': db.clients.set(a.clientId, { ...db.clients.get(a.clientId), ...a.updates }); return null;
    case 'delete_client': db.clients.delete(a.clientId); return true;
    case 'get_services': return [...db.services.values()].filter(s => s.organizationId === a.organizationId).map(s => ({ ...s }));
    case 'save_service': db.services.set(a.service.id, { ...a.service }); return a.service;
    case 'delete_service': db.services.delete(a.serviceId); return true;
    case 'get_invoices': return [...db.invoices.values()].filter(i => i.organizationId === a.organizationId && i.kind === a.kind).map(withName);
    case 'get_invoice': return db.invoices.has(a.invoiceId) ? withName(db.invoices.get(a.invoiceId)) : null;
    case 'get_invoice_line_items': return (db.lines.get(a.invoiceId) || []).map(l => ({ ...l }));
    case 'create_invoice': {
      const { lineItems, ...inv } = a.invoice;
      db.invoices.set(inv.id, { ...inv });
      db.lines.set(inv.id, lineItems.map(l => ({ ...l, invoiceId: inv.id })));
      if (inv.kind === 'quote') db.org.quoteNumberCounter++; else db.org.invoiceNumberCounter++;
      return inv;
    }
    case 'update_invoice': {
      const { lineItems, ...u } = a.updates;
      db.invoices.set(a.invoiceId, { ...db.invoices.get(a.invoiceId), ...u });
      if (lineItems) db.lines.set(a.invoiceId, lineItems.map(l => ({ ...l, invoiceId: a.invoiceId })));
      return null;
    }
    case 'update_invoice_state': { const i = db.invoices.get(a.invoiceId); db.invoices.set(a.invoiceId, { ...i, state: a.state, paidAt: a.state === 'paid' ? a.paidAt ?? i.paidAt ?? 1 : null }); return null; }
    case 'delete_invoice': db.invoices.delete(a.invoiceId); db.lines.delete(a.invoiceId); return true;
    default: throw new Error(`Commande Tauri non simulée : ${cmd}`);
  }
}
