// Tournée Mac : résumé des produits vendus (mac/src/utils/product-sales.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, saleYears, lineCost, marginRate, NO_STORE } from '../../mac/src/utils/product-sales.ts';

const products = [
  { name: 'pH plus', variants: [{ name: 'DARIC', price: 21.2, cost: 13.78 }, { name: 'DESJOYAUX', price: 22, cost: 17.6 }] },
  { name: 'Sel piscine', variants: [{ name: 'DESJOYAUX', price: 13.5, cost: 10.8 }] },
  { name: 'Chlore choc', variants: [{ name: 'DARIC', price: 49.5 }] },
];
const L = (o) => ({ kind: 'produit', unit: 'Seau 5 kg', qty: 1, ...o });
const lines = [
  L({ label: 'pH plus', variant: 'DARIC', qty: 2, unitPrice: 21.2, date: '2026-12-03', unitCost: 13.78 }),
  L({ label: 'pH plus', variant: 'DESJOYAUX', qty: 1, unitPrice: 22, date: '2026-12-10' }), // coût retrouvé par la marque
  L({ label: 'Sel piscine', qty: 3, unitPrice: 13.5, unit: 'Sac 25 kg', date: '2026-06-01' }), // marque unique : coût retrouvé
  L({ label: 'Chlore choc', variant: 'DARIC', qty: 1, unitPrice: 49.5, date: '2026-07-14' }), // pas de prix pro
  L({ label: 'pH plus', variant: 'DARIC', qty: 1, unitPrice: 21.2, month: '2025-08' }), // autre année
  { kind: 'passage', label: 'Entretien', qty: 1, unitPrice: 70, date: '2026-12-03' }, // ignoré
];

test('coût : celui de la ligne, sinon celui de la marque, sinon inconnu', () => {
  assert.equal(lineCost(lines[0], products), 13.78);
  assert.equal(lineCost(lines[1], products), 17.6);
  assert.equal(lineCost(lines[2], products), 10.8);
  assert.equal(lineCost(lines[3], products), null);
  assert.equal(lineCost({ label: 'pH plus' }, products), null, 'plusieurs marques et aucune indiquée : inconnu');
});

test('années disponibles, de la plus récente à la plus ancienne', () => {
  assert.deepEqual(saleYears(lines), [2026, 2025]);
});

test('résumé de l’année : total, mois, magasins, ventes sans prix pro', () => {
  const s = summarize(lines, products, 2026);
  assert.equal(s.total.qty, 7);
  assert.equal(s.total.sold, 154.4);
  assert.equal(s.total.cost, 77.56);
  assert.equal(s.total.unknown, 49.5);
  assert.equal(s.total.margin, 27.34);
  assert.equal(s.months[11].sold, 64.4);
  assert.equal(s.months[5].qty, 3);
  assert.equal(s.months[0].qty, 0);
  assert.deepEqual(s.stores.map(x => x.store), ['DARIC', 'DESJOYAUX'], 'sel sans magasin indiqué : sa marque unique');
  assert.equal(s.stores[1].sold, 62.5);
  const daric = s.stores[0];
  assert.equal(daric.sold, 91.9);
  assert.deepEqual(daric.products.map(p => [p.name, p.qty]), [['Chlore choc', 1], ['pH plus', 2]]);
  assert.equal(Math.round(marginRate(s.total) * 100), 26);
});

test('produit inconnu sans magasin : « Sans magasin »', () => {
  const s = summarize([L({ label: 'Produit libre', qty: 1, unitPrice: 10, date: '2026-03-01' })], products, 2026);
  assert.deepEqual(s.stores.map(x => x.store), [NO_STORE]);
});

test('sommes au centime près (pas d’erreur d’arrondi)', () => {
  const many = Array.from({ length: 10 }, () => L({ label: 'x', qty: 1, unitPrice: 0.1, unitCost: 0.07, date: '2026-01-01' }));
  const s = summarize(many, [], 2026);
  assert.equal(s.total.sold, 1);
  assert.equal(s.total.cost, 0.7);
  assert.equal(s.total.margin, 0.3);
});

test('année sans vente : tout à zéro', () => {
  const s = summarize(lines, products, 2024);
  assert.equal(s.total.qty, 0);
  assert.deepEqual(s.stores, []);
  assert.equal(marginRate(s.total), null);
});

test('magasin et mois croisés : dépense d’un magasin sur un mois', () => {
  const s = summarize(lines, products, 2026), by = n => s.stores.find(x => x.store === n).months;
  assert.equal(by('DARIC')[11].cost, 27.56);
  assert.equal(by('DESJOYAUX')[11].cost, 17.6);
  assert.equal(by('DESJOYAUX')[5].cost, 32.4);
  assert.deepEqual([by('DARIC')[6].cost, by('DARIC')[6].unknown], [0, 49.5], 'prix d’achat inconnu signalé');
  for (let m = 0; m < 12; m++) assert.equal(Math.round(s.stores.reduce((n, x) => n + x.months[m].cost, 0) * 100), Math.round(s.months[m].cost * 100));
  const dec = summarize(lines, products, 2026, 11);
  assert.deepEqual([dec.total.cost, dec.stores.map(x => [x.store, x.cost])], [45.16, [['DARIC', 27.56], ['DESJOYAUX', 17.6]]]);
  assert.equal(summarize(lines, products, 2026, 0).total.qty, 0);
});
