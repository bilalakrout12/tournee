// Encaissements : rapprochement virements ↔ factures, et relances (mac/src/utils/bank.ts)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
const { matchCredits, lateInvoices, REMINDER_TEXTS } = await import('../../mac/src/utils/bank.ts');

const day = s => new Date(s + 'T12:00:00').getTime();
const inv = (id, clientId, clientName, total, date = '2027-05-31', o = {}) => ({ id, kind: 'invoice', number: 'F-2027-' + id, clientId, clientName, total, date: day(date), dueDate: day(date) + 7 * 864e5, state: 'sent', ...o });
const cr = (id, amount, from, date = '2027-06-05', text = '') => ({ id, amount, from, date, text });
const run = (credits, invoices, used = []) => matchCredits(credits, invoices, new Set(used)).map(p => [p.credit.id, p.level, p.invoices.map(i => i.id).join('+')]).sort();

describe('rapprochement', () => {
  test('montant et nom ; libellé sans émetteur ; accents et prénom ignorés', () => {
    assert.deepEqual(run([cr('a', 28000, 'MME LEFEVRE ANNE'), cr('b', 21000, '', '2027-06-06', 'VIR SEPA JACQ DOMINIQUE ENTRETIEN')],
      [inv('01', 'c1', 'LEFÈVRE Anne', 28000), inv('02', 'c2', 'JACQ Dominique', 21000)]), [['a', 'sure', '01'], ['b', 'sure', '02']]);
  });
  test('même montant chez deux clients : c’est le nom qui tranche ; sans nom, rien n’est proposé', () => {
    const list = [inv('01', 'c1', 'CRAUS', 28000), inv('02', 'c2', 'JAMES', 28000)];
    assert.deepEqual(run([cr('a', 28000, 'JAMES P')], list), [['a', 'sure', '02']]);
    assert.deepEqual(run([cr('a', 28000, 'SCI SOLEIL')], list), []);
    assert.deepEqual(run([cr('a', 28000, 'SCI SOLEIL')], [list[0]]), [['a', 'maybe', '01']]);
  });
  test('un seul virement pour deux factures du même client', () => {
    assert.deepEqual(run([cr('a', 49000, 'GLAIZAL')], [inv('01', 'c1', 'GLAIZAL Jean', 28000, '2027-04-30'), inv('02', 'c1', 'GLAIZAL Jean', 21000)]), [['a', 'sure', '01+02']]);
  });
  test('homonymes : jamais additionnés ni choisis au hasard', () => {
    const two = [inv('01', 'c1', 'MOTTELET', 20000), inv('02', 'c2', 'MOTTELET Emmanuel', 20000)];
    assert.deepEqual(run([cr('a', 20000, 'MOTTELET')], two).map(x => x[1]), ['differs']);
    assert.deepEqual(run([cr('a', 40000, 'MOTTELET')], two).map(x => x[1]), ['differs']);
    assert.deepEqual(run([cr('a', 20000, 'MOTTELET', '2027-06-05', 'facture F-2027-02')], two), [['a', 'sure', '02']]);
  });
  test('mensualités identiques : le premier virement solde la plus ancienne', () => {
    const list = [inv('05', 'c1', 'YTHIER', 28000), inv('04', 'c1', 'YTHIER', 28000, '2027-04-30')];
    assert.deepEqual(run([cr('b', 28000, 'YTHIER', '2027-06-20'), cr('a', 28000, 'YTHIER', '2027-06-04')], list), [['a', 'sure', '04'], ['b', 'sure', '05']]);
  });
  test('ignorés : virement déjà traité, antérieur à la facture, facture brouillon, payée, devis', () => {
    assert.deepEqual(run([cr('a', 28000, 'CRAUS')], [inv('01', 'c1', 'CRAUS', 28000)], ['a']), []);
    assert.deepEqual(run([cr('a', 28000, 'CRAUS', '2027-05-02')], [inv('01', 'c1', 'CRAUS', 28000)]), []);
    assert.deepEqual(run([cr('a', 28000, 'CRAUS')], ['draft', 'paid', 'void'].map((state, i) => inv('0' + i, 'c1', 'CRAUS', 28000, '2027-05-31', { state })).concat(inv('9', 'c1', 'CRAUS', 28000, '2027-05-31', { kind: 'quote' }))), []);
  });
  test('client reconnu mais montant différent : signalé, facture toujours disponible', () => {
    assert.deepEqual(run([cr('a', 20000, 'CRAUS', '2027-06-04'), cr('b', 28000, 'CRAUS', '2027-06-05')], [inv('01', 'c1', 'CRAUS', 28000)]), [['b', 'sure', '01']]);
    assert.deepEqual(run([cr('a', 20000, 'CRAUS')], [inv('01', 'c1', 'CRAUS', 28000)]), [['a', 'differs', '01']]);
  });
});

test('relances : une étape à la fois, jamais deux la même semaine', () => {
  const i = inv('01', 'c1', 'CRAUS', 28000), due = i.dueDate, at = d => due + d * 864e5;
  const one = (d, sent = []) => { const [x] = lateInvoices([i], { '01': sent }, at(d)); return x && [x.days, x.next, x.ready]; };
  assert.equal(one(0), undefined);
  assert.deepEqual(one(3), [3, 1, false]);
  assert.deepEqual(one(8), [8, 1, true]);
  const s1 = [{ at: new Date(at(12)).toISOString(), level: 1 }];
  assert.deepEqual(one(16, s1), [16, 2, false]);
  assert.deepEqual(one(20, s1), [20, 2, true]);
  assert.deepEqual(one(90, [...s1, ...s1, ...s1, ...s1])[1], 3);
  for (const t of Object.values(REMINDER_TEXTS)) assert.match(t.body, /\{numero\}[\s\S]*\{montant\}[\s\S]*déjà parti/);
});
