// Tournée Mac : synchronisation de la base partagée (mac/src/utils/sync.ts),
// avec une fausse base locale (Tauri) et un faux cloud en mémoire.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, resetDb } from '../support/mac-mocks/tauri.mjs';
import { cloud, resetCloud } from '../support/mac-mocks/cloud.mjs';

const store = new Map();
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const { syncShared } = await import('../../mac/src/utils/sync.ts');

const ORG = 'o1';
// Horodatage toujours croissant (deux modifications réelles n'ont jamais le même instant)
let tick = Date.now() + 60_000;
const later = () => new Date(++tick).toISOString();
const client = (id, name, extra = {}) => ({ id, organizationId: ORG, name, civility: 'M.', code: 'DU', address: null, emails: '["a@b.fr"]', phone: null, website: null, registration_number: null, vatin: null, ...extra });
const invoice = (id, extra = {}) => ({ id, organizationId: ORG, kind: 'invoice', number: 'F-1', state: 'sent', clientId: 'c1', date: 1765500000000, dueDate: null, currency: 'EUR', customerNotes: null, subject: null, quoteDetails: null, importKey: null, total: 28000, subTotal: 28000, taxTotal: 0, ...extra });
const lines = (id, list) => db.lines.set(id, list.map(l => ({ invoiceId: id, taxRate: null, serviceId: null, serviceDates: null, unit: null, ...l })));
/** Écriture faite ailleurs (Claude, iPhone) dans la base partagée */
const remote = (col, id, data) => { cloud[col][id] = { ...(cloud[col][id] || { id }), ...data, by: 'claude', updatedAt: later(), organizationId: ORG }; };

beforeEach(async () => {
  store.clear();
  resetCloud();
  resetDb({ invoiceNumberCounter: 1 });
  db.clients.set('c1', client('c1', 'DURAND Paul'));
  db.invoices.set('f1', invoice('f1'));
  lines('f1', [{ description: 'Entretien', quantity: 4, unitPrice: 7000 }]);
  db.invoices.set('d1', invoice('d1', { kind: 'quote', number: 'DEV-2026-1', state: 'draft', total: 50000, subTotal: 50000 }));
  lines('d1', [{ description: 'Remise en route', quantity: 1, unitPrice: 50000 }]);
  db.services.set('s1', { id: 's1', organizationId: ORG, name: 'Entretien', description: null, unit: 'passage', unitPrice: 7000, taxRate: null, usesCalendar: true });
  await syncShared(ORG); // état initial : tout est copié
});

describe('envoi des données du Mac', () => {
  test('première passe : clients, factures, devis et prestations copiés, signés « mac »', () => {
    assert.equal(cloud.mac_clients.c1.name, 'DURAND Paul');
    assert.deepEqual(cloud.mac_clients.c1.emails, ['a@b.fr']);
    assert.equal(cloud.mac_docs.f1.lineItems[0].unitPrice, 7000);
    assert.equal(cloud.mac_docs.d1.kind, 'quote');
    assert.equal(cloud.mac_services.s1.name, 'Entretien');
    assert.ok(Object.values(cloud.mac_docs).every(d => d.by === 'mac' && d.organizationId === ORG && d.updatedAt));
  });
  test('rien de changé : rien n’est renvoyé', async () => {
    const r = await syncShared(ORG);
    assert.equal(r.pushed, 0);
    assert.equal(r.applied, 0);
  });
  test('modification et suppression locales', async () => {
    db.clients.set('c1', { ...db.clients.get('c1'), phone: '06 00' });
    db.invoices.delete('d1');
    const r = await syncShared(ORG);
    assert.equal(r.pushed, 2);
    assert.equal(cloud.mac_clients.c1.phone, '06 00');
    assert.equal(cloud.mac_docs.d1.deleted, true);
  });
});

