// Les règles dupliquées (noms des clients, périodes des devis) donnent le même résultat sur le Mac et le connecteur.
// La copie de l'iPhone est comparée dans tests/e2e (elle tourne dans le navigateur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as cloud from '../../cloud/shared.js';
import * as macNames from '../../mac/src/utils/names.ts';
import * as macQuote from '../../mac/src/utils/quote.ts';
import { NAMES, PERIODS } from '../support/corpus.mjs';

test('noms des clients : Mac = connecteur', () => {
  for (const [name, civ] of NAMES) assert.deepEqual(macNames.normClientName(name, civ), cloud.normClientName(name, civ), JSON.stringify([name, civ]));
});

test('noms des clients : résultats attendus', () => {
  const full = (n, c) => cloud.normClientName(n, c).full;
  assert.equal(full('jean-pierre MARTIN'), 'MARTIN Jean-Pierre');
  assert.equal(full('Martin Jean-Pierre', 'Monsieur'), 'M. JEAN-PIERRE Martin');
  assert.equal(full('M. et Mme LEROY Paul'), 'M. et Mme LEROY Paul');
  assert.equal(full('  M.   DURAND  ,  Paul '), 'M. DURAND Paul');
  assert.equal(full('DURAND', 'Mme'), 'Mme DURAND');
  assert.equal(cloud.normClientName('SCI Les Pins').org, true);
  assert.equal(cloud.normClientName('mme marie dupont').ambiguous, true);
});

test('périodes des devis : Mac = connecteur, sans année', () => {
  for (const p of PERIODS) {
    assert.equal(macQuote.formatPeriod(p), cloud.quotePeriod(p), JSON.stringify(p));
    assert.doesNotMatch(cloud.quotePeriod(p), /\d/, 'aucune année affichée');
  }
  assert.equal(cloud.quotePeriod(['2026-10', '2027-03']), 'D\'octobre à mars');
  assert.equal(cloud.quotePeriod(['2027-06', '2027-06']), 'Juin');
  for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) {
    assert.deepEqual(macQuote.makePeriod(a, b), cloud.makePeriod(a, b));
    assert.equal(macQuote.monthIndex(cloud.makePeriod(a, b)[1]), b);
    assert.equal(macQuote.periodMonths(cloud.makePeriod(a, b)).length, ((b - a + 12) % 12) + 1);
  }
});

test('nouveau devis d’entretien du Mac : éléments inclus pré-remplis, devis existants intacts', () => {
  assert.equal(macQuote.newQuoteDetails().included, macQuote.DEFAULT_INCLUDED);
  assert.equal(macQuote.emptyQuoteDetails().included, '');
  assert.equal(macQuote.DEFAULT_INCLUDED.split('\n').length, 4);
});
