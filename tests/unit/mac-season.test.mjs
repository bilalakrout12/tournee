// Bilan de saison (mac/src/utils/season.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSeason, defaultPeriod, periodLabel, spread } from '../../mac/src/utils/season.ts';

const products = { m: { kind: 'ph_minus' }, k: { kind: 'choc' } };
const th = { ph: { min: 7, max: 7.6 } };
const v = (id, date, o = {}) => ({ id, date, type: 'entretien', label: 'Entretien', ph: 7.2, cl: 2, tac: null, cya: '', doses: [], products: [], ...o });
const visits = [
  v('c', '2027-06-02', { photoId: 'x', remarks: 'secret', price: 70 }),
  v('a', '2027-04-03', { ph: 8, doses: [{ productId: 'm', added: 2, needed: 2, unit: 'kg' }], products: [{ productId: 'm', name: 'pH moins', used: 2, usedUnit: 'kg' }] }),
  v('b', '2027-05-03', { cl: 0, products: [{ productId: 'k', name: 'Chlore choc', used: 600, usedUnit: 'kg' }, { productId: 'm', name: 'pH moins', used: 500, usedUnit: 'g' }], doses: [{ productId: 'k', added: 600, needed: 0.6, unit: 'kg' }] }),
  v('d', '2027-06-20', { type: 'ponctuel', label: 'Nettoyage', cl: 9, products: [{ name: 'Joint', used: null, packs: 2, pack: 'pièce' }] }),
  v('old', '2026-12-01'),
];
const s = buildSeason(visits, products, th, '2027-04', '2027-06');

test('période, passages et interventions', () => {
  assert.deepEqual(s.visits.map(x => x.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual([s.passages, s.works], [3, 1]);
});
test('mesures : idéales, corrigées, à surveiller ; valeurs vides ignorées', () => {
  assert.deepEqual([s.reads, s.ideal, s.corrected], [8, 5, 2]);
  assert.equal(s.visits[3].reads.cl.status, 'watch');
  assert.equal(s.visits[0].reads.tac, undefined);
});
test('produits cumulés en kg ; quantité absurde signalée et retirée', () => {
  assert.deepEqual(s.products, [{ name: 'Joint', text: '2 × pièce' }, { name: 'pH moins', text: '2,5 kg' }]);
  assert.deepEqual(s.doubts, [{ date: '2027-05-03', name: 'Chlore choc', used: '600 kg', needed: '0,6 kg' }]);
});
test('ni remarque interne ni prix dans les données du bilan', () => {
  assert.ok(!/secret|price|70/.test(JSON.stringify(s)));
});
test('période par défaut, libellés, photos réparties', () => {
  assert.deepEqual(defaultPeriod(visits), { from: '2027-04', to: '2027-06' });
  assert.equal(defaultPeriod([]), null);
  assert.equal(periodLabel('2026-11', '2027-03'), 'novembre 2026 à mars 2027');
  assert.deepEqual(spread([1, 2, 3, 4, 5, 6, 7, 8, 9], 3), [1, 5, 9]);
});