describe('modifications venues de Claude ou de l’iPhone', () => {
  test('nouveau client : créé sur le Mac avec le nom uniformisé, réécrit par le Mac', async () => {
    remote('mac_clients', 'c2', { name: 'MARTIN luc', civility: 'Monsieur', emails: ['m@ex.fr'] });
    const r = await syncShared(ORG);
    assert.equal(r.applied, 1);
    assert.equal(db.clients.get('c2').name, 'MARTIN Luc');
    assert.equal(db.clients.get('c2').civility, 'M.');
    assert.equal(cloud.mac_clients.c2.by, 'mac');
    assert.equal(cloud.mac_clients.c2.appliedFrom, 'claude');
    assert.equal((await syncShared(ORG)).applied, 0, 'appliqué une seule fois');
  });
  test('nouvelle facture : brouillon numéroté par le Mac, totaux recalculés', async () => {
    remote('mac_docs', 'f2', { kind: 'invoice', number: 'PIRATE', state: 'paid', clientId: 'c1', date: 1765500000000, lineItems: [{ description: 'Pompe', quantity: 2, unitPrice: 15000 }], total: 1 });
    await syncShared(ORG);
    const f2 = db.invoices.get('f2');
    assert.equal(f2.number, 'F-2');
    assert.equal(f2.state, 'draft', 'une facture créée ailleurs reste un brouillon');
    assert.equal(f2.total, 30000);
    assert.equal(db.org.invoiceNumberCounter, 2);
    assert.equal(cloud.mac_docs.f2.number, 'F-2');
  });
  test('client inconnu : facture refusée avec la raison', async () => {
    remote('mac_docs', 'f3', { kind: 'invoice', clientId: 'inconnu', lineItems: [] });
    const r = await syncShared(ORG);
    assert.equal(r.refused, 1);
    assert.equal(db.invoices.has('f3'), false);
    assert.match(cloud.mac_docs.f3.syncError, /Client introuvable/);
    assert.notEqual(cloud.mac_docs.f3.deleted, true, 'le refus reste lisible, le document n’est pas effacé');
    assert.equal((await syncShared(ORG)).refused, 0, 'pas de nouveau refus tant que rien ne change');
    remote('mac_docs', 'f3', { clientId: 'c1', syncError: null });
    assert.equal((await syncShared(ORG)).applied, 1, 'corrigé ensuite : accepté');
    assert.ok(db.invoices.has('f3'));
  });
  test('facture émise : contenu refusé, changement d’état accepté', async () => {
    remote('mac_docs', 'f1', { ...cloud.mac_docs.f1, lineItems: [{ description: 'Entretien', quantity: 5, unitPrice: 7000 }] });
    let r = await syncShared(ORG);
    assert.equal(r.refused, 1);
    assert.equal(db.lines.get('f1')[0].quantity, 4, 'facture inchangée');
    assert.match(cloud.mac_docs.f1.syncError, /contenu non modifiable/);
    assert.equal(cloud.mac_docs.f1.lineItems[0].quantity, 4, 'la version du Mac est remise dans le cloud');
    remote('mac_docs', 'f1', { ...cloud.mac_docs.f1, state: 'paid', syncError: null });
    r = await syncShared(ORG);
    assert.equal(r.refused, 0);
    assert.equal(db.invoices.get('f1').state, 'paid');
  });
  test('devis brouillon modifié : lignes et totaux mis à jour', async () => {
    remote('mac_docs', 'd1', { ...cloud.mac_docs.d1, subject: 'Remise en route 2027', lineItems: [{ description: 'Remise en route', quantity: 1, unitPrice: 55000 }] });
    await syncShared(ORG);
    assert.equal(db.invoices.get('d1').subject, 'Remise en route 2027');
    assert.equal(db.invoices.get('d1').total, 55000);
    assert.equal(cloud.mac_docs.d1.total, 55000);
  });
  test('suppression d’un devis : appliquée, sans renvoi du document supprimé', async () => {
    remote('mac_docs', 'd1', { deleted: true });
    const r = await syncShared(ORG);
    assert.equal(r.applied, 1);
    assert.equal(db.invoices.has('d1'), false);
    assert.equal(cloud.mac_docs.d1.deleted, true, 'reste supprimé dans le cloud');
    assert.notEqual(cloud.mac_docs.d1.by, 'mac', 'le Mac ne le recrée pas');
    assert.equal((await syncShared(ORG)).pushed, 0);
  });
  test('suppressions refusées : facture émise, client qui a des factures', async () => {
    remote('mac_docs', 'f1', { deleted: true });
    remote('mac_clients', 'c1', { deleted: true });
    const r = await syncShared(ORG);
    assert.equal(r.refused, 2);
    assert.ok(db.invoices.has('f1') && db.clients.has('c1'));
    assert.match(cloud.mac_docs.f1.syncError, /suppression interdite/);
    assert.match(cloud.mac_clients.c1.syncError, /suppression refusée/);
  });
  test('prestation modifiée puis supprimée', async () => {
    remote('mac_services', 's1', { name: 'Entretien complet', unitPrice: 7500 });
    await syncShared(ORG);
    assert.equal(db.services.get('s1').unitPrice, 7500);
    remote('mac_services', 's1', { deleted: true });
    await syncShared(ORG);
    assert.equal(db.services.has('s1'), false);
    assert.notEqual(cloud.mac_services.s1.by, 'mac');
  });
  test('une autre entreprise du Mac n’est pas touchée', async () => {
    cloud.mac_clients.x = { id: 'x', name: 'AUTRE', by: 'claude', updatedAt: later(), organizationId: 'o2' };
    await syncShared(ORG);
    assert.equal(db.clients.has('x'), false);
  });
  test('après une modification reçue, seule la pièce concernée est relue', async () => {
    remote('mac_docs', 'd1', { ...cloud.mac_docs.d1, subject: 'x' });
    db.calls.length = 0;
    await syncShared(ORG);
    assert.equal(db.calls.filter(c => c === 'get_invoices').length, 2, 'une seule lecture complète (factures + devis)');
    assert.equal(db.calls.filter(c => c === 'get_invoice').length, 1);
  });
});

test('date de paiement : transmise, reprise, et jamais prise pour une modification de contenu', async () => {
  remote('mac_docs', 'f1', { state: 'paid', paidAt: 1767000000000 });
  assert.equal((await syncShared(ORG)).refused, 0);
  assert.deepEqual([db.invoices.get('f1').state, db.invoices.get('f1').paidAt], ['paid', 1767000000000]);
  assert.equal(cloud.mac_docs.f1.paidAt, 1767000000000);
  remote('mac_docs', 'f1', { paidAt: 1767100000000 });
  await syncShared(ORG);
  assert.equal(db.invoices.get('f1').paidAt, 1767100000000);
  remote('mac_docs', 'f1', { state: 'sent' });
  await syncShared(ORG);
  assert.deepEqual([db.invoices.get('f1').state, db.invoices.get('f1').paidAt], ['sent', null]);
});
