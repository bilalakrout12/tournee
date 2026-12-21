// Chiffre d'affaires : facturé à la date de facture, encaissé à la date du paiement
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byMonth, sumBuckets, yearsOf } from '../../mac/src/utils/revenue.ts';
const ms = s => new Date(s + 'T12:00:00').getTime();
const doc = (date, total, state, paidAt) => ({ id: date, date: ms(date), total, state, paidAt: paidAt ? ms(paidAt) : null, clientId: 'c', clientName: '' });
const docs = [doc('2026-11-30', 280.1, 'paid', '2026-12-05'), doc('2026-12-31', 100.2, 'paid', '2027-01-04'), doc('2026-12-10', 50, 'sent'), doc('2026-10-31', 70, 'paid')];
test('facture de novembre payée en décembre : encaissée en décembre', () => {
  const m = byMonth(docs, 2026);
  assert.deepEqual([m[10].billed, m[10].paid, m[10].due], [280.1, 0, 0]);
  assert.deepEqual([m[11].billed, m[11].paid, m[11].due], [150.2, 280.1, 50]);
});
test('payée l’année suivante : encaissée l’année suivante', () => {
  assert.equal(byMonth(docs, 2027)[0].paid, 100.2);
  assert.deepEqual([...yearsOf(docs)].sort(), [2026, 2027]);
});
test('date inconnue : mois de la facture ; totaux', () => {
  assert.equal(byMonth(docs, 2026)[9].paid, 70);
  assert.deepEqual(sumBuckets(byMonth(docs, 2026)), { count: 4, billed: 500.3, paid: 350.1, due: 50 });
});
