// Modes de facturation : mensuel, trimestriel, comptant, forfait.
// Les mêmes cas passent sur l'iPhone (L.billing) et sur le Mac (dueByClient) : les deux doivent rester identiques.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadLogic } from '../support/load-app.mjs';
import { dueByClient, quarterOf } from '../../mac/src/utils/billing.ts';

const L = loadLogic();
const pools = { men: {}, hoet: { billing: 'trimestrielle' }, taxil: { billing: 'comptant' }, ff: { billing: 'forfait' } };
const P = (poolId, month, day, o = {}) => ({ id: `${poolId}-${month}-${day}-${o.kind || 'passage'}`, poolId, month, date: `${month}-${day}`, kind: 'passage', label: 'Entretien', qty: 1, unitPrice: 70, ...o });
const lines = [
  P('men', '2026-05', '04'), P('men', '2026-06', '02'), P('men', '2026-05', '09', { kind: 'ponctuel', label: 'Contrôle offert', unitPrice: 0 }),
  P('taxil', '2026-05', '12', { unitPrice: 0 }),
  P('hoet', '2026-04', '07'), P('hoet', '2026-05', '05'), P('hoet', '2026-06', '09'), P('hoet', '2026-07', '01'),
  P('taxil', '2026-03', '10', { cashAt: '2026-03-20' }), P('taxil', '2026-04', '14'), P('taxil', '2026-06', '11'),
  P('ff', '2026-04', '01', { kind: 'ponctuel', label: 'Remise en route', unitPrice: 180 }),
  P('ff', '2026-04', '01', { kind: 'produit', label: 'Chlore choc', unitPrice: 49.5 }),
  P('ff', '2026-04', '15'), P('ff', '2026-04', '20', { kind: 'produit', label: 'pH moins', unitPrice: 21 }),
  P('ff', '2026-04', '22', { kind: 'ponctuel', label: 'Dépannage pompe', unitPrice: 90 }),
];
const modeOf = k => (pools[k] && pools[k].billing) || 'mensuelle';
const key = l => l.poolId;
const ids = ls => ls.map(l => l.id).sort();
const iphone = m => { const r = L.billing(m, lines, modeOf, key), o = {}; r.due.forEach(g => { if (g.lines.length) o[g.key] = { lines: ids(g.lines), invKey: g.invKey }; }); return o; };
const mac = m => Object.fromEntries(Object.entries(dueByClient(pools, lines, m, key)).map(([k, d]) => [k, { lines: ids(d.lines), invKey: d.invKey }]));

describe('modes de facturation', () => {
  test('trimestres civils', () => {
    assert.deepEqual(quarterOf('2026-05'), { start: '2026-04', end: '2026-06' });
    assert.deepEqual(L.quarterOf('2026-12'), { start: '2026-10', end: '2026-12' });
  });

  test('ligne à 0 € : n’apparaît nulle part (ni à facturer, ni à encaisser)', () => {
    assert.equal(L.billable({ qty: 1, unitPrice: 0 }), false);
    assert.equal(L.billable({ qty: 1, unitPrice: -10 }), true, 'une remise négative reste');
    assert.ok(!L.billing('2026-05', lines, modeOf, key).cash[0].lines.some(l => l.unitPrice === 0));
  });

  test('mensuel : le mois seulement', () => {
    assert.deepEqual(iphone('2026-05').men, { lines: ['men-2026-05-04-passage'], invKey: 'men_2026-05' });
  });

  test('trimestriel : « en cours » en avril–mai, les 3 mois ensemble en juin', () => {
    const may = L.billing('2026-05', lines, modeOf, key);
    assert.equal(may.due.find(g => g.key === 'hoet'), undefined);
    assert.equal(may.pending.find(g => g.key === 'hoet').lines.length, 2);
    assert.deepEqual(iphone('2026-06').hoet.lines, ['hoet-2026-04-07-passage', 'hoet-2026-05-05-passage', 'hoet-2026-06-09-passage']);
    assert.equal(iphone('2026-06').hoet.invKey, 'hoet_2026-06');
    assert.equal(iphone('2026-07').hoet, undefined, 'juillet ouvre le trimestre suivant');
  });

  test('comptant : jamais à facturer, cumul de tout ce qui n’est pas encaissé, quel que soit le mois', () => {
    for (const m of ['2026-04', '2026-06', '2026-09']) {
      assert.equal(iphone(m).taxil, undefined);
      const cash = L.billing(m, lines, modeOf, key).cash.find(g => g.key === 'taxil');
      assert.deepEqual(ids(cash.lines), ['taxil-2026-04-14-passage', 'taxil-2026-06-11-passage']);
    }
  });

  test('forfait : ni entretien ni remise en route (ni ses produits) ; les autres produits et dépannages au mois', () => {
    assert.deepEqual(iphone('2026-04').ff.lines, ['ff-2026-04-20-produit', 'ff-2026-04-22-ponctuel']);
    const g = L.billing('2026-04', lines, modeOf, key).due.find(x => x.key === 'ff');
    assert.deepEqual(ids(g.included), ['ff-2026-04-01-ponctuel', 'ff-2026-04-01-produit', 'ff-2026-04-15-passage']);
  });

  test('iPhone et Mac donnent exactement les mêmes factures, mois par mois', () => {
    for (let mo = 1; mo <= 12; mo++) { const m = `2026-${String(mo).padStart(2, '0')}`; assert.deepEqual(mac(m), iphone(m), m); }
  });
});

describe('mois d’une facture du Mac', () => {
  const at = (iso, o = {}) => ({ date: new Date(iso + 'T12:00:00').getTime(), lineItems: [], ...o });
  const text = t => ({ lineItems: [{ description: t }] });
  test('import, dates de passage, mois cité, puis date', () => {
    assert.equal(L.invoiceMonth(at('2026-12-02', { importKey: 'tournee:abc:2026-11' })), '2026-11');
    assert.equal(L.invoiceMonth(at('2026-11-03', { lineItems: [{ serviceDates: '["2026-10-02","2026-10-14"]' }] })), '2026-10');
    assert.equal(L.invoiceMonth(at('2026-11-03', text('ENTRETIEN COMPLET\n1er Octobre\n14 Octobre'))), '2026-10');
    assert.equal(L.invoiceMonth(at('2027-01-04', text('28 Décembre'))), '2026-12');
    assert.equal(L.invoiceMonth(at('2026-10-06', text('30 août, 2 septembre'))), '2026-09');
    assert.equal(L.invoiceMonth(at('2026-11-03', text('Joint de pompe'))), '2026-11');
    assert.equal(L.invoiceMonth(at('2026-11-03', { lineItems: null, subject: null })), '2026-11');
  });
});
