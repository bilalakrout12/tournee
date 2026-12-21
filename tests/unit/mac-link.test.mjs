// Une seule liste de clients : rattachement des fiches de l'iPhone aux clients du Mac.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, resetDb } from '../support/mac-mocks/tauri.mjs';
import { cloud, resetCloud, writes } from '../support/mac-mocks/cloud.mjs';
const { syncLinks, linkPool, getLinkReport, findClientFor } = await import('../../mac/src/utils/link.ts');
const { matchClient, parseTourneeFile } = await import('../../mac/src/utils/tournee.ts');

const ORG = 'o1';
const mac = (id, name, o = {}) => db.clients.set(id, { id, organizationId: ORG, name, civility: 'M.', code: 'XX', address: null, emails: '[]', phone: null, website: 'w.fr', registration_number: null, vatin: null, ...o });
const pool = (id, name, o = {}) => { cloud.pools[id] = { id, active: true, name, phone: '', email: '', address: '', ...o }; };
beforeEach(() => { resetCloud(); resetDb(); });

describe('rapprochement', () => {
  test('téléphone écrit autrement, civilité dans le nom, caractères invisibles', async () => {
    mac('c1', 'CAUVET', { phone: '06 71 63 31 98' });
    mac('c2', 'VITTORIO', { phone: '\u202a+41 78 855 50 10\u202c' });
    pool('p1', 'M. CAUVET', { phone: '+33671633198' });
    pool('p2', 'M. VITTORIO', { phone: '0041788555010' });
    const r = await syncLinks(ORG);
    assert.equal(r.linked, 2);
    assert.equal(cloud.pools.p1.macId, 'c1');
    assert.equal(cloud.pools.p2.macId, 'c2');
    assert.equal(db.clients.size, 2);
  });
  test('deux clients de la même famille : chacun le sien, jamais au hasard', async () => {
    mac('a', 'MOTTELET', { civility: 'M. et Mme', phone: '06 87 44 56 64' });
    mac('b', 'MOTTELET Emmanuel', { phone: '06 08 60 87 20' });
    pool('p1', 'M. et Mme MOTTELET', { phone: '06 87 44 56 64' });
    pool('p2', 'M. MOTTELET Emmanuel', { phone: '06 08 60 87 20' });
    pool('p3', 'Mme MOTTELET Julie', { phone: '06 11 11 11 11' });
    const r = await syncLinks(ORG);
    assert.equal(cloud.pools.p1.macId, 'a');
    assert.equal(cloud.pools.p2.macId, 'b');
    assert.equal(cloud.pools.p3.macId, undefined);
    assert.deepEqual(r.todo.map(x => [x.poolId, x.candidates.sort()]), [['p3', ['a', 'b']]]);
    await linkPool(ORG, 'p3', null);
    assert.equal(db.clients.get(cloud.pools.p3.macId).name, 'MOTTELET Julie');
    assert.equal(getLinkReport().todo.length, 0);
  });
  test('même nom mais contacts différents : à confirmer', () => {
    mac('c1', 'MARTIN Paul', { phone: '06 00 00 00 01' });
    assert.equal(findClientFor({ name: 'M. MARTIN Paul', phone: '06 00 00 00 02' }, [...db.clients.values()]).kind, 'doubt');
    assert.equal(findClientFor({ name: 'M. MARTIN Paul' }, [...db.clients.values()]).kind, 'match');
  });
});

