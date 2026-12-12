// Tournée Mac : reprise des devis faits sur l'iPhone (mac/src/utils/remote.ts → importRemoteQuotes).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, resetDb } from '../support/mac-mocks/tauri.mjs';
import { cloud, resetCloud } from '../support/mac-mocks/cloud.mjs';

const { importRemoteQuotes } = await import('../../mac/src/utils/remote.ts');
const ORG = 'o1';
const quote = (id, extra = {}) => ({
  id, organizationId: ORG, number: 'DEV-2026-' + id.slice(1), date: '2026-12-12', validUntil: '2027-01-11', currency: 'EUR', createdAt: '2026-12-12T10:00:00Z',
  client: { name: 'M. MARTIN Luc', email: 'm@ex.fr' }, details: { title: 'Entretien', pricePerPassage: 70, schedule: [{ period: ['2000-05', '2000-09'], frequency: 'weekly' }] }, ...extra,
});

beforeEach(() => {
  resetCloud();
  resetDb();
  db.clients.set('c1', { id: 'c1', organizationId: ORG, name: 'DURAND Paul', civility: 'M.' });
});

test('devis repris : client créé (nom uniformisé), prix en centimes, numéro conservé, marqué repris', async () => {
  cloud.quotes.q5 = quote('q5', { sentAt: '2026-12-12T11:00:00Z' });
  assert.equal(await importRemoteQuotes(ORG), 1);
  const inv = [...db.invoices.values()][0];
  assert.equal(inv.number, 'DEV-2026-5');
  assert.equal(inv.state, 'sent');
  assert.equal(inv.total, 7000);
  assert.equal(inv.importKey, 'iphone:q5');
  assert.deepEqual(JSON.parse(inv.quoteDetails).schedule, [{ period: ['2000-05', '2000-09'], frequency: 'weekly' }]);
  const c = db.clients.get(inv.clientId);
  assert.equal(c.name, 'MARTIN Luc');
  assert.equal(c.civility, 'M.');
  assert.equal(cloud.quotes.q5.macId, inv.id);
  assert.equal(await importRemoteQuotes(ORG), 0, 'pas repris deux fois');
});

test('client existant du Mac réutilisé ; client disparu recréé', async () => {
  cloud.quotes.q6 = quote('q6', { client: { macId: 'c1', name: 'M. DURAND Paul' } });
  cloud.quotes.q7 = quote('q7', { createdAt: '2026-12-12T12:00:00Z', client: { macId: 'disparu', name: 'Mme ROUX Anne' } });
  assert.equal(await importRemoteQuotes(ORG), 2);
  assert.equal(db.invoices.get(cloud.quotes.q6.macId).clientId, 'c1');
  assert.equal(db.clients.get(db.invoices.get(cloud.quotes.q7.macId).clientId).name, 'ROUX Anne');
});

test('coupure réseau après la reprise : la marque est remise sans doublon', async () => {
  cloud.quotes.q8 = quote('q8');
  db.invoices.set('existant', { id: 'existant', organizationId: ORG, kind: 'quote', importKey: 'iphone:q8', clientId: 'c1' });
  assert.equal(await importRemoteQuotes(ORG), 0);
  assert.equal(cloud.quotes.q8.macId, 'existant');
  assert.equal(db.invoices.size, 1);
});

test('date illisible : pas de date invalide enregistrée', async () => {
  cloud.quotes.q9 = quote('q9', { date: 'n’importe quoi', validUntil: 'pas une date' });
  await importRemoteQuotes(ORG);
  const inv = [...db.invoices.values()][0];
  assert.ok(Number.isFinite(inv.date));
  assert.equal(inv.dueDate, null);
});

test('un devis en échec ne bloque pas les suivants, l’erreur est remontée', async () => {
  cloud.quotes.q1 = quote('q1', { createdAt: '2026-12-12T09:00:00Z' });
  cloud.quotes.q2 = quote('q2', { createdAt: '2026-12-12T09:30:00Z' });
  const real = db.invoices.set.bind(db.invoices);
  let first = true;
  db.invoices.set = (k, v) => { if (first && v.importKey === 'iphone:q1') { first = false; throw new Error('disque plein'); } return real(k, v); };
  await assert.rejects(importRemoteQuotes(ORG), /DEV-2026-1 : disque plein/);
  db.invoices.set = real;
  assert.ok(cloud.quotes.q2.macId, 'le second devis est repris malgré l’échec du premier');
  assert.equal(await importRemoteQuotes(ORG), 1, 'le premier est repris à la passe suivante');
});

test('devis accepté sur l’iPhone : état « Accepté » reporté une seule fois', async () => {
  cloud.quotes.q3 = quote('q3');
  await importRemoteQuotes(ORG);
  cloud.quotes.q3.acceptedAt = '2026-12-13T09:00:00Z';
  await importRemoteQuotes(ORG);
  assert.equal(db.invoices.get(cloud.quotes.q3.macId).state, 'accepted');
  assert.equal(cloud.quotes.q3.macAccepted, true);
});

test('devis d’une autre entreprise ignoré', async () => {
  cloud.quotes.x = quote('x1', { organizationId: 'autre' });
  assert.equal(await importRemoteQuotes(ORG), 0);
  assert.equal(db.invoices.size, 0);
});
