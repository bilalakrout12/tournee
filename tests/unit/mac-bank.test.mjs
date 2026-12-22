// Encaissements : payeurs attribués à une fiche, puis virements rapprochés des factures (mac/src/utils/bank.ts)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { payerOf as serverPayerOf } from '../../cloud/shared.js';
const { matchCredits, payerOf, suggestClient, suggestWords, unknownPayers } = await import('../../mac/src/utils/bank.ts');

const day = s => new Date(s + 'T12:00:00').getTime();
const inv = (id, clientId, total, date = '2027-05-31', o = {}) => ({ id, kind: 'invoice', number: 'F-2027-' + id, clientId, clientName: '', total, date: day(date), dueDate: null, state: 'sent', ...o });
const cr = (id, amount, from, date = '2027-06-05', text = '') => ({ id, amount, from, date, text });
const RULES = [{ id: 'r1', words: 'craus denis', clientId: 'c1' }, { id: 'r2', words: 'james', clientId: 'c2' }, { id: 'r3', words: 'akrout', clientId: null, ignore: true }];
const run = (credits, invoices, used = [], rules = RULES) => matchCredits(credits, invoices, new Set(used), rules).map(p => [p.credit.id, p.clientId, p.level, p.invoices.map(i => i.id).join('+')]).sort();

describe('payeurs', () => {
  const cases = [
    [cr('a', 1, 'M. DENIS CRAUS'), 'r1'], [cr('b', 1, '', '2027-06-05', 'VIR INST Crâus Dénis mai'), 'r1'], [cr('c', 1, 'CRAUS JULIE'), null],
    [cr('d', 1, 'JAMESON'), null], [cr('e', 1, 'AKROUT H'), 'r3'], [cr('f', 1, ''), null],
  ];
  test('tous les mots, dans n’importe quel ordre, sans accents ; mots entiers seulement', () => {
    for (const [c, id] of cases) assert.equal(payerOf(c, RULES)?.id ?? null, id, c.from || c.text);
  });
  test('la règle la plus précise l’emporte ; deux clients possibles : personne ; règle vide sans effet', () => {
    const two = [{ id: 'x', words: 'mottelet', clientId: 'a' }, { id: 'y', words: 'mottelet emmanuel', clientId: 'b' }];
    assert.equal(payerOf(cr('a', 1, 'EMMANUEL MOTTELET'), two).id, 'y');
    assert.equal(payerOf(cr('a', 1, 'MOTTELET'), [two[0], { id: 'z', words: 'mottelet', clientId: 'b' }]), null);
    assert.equal(payerOf(cr('a', 1, 'X'), [{ id: 'v', words: ' ', clientId: 'a' }]), null);
  });
  test('même résultat sur le Mac et sur le serveur (notifications)', () => {
    for (const [c] of cases) assert.equal(serverPayerOf(c, RULES)?.id ?? null, payerOf(c, RULES)?.id ?? null);
  });
  test('propositions : mots utiles, client probable s’il est seul', () => {
    assert.equal(suggestWords(cr('a', 1, 'M OU MME PINET')), 'pinet');
    assert.equal(suggestWords(cr('a', 1, '', '2027-06-05', 'VIR SEPA RECU JACQ DOMINIQUE FACTURE 2027-12 MAI')), 'jacq dominique');
    const clients = [{ id: 'a', name: 'MOTTELET' }, { id: 'b', name: 'MOTTELET Emmanuel' }, { id: 'c', name: 'PINET Jean' }];
    assert.equal(suggestClient(cr('a', 1, 'PINET J'), clients, []), 'c');
    assert.equal(suggestClient(cr('a', 1, 'MOTTELET'), clients, []), null);
    assert.equal(suggestClient(cr('a', 1, 'SCI BLEUE', '2027-06-05', 'F-2027-41'), clients, [inv('41', 'b', 1)]), 'b');
  });
  test('à attribuer : regroupés par payeur, disparaissent une fois attribués ou écartés', () => {
    const list = [cr('a', 1, 'SCI BLEUE', '2027-05-05'), cr('b', 2, 'SCI BLEUE'), cr('c', 3, 'AKROUT H'), cr('d', 4, 'DENIS CRAUS')];
    assert.deepEqual(unknownPayers(list, RULES).map(u => [u.words, u.credits.map(c => c.id)]), [['sci bleue', ['b', 'a']]]);
  });
});