describe('création et suppression', () => {
  test('fiche inconnue : client créé une seule fois, coordonnées reprises', async () => {
    pool('p1', 'Mme HOET', { phone: '06 12 69 97 00', email: 'l@ex.fr', address: '41 Bd des Hortensias, 83120 Sainte-Maxime' });
    assert.equal((await syncLinks(ORG)).created, 1);
    const c = [...db.clients.values()][0];
    assert.deepEqual([c.civility, c.name, c.phone, c.emails, c.address], ['Mme', 'HOET', '06 12 69 97 00', '["l@ex.fr"]', '41 Bd des Hortensias\n83120 Sainte-Maxime']);
    writes.length = 0;
    const r = await syncLinks(ORG);
    assert.equal(r.created + r.updated + r.linked + writes.length, 0, 'deuxième passe : rien à faire');
  });
  test('client supprimé du Mac : pas recréé, à rattacher ; fiche archivée ou d’exemple : ignorée', async () => {
    pool('p1', 'M. ANCIEN', { macId: 'disparu' });
    pool('p2', 'M. ARCHIVE', { active: false });
    pool('p3', 'M. EXEMPLE', { demo: true });
    const r = await syncLinks(ORG);
    assert.equal(db.clients.size, 0);
    assert.deepEqual(r.todo.map(x => x.poolId), ['p1']);
  });
  test('deuxième entreprise sur le Mac (photo) : aucun client piscine n’y est créé', async () => {
    db.otherOrgs = [{ id: 'photo' }];
    pool('p1', 'M. NOUVEAU');
    assert.equal((await syncLinks('photo')).created, 0);
    mac('c1', 'DUPONT'); pool('p2', 'M. DUPONT');
    assert.equal((await syncLinks(ORG)).created, 1);
    const n = writes.length;
    await syncLinks('photo');
    assert.equal(writes.length, n, 'fiches rattachées ailleurs : pas touchées');
  });
});

describe('coordonnées suivies dans les deux sens', () => {
  beforeEach(async () => {
    mac('c1', 'DURAND Paul', { phone: '06 00 00 00 01', emails: '["p@ex.fr","compta@ex.fr"]', address: '1 rue A\n83310 Grimaud' });
    pool('p1', 'M. DURAND Paul', { phone: '06 00 00 00 01', address: 'Villa B, 83580 Gassin' });
    await syncLinks(ORG);
  });
  test('premier rattachement : les vides sont complétés, les adresses différentes restent', () => {
    assert.equal(cloud.pools.p1.email, 'p@ex.fr');
    assert.equal(cloud.pools.p1.address, 'Villa B, 83580 Gassin');
    assert.equal(db.clients.get('c1').address, '1 rue A\n83310 Grimaud');
  });
  test('changement sur l’iPhone → Mac, sans perdre les autres champs', async () => {
    Object.assign(cloud.pools.p1, { phone: '06 99 99 99 99', email: 'neuf@ex.fr', address: 'Villa C' });
    await syncLinks(ORG);
    const c = db.clients.get('c1');
    assert.deepEqual([c.phone, c.emails, c.website, c.address], ['06 99 99 99 99', '["neuf@ex.fr","compta@ex.fr"]', 'w.fr', '1 rue A\n83310 Grimaud']);
  });
  test('changement sur le Mac → iPhone ; si les deux changent, le Mac l’emporte', async () => {
    Object.assign(db.clients.get('c1'), { name: 'DURAND-PETIT Paul', phone: '06 22 22 22 22' });
    cloud.pools.p1.phone = '06 33 33 33 33';
    await syncLinks(ORG);
    assert.deepEqual([cloud.pools.p1.name, cloud.pools.p1.phone], ['M. DURAND-PETIT Paul', '06 22 22 22 22']);
  });
  test('champ effacé volontairement : pas rempli à nouveau, pas effacé en face', async () => {
    cloud.pools.p1.email = '';
    await syncLinks(ORG); await syncLinks(ORG);
    assert.equal(cloud.pools.p1.email, '');
    assert.match(db.clients.get('c1').emails, /p@ex\.fr/);
  });
});

test('facturation : le client rattaché est repris même si son nom a changé, sans changer la clé d’import', () => {
  const file = macId => parseTourneeFile(JSON.stringify({ format: 'tournee-ardoise', version: 1, month: '2026-12', amounts: 'cents', invoices: [{ client: { name: 'M. ALPHA', macId }, month: '2026-12', date: '2026-12-31', lines: [{ kind: 'produit', description: 'x', quantity: 1, unitPrice: 100 }] }] })).invoices[0];
  assert.equal(matchClient(file('c9').client, [{ id: 'c1', name: 'ALPHA' }, { id: 'c9', name: 'BETA' }]).id, 'c9');
  assert.equal(file('c9').key, file(null).key);
});