describe('rapprochement', () => {
  test('client attribué et montant exact ; payeur non attribué jamais rapproché', () => {
    assert.deepEqual(run([cr('a', 28000, 'DENIS CRAUS'), cr('b', 28000, 'INCONNU')], [inv('01', 'c1', 28000), inv('02', 'c2', 28000)]), [['a', 'c1', 'exact', '01']]);
  });
  test('un virement pour deux factures ; numéro cité', () => {
    assert.deepEqual(run([cr('a', 49000, 'JAMES')], [inv('01', 'c2', 28000, '2027-04-30'), inv('02', 'c2', 21000)]), [['a', 'c2', 'exact', '01+02']]);
    assert.deepEqual(run([cr('a', 28000, 'JAMES', '2027-06-05', 'F-2027-02')], [inv('01', 'c2', 28000, '2027-04-30'), inv('02', 'c2', 28000)]), [['a', 'c2', 'exact', '02']]);
  });
  test('mensualités identiques : le premier virement solde la plus ancienne', () => {
    assert.deepEqual(run([cr('b', 28000, 'JAMES', '2027-06-20'), cr('a', 28000, 'JAMES', '2027-06-04')], [inv('05', 'c2', 28000), inv('04', 'c2', 28000, '2027-04-30')]), [['a', 'c2', 'exact', '04'], ['b', 'c2', 'exact', '05']]);
  });
  test('facture déjà payée sans date : reconnue avant la facture suivante encore en attente (cas réel, décembre 2026)', () => {
    const oct = inv('628', 'c2', 28000, '2026-11-03', { state: 'paid' }), sept = inv('617', 'c2', 28000, '2026-10-06', { state: 'paid' }), nov = inv('638', 'c2', 11400, '2026-11-30');
    assert.deepEqual(run([cr('b', 28000, 'JAMES', '2026-12-01'), cr('a', 28000, 'JAMES', '2026-11-02')], [nov, oct, sept]), [['a', 'c2', 'exact', '617'], ['b', 'c2', 'exact', '628']]);
    // Jamais avant l'émission ; le jour même, oui
    assert.deepEqual(run([cr('a', 28000, 'JAMES', '2026-11-02')], [oct]), []);
    assert.deepEqual(run([cr('a', 28000, 'JAMES', '2026-11-03')], [oct]), [['a', 'c2', 'exact', '628']]);
    // Même montant tous les mois : le virement suivant solde la facture en attente
    assert.deepEqual(run([cr('b', 28000, 'JAMES', '2026-12-20'), cr('a', 28000, 'JAMES', '2026-12-01')], [{ ...nov, total: 28000 }, oct]), [['a', 'c2', 'exact', '628'], ['b', 'c2', 'exact', '638']]);
    // Date déjà connue, ou facture payée trop ancienne : elle ne compte plus
    assert.deepEqual(run([cr('a', 28000, 'JAMES', '2026-12-01')], [nov, { ...oct, paidAt: 1 }]), [['a', 'c2', 'differs', '638']]);
    assert.deepEqual(run([cr('a', 28000, 'JAMES', '2026-12-20')], [sept]), []);
  });
  test('montant différent signalé ; déjà traité, antérieur, brouillon, payée ou devis ignorés', () => {
    assert.deepEqual(run([cr('a', 20000, 'JAMES')], [inv('01', 'c2', 28000)]), [['a', 'c2', 'differs', '01']]);
    assert.deepEqual(run([cr('a', 28000, 'JAMES')], [inv('01', 'c2', 28000)], ['a']), []);
    assert.deepEqual(run([cr('a', 28000, 'JAMES', '2027-05-02')], [inv('01', 'c2', 28000)]), []);
    assert.deepEqual(run([cr('a', 28000, 'JAMES')], [...['draft', 'paid', 'void'].map((state, i) => inv('0' + i, 'c2', 28000, '2027-05-31', { state, paidAt: 1 })), inv('9', 'c2', 28000, '2027-05-31', { kind: 'quote' })]), []);
  });
});
