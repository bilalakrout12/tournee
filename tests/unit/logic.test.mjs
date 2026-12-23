// Module de calcul `L` de l'appli iPhone : dates, planning, trajets, doses, matériel.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadLogic } from '../support/load-app.mjs';

const L = loadLogic();
const ST = {
  startTime: '08:00', startGps: { lat: 43.2700, lng: 6.5400 }, detour: 1.3, speedPeak: 25, speedOff: 40,
  stopOverhead: 5, peakMonths: [7, 8], seasonStart: 5, seasonEnd: 9, workDays: [1, 2, 3, 4, 5],
};

describe('dates', () => {
  test('ymd / parse / addDays traversent les mois, années et changements d’heure', () => {
    assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(L.addDays('2027-03-01', -1), '2027-02-28');
    assert.equal(L.addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(L.addDays('2026-03-28', 1), '2026-03-29'); // passage à l'heure d'été
    assert.equal(L.addDays('2026-10-24', 2), '2026-10-26'); // retour à l'heure d'hiver
    assert.equal(L.ymd(L.parse('2026-07-04')), '2026-07-04');
  });
  test('jour de semaine (lundi = 1) et lundi de la semaine', () => {
    assert.equal(L.dow('2026-12-14'), 1);
    assert.equal(L.dow('2026-12-13'), 7);
    assert.equal(L.mondayOf('2026-12-13'), '2026-12-07');
    assert.deepEqual(L.weekDays('2026-12-07'), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  });
  test('semaine ISO, y compris en bord d’année', () => {
    assert.equal(L.isoWeek('2026-12-12'), 50);
    assert.equal(L.isoWeek('2026-12-31'), 53);
    assert.equal(L.isoWeek('2027-01-01'), 53);
    assert.equal(L.isoWeek('2027-01-04'), 1);
    assert.equal(L.isoWeek('2025-12-29'), 1);
  });
  test('mois : ajout, écart, saison, haute saison', () => {
    assert.equal(L.addMonths('2026-11', 3), '2027-02');
    assert.equal(L.addMonths('2027-01', -1), '2026-12');
    assert.equal(L.addMonths('2027-01', -13), '2025-12');
    assert.equal(L.monthsBetween('2026-11', '2027-02'), 3);
    assert.equal(L.inSeason('2026-07-10', ST), true);
    assert.equal(L.inSeason('2026-11-10', ST), false);
    assert.equal(L.inSeason('2027-01-10', { seasonStart: 11, seasonEnd: 2 }), true);
    assert.equal(L.isPeak('2026-08-01', ST), true);
    assert.equal(L.isPeak('2026-06-01', ST), false);
  });
  test('heures', () => {
    assert.equal(L.toMin('09:15'), 555);
    assert.equal(L.toMin(''), 480);
    assert.equal(L.weekOfMonth('2026-12-15'), 3);
  });
});

describe('nombres', () => {
  test('num lit la saisie française et refuse le reste', () => {
    assert.equal(L.num('7,4'), 7.4);
    assert.equal(L.num(' 1 250 '), 1250);
    assert.equal(L.num(0), 0);
    assert.equal(L.num(''), null);
    assert.equal(L.num('abc'), null);
    assert.equal(L.num(null), null);
    assert.equal(L.num(undefined), null);
  });
  test('round', () => {
    assert.equal(L.round(1.005 * 100, 0), 100);
    assert.equal(L.round(2.345, 1), 2.3);
  });
  test('fmtQty arrondit les grammes et passe en kg / L', () => {
    assert.equal(L.fmtQty(1234, 'g'), '1,23 kg');
    assert.equal(L.fmtQty(212, 'g'), '210 g');
    assert.equal(L.fmtQty(3, 'g'), '5 g');
    assert.equal(L.fmtQty(0, 'ml'), '0 ml');
    assert.equal(L.fmtQty(1.5, 'kg'), '1,5 kg');
    assert.equal(L.fmtQty(null, 'g'), '–');
  });
  test('csv : séparateur point-virgule, guillemets, BOM pour Excel', () => {
    const out = L.csv([['Nom', 'Note'], ['M. DURAND', 'a;b'], ['x', 'il dit "oui"']]);
    assert.ok(out.startsWith('﻿'));
    assert.equal(out.slice(1), 'Nom;Note\r\nM. DURAND;"a;b"\r\nx;"il dit ""oui"""');
  });
  test('TVA : désactivée, HT, TTC', () => {
    assert.deepEqual(L.vat(100, null), { ht: 100, tva: 0, ttc: 100 });
    const ht = L.vat(100, { enabled: true, rate: 20, mode: 'HT' });
    assert.equal(ht.ttc, 120);
    const ttc = L.vat(120, { enabled: true, rate: 20, mode: 'TTC' });
    assert.ok(Math.abs(ttc.ht - 100) < 1e-9 && Math.abs(ttc.tva - 20) < 1e-9);
  });
});

describe('GPS et trajets', () => {
  test('parseGps lit les coordonnées collées depuis Plans ou Google Maps', () => {
    assert.deepEqual(L.parseGps('43.2701, 6.5398'), { lat: 43.2701, lng: 6.5398 });
    assert.deepEqual(L.parseGps('https://maps.google.com/?q=43.123456789;6.987654321'), { lat: 43.123457, lng: 6.987654 });
    assert.equal(L.parseGps('rue des Pins'), null);
    assert.equal(L.parseGps('95.12, 6.54'), null);
    assert.equal(L.parseGps(''), null);
  });
  test('distance à vol d’oiseau', () => {
    const d = L.km({ lat: 43.2700, lng: 6.5400 }, { lat: 43.2700, lng: 6.6400 });
    assert.ok(Math.abs(d - 8.10) < 0.05, `≈ 8,1 km, obtenu ${d}`);
  });
  test('travel applique le détour et la vitesse (haute saison plus lente)', () => {
    const a = { lat: 43.27, lng: 6.54 }, b = { lat: 43.27, lng: 6.64 };
    const off = L.travel(a, b, '2026-06-10', ST), peak = L.travel(a, b, '2026-08-10', ST);
    assert.ok(Math.abs(off.km - L.km(a, b) * 1.3) < 1e-9);
    assert.ok(peak.min > off.min);
    assert.equal(L.travel(null, b, '2026-06-10', ST), null);
  });
});

describe('journée (schedule)', () => {
  const items = [
    { id: 'a', gps: { lat: 43.27, lng: 6.60 }, duration: 45 },
    { id: 'b', gps: null, duration: 30 },
    { id: 'c', gps: { lat: 43.30, lng: 6.62 }, duration: 40 },
  ];
  test('heures d’arrivée enchaînées, arrêts sans GPS comptés', () => {
    const r = L.schedule(items, ST, '2026-06-10');
    assert.equal(r.rows.length, 3);
    assert.equal(r.rows[0].depart, 480);
    assert.ok(r.rows[0].arrive > 480);
    assert.equal(r.rows[1].travel, null);
    assert.equal(r.rows[1].arrive, r.rows[0].leave);
    assert.equal(r.unknown, 1);
    assert.equal(r.work, 115);
    assert.ok(r.endHome > r.end);
    assert.equal(r.real, false);
  });
  test('départ choisi et « pas avant maintenant »', () => {
    const r = L.schedule(items, ST, '2026-06-10', { start: '09:00', nowMin: 600 });
    assert.equal(r.rows[0].depart, 600);
    const done = L.schedule([{ ...items[0], done: true }], ST, '2026-06-10', { start: '09:00', nowMin: 600 });
    assert.equal(done.rows[0].depart, 540);
  });
  test('trajets réels fournis par leg() : utilisés, retard additionné', () => {
    const leg = () => ({ km: 5, min: 12, delay: 3 });
    const r = L.schedule(items, ST, '2026-06-10', { leg });
    assert.equal(r.rows[0].live, true);
    assert.equal(r.rows[0].travel, 12 + ST.stopOverhead);
    assert.equal(r.delay, 6);
    assert.equal(r.real, true);
    const partial = L.schedule(items, ST, '2026-06-10', { leg: (a, b) => (b.lat === 43.30 ? null : leg()) });
    assert.equal(partial.real, false);
    assert.equal(partial.partReal, true);
  });
  test('passage validé : placé à son heure réelle, la suite repart de là', () => {
    const its = [{ ...items[0], done: true, doneAt: 756 }, items[2]]; // validé à 12 h 36, départ prévu 9 h
    const r = L.schedule(its, ST, '2026-06-10', { start: '09:00', nowMin: 760 });
    assert.equal(r.rows[0].leave, 756);
    assert.equal(r.rows[0].arrive, 756 - 45, 'arrivée = validation − durée');
    assert.equal(r.rows[0].depart, 756 - 45 - r.rows[0].travel, 'départ = arrivée − trajet');
    assert.equal(r.rows[0].real, true);
    assert.equal(r.rows[1].depart, 756, 'le trajet suivant commence à la fin réelle');
    assert.equal(r.rows[1].arrive, 760 + r.rows[1].travel, 'arrivée calculée depuis maintenant');
    const later = L.schedule(its, ST, '2026-06-10', { start: '09:00', nowMin: 700 });
    assert.equal(later.rows[1].arrive, 756 + later.rows[1].travel, 'si on regarde plus tôt, il part à la fin réelle');
  });
  test('passage validé plus vite que prévu : jamais avant le trajet depuis l’arrêt précédent', () => {
    const its = [{ ...items[0], done: true, doneAt: 600 }, { ...items[2], done: true, doneAt: 620 }];
    const r = L.schedule(its, ST, '2026-06-10', { start: '08:00' });
    assert.equal(r.rows[1].arrive, 600 + r.rows[1].travel, 'arrivée au plus tôt après le trajet');
    assert.equal(r.rows[1].leave, 620);
    assert.ok(r.rows.every(x => x.arrive <= x.leave && x.depart <= x.arrive));
  });
  test('durée réelle : arrivée GPS après la fin réelle du précédent, fin à la validation', () => {
    // Précédent validé à 12 h 36 ; le suivant est validé à 14 h 06 → arrivée = 12 h 36 + trajet
    const its = [{ ...items[0], done: true, doneAt: 756 }, { ...items[2], done: true, doneAt: 846 }];
    const r = L.schedule(its, ST, '2026-06-10', { start: '09:00' });
    assert.equal(r.rows[0].measured, false, 'premier passage du jour : arrivée inconnue, durée prévue');
    assert.equal(r.rows[1].arrive, 756 + r.rows[1].travel);
    assert.equal(r.rows[1].leave, 846);
    assert.ok(Math.abs(r.rows[1].duration - (846 - 756 - r.rows[1].travel)) < 1e-9, 'durée réelle');
    assert.equal(r.rows[1].measured, true);
  });
  test('après un passage validé, le trajet suivant part de sa fin (pas de trou jusqu’à maintenant)', () => {
    const r = L.schedule([{ ...items[0], done: true, doneAt: 756 }, items[2]], ST, '2026-06-10', { start: '09:00', nowMin: 776 });
    assert.equal(r.rows[1].depart, 756, 'le bloc trajet commence à la fin du passage validé');
    assert.equal(r.rows[1].arrive, 776 + r.rows[1].travel, 'l’arrivée reste calculée depuis maintenant');
  });
  test('passage validé sans heure connue : place prévue, comme avant', () => {
    const r = L.schedule([{ ...items[0], done: true }], ST, '2026-06-10', { start: '09:00' });
    assert.equal(r.rows[0].depart, 540);
    assert.equal(r.rows[0].leave, r.rows[0].arrive + 45);
  });
  test('liste vide', () => {
    const r = L.schedule([], ST, '2026-06-10');
    assert.deepEqual(r.rows, []);
    assert.equal(r.endHome, 480);
  });
});

describe('ordre de tournée (bestOrder)', () => {
  const start = { lat: 43.0, lng: 6.0 };
  const line = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, gps: { lat: 43.0, lng: 6.0 + 0.01 * (i + 1) } }));
  test('petit nombre : solution exacte (aller simple dans l’ordre)', () => {
    const pts = line(6).reverse();
    assert.deepEqual(L.bestOrder(pts, start, false), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
  });
  test('grand nombre : heuristique, garde tous les points une seule fois', () => {
    const pts = line(12).sort(() => 0.5 - Math.random());
    const ord = L.bestOrder(pts, start, false);
    assert.equal(new Set(ord).size, 12);
    assert.deepEqual(ord, line(12).map(p => p.id));
  });
  test('0 ou 1 point', () => {
    assert.deepEqual(L.bestOrder([], start), []);
    assert.deepEqual(L.bestOrder(line(1), start), ['p0']);
  });
});

describe('produits et doses', () => {
  test('doseStep : dose pour corriger un écart', () => {
    assert.ok(Math.abs(L.doseStep(10, 0.1, 7.6, 7.2, 50) - 2000) < 1e-6);
    assert.equal(L.doseStep(10, 0, 7.6, 7.2, 50), null);
    assert.equal(L.doseStep(10, 0.1, null, 7.2, 50), null);
    assert.equal(L.doseFixed(15, 40), 600);
    assert.equal(L.doseFixed(null, 40), null);
  });
  test('drainPct : part d’eau à renouveler', () => {
    assert.equal(L.drainPct(100, 50), 0.5);
    assert.equal(L.drainPct(40, 50), 0);
    assert.equal(L.drainPct(null, 50), 0);
  });
  test('conversion vers l’unité de vente et nombre de bidons', () => {
    assert.equal(L.toSaleQty({ doseUnit: 'g', unit: 'kg' }, 1250), 1.25);
    assert.equal(L.toSaleQty({ doseUnit: 'ml', unit: 'L' }, 500), 0.5);
    assert.equal(L.toSaleQty({ doseUnit: 'g', unit: 'pièce' }, 10), null);
    assert.deepEqual(L.packsFor({ doseUnit: 'g', packUnit: 'kg', packSize: 5 }, 12000), { qty: 12, unit: 'kg', packs: 3 });
    assert.deepEqual(L.packsFor({ doseUnit: 'g', packUnit: 'kg', packSize: 5 }, 10000), { qty: 10, unit: 'kg', packs: 2 });
    assert.equal(L.packsFor({ doseUnit: 'g', packUnit: 'L' }, 10), null);
  });
  test('statut d’une mesure', () => {
    const t = { min: 7.0, max: 7.4, alertMin: 6.8, alertMax: 7.8 };
    assert.equal(L.status(7.2, t), 'ok');
    assert.equal(L.status(7.5, t), 'warn');
    assert.equal(L.status(7.9, t), 'bad');
    assert.equal(L.status(null, t), null);
  });
  test('tendances sur 3 passages', () => {
    const th = { ph: { max: 7.4 }, cl: { min: 1 }, cya: { alertMax: 75 } };
    const s = [{ ph: 7.2, cl: 1.5, cya: 30 }, { ph: 7.3, cl: 1.1, cya: 40 }, { ph: 7.4, cl: 0.8, cya: 50 }];
    const out = L.trends(s, th, 'galets');
    assert.equal(out.length, 3);
    assert.ok(out.every(x => x.level === 'warn'));
    assert.equal(L.trends(s, th, 'electrolyseur').length, 2);
    assert.deepEqual(L.trends(s.slice(0, 2), th, 'galets'), []);
  });
});

describe('fréquences et planification de la semaine', () => {
  const pool = (id, extra) => ({ id, active: true, freqByMonth: Array(12).fill(1), ...extra });
  const MON = '2026-06-08'; // semaine 24 (paire)
  test('freqFor : tableau mensuel, sinon saison', () => {
    assert.equal(L.freqFor(pool('a', { freqByMonth: [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0] }), '2026-06-10'), 2);
    assert.equal(L.freqFor({ freqSeason: 1, freqOff: 0.25 }, '2026-07-01'), 1);
    assert.equal(L.freqFor({ freqSeason: 1, freqOff: 0.25 }, '2026-12-01'), 0.25);
  });
  test('1 passage par semaine, sur un jour travaillé, réparti selon la charge', () => {
    const out = L.planWeek(MON, [pool('a'), pool('b')], [], ST);
    assert.equal(out.length, 2);
    assert.ok(out.every(s => s.type === 'entretien' && s.status === 'prevu'));
    assert.ok(out.every(s => ST.workDays.includes(L.dow(s.date))));
  });
  test('jours préférés respectés, passages déjà prévus non doublés', () => {
    const p = pool('a', { prefDays: [3] });
    assert.deepEqual(L.planWeek(MON, [p], [], ST).map(s => s.date), ['2026-06-10']);
    assert.deepEqual(L.planWeek(MON, [p], [{ poolId: 'a', date: '2026-06-09', type: 'entretien' }], ST), []);
  });
  test('toutes les 2 semaines : selon la parité de la semaine', () => {
    const even = pool('a', { freqByMonth: Array(12).fill(0.5), parity: 0 });
    const odd = pool('b', { freqByMonth: Array(12).fill(0.5), parity: 1 });
    assert.deepEqual(L.planWeek(MON, [even, odd], [], ST).map(s => s.poolId), ['a']);
  });
  test('1 par mois : à partir de la semaine choisie, une seule fois dans le mois', () => {
    const p = pool('a', { freqByMonth: Array(12).fill(0.25), monthWeek: 2 });
    assert.deepEqual(L.planWeek('2026-06-01', [p], [], ST), []);
    assert.equal(L.planWeek('2026-06-08', [p], [], ST).length, 1);
    assert.deepEqual(L.planWeek('2026-06-15', [p], [{ poolId: 'a', date: '2026-06-09', type: 'entretien' }], ST), []);
  });
  test('1 par mois : un mois après le dernier entretien, les ponctuels ne comptent pas', () => {
    const p = pool('a', { freqByMonth: Array(12).fill(0.25), prefDays: [3] }), s = (date, x) => ({ poolId: 'a', date, type: 'entretien', status: 'fait', ...x });
    const w = (mon, stops) => L.planWeek(mon, [p], stops, ST).map(x => x.date);
    const base = [s('2026-12-05'), s('2026-12-20', { type: 'ponctuel' })];
    assert.deepEqual(w('2026-12-28', base), []);
    assert.deepEqual(w('2027-01-04', base), ['2027-01-05']);
    assert.deepEqual(w('2027-01-04', [...base, s('2027-01-12', { status: 'prevu' })]), [], 'déjà prévu plus tard : pas de doublon');
    assert.equal(w('2027-01-11', base).length, 1, 'semaine manquée : rattrapée');
  });
  test('toutes les 2 semaines : 14 jours après le dernier entretien, quelle que soit la parité', () => {
    for (const parity of [0, 1]) {
      const p = pool('a', { freqByMonth: Array(12).fill(0.5), parity }), stops = [{ poolId: 'a', date: '2026-12-03', type: 'entretien', status: 'fait' }];
      assert.deepEqual(L.planWeek('2026-12-07', [p], stops, ST), []);
      assert.deepEqual(L.planWeek('2026-12-14', [p], stops, ST).map(x => x.date), ['2026-12-17']);
    }
  });
  test('changement de rythme : retour à la semaine choisie sur la fiche', () => {
    const f = Array(12).fill(1); f[11] = 0.25;
    const p = pool('a', { freqByMonth: f, monthWeek: 3 }), stops = [{ poolId: 'a', date: '2026-11-26', type: 'entretien' }];
    assert.deepEqual(L.planWeek('2026-12-07', [p], stops, ST), []);
    assert.equal(L.planWeek('2026-12-14', [p], stops, ST).length, 1);
  });
  test('nextDue : fins de mois et passage d’année', () => {
    assert.deepEqual([L.nextDue('2026-12-05', 0.25), L.nextDue('2027-01-31', 0.25), L.nextDue('2028-01-31', 0.25), L.nextDue('2026-12-23', 0.5)], ['2027-01-05', '2027-02-28', '2028-02-29', '2027-01-06']);
  });
  test('followUps : décalage reporté sur la suite, au mois et aux 2 semaines seulement', () => {
    const st = { ...ST, workDays: [1, 2, 3, 4, 5, 6] }, A = { id: 'x', poolId: 'a', date: '2026-12-02', type: 'entretien', status: 'prevu' };
    const go = (f, stop, date, rest = [], min) => L.followUps(stop, date, pool('a', { freqByMonth: Array(12).fill(f) }), [stop, ...rest], st, min);
    const n = (id, date, x) => ({ id, poolId: 'a', date, type: 'entretien', status: 'prevu', ...x });
    assert.deepEqual(go(0.25, A, '2026-12-05'), [{ date: '2027-01-05', due: '2027-01-05' }], 'créé');
    assert.deepEqual(go(0.25, A, '2026-12-05', [n('y', '2027-01-02')]), [{ id: 'y', date: '2027-01-05', due: '2027-01-05' }], 'recalé');
    assert.deepEqual(go(0.5, A, '2026-12-04', [n('y', '2026-12-16'), n('z', '2026-12-30')]).map(x => [x.id, x.date]), [['y', '2026-12-18'], ['z', '2027-01-01']]);
    assert.deepEqual(go(1, A, '2026-12-05', [n('y', '2026-12-09')]), [], 'hebdomadaire : rien ne bouge');
    assert.deepEqual(go(2, A, '2026-12-05'), []);
    assert.deepEqual(go(0.25, { ...A, type: 'ponctuel' }, '2026-12-05', [n('y', '2027-01-02')]), [], 'ponctuel déplacé : rien ne bouge');
    assert.deepEqual(go(0.25, A, '2026-12-05', [n('p', '2026-12-28', { type: 'ponctuel' })]).map(x => x.id), [undefined], 'ponctuel suivant : ni déplacé, ni pris pour le suivant');
    assert.deepEqual(go(0.25, A, '2026-12-05', [n('y', '2026-12-20', { status: 'fait' })]), [], 'un entretien fait depuis : rien');
    assert.deepEqual(go(0.25, A, '2026-12-02'), [], 'même date : rien');
    // Dimanche non travaillé : le lundi, sans décaler le rythme des mois suivants
    assert.deepEqual(go(0.25, A, '2026-12-10'), [{ date: '2027-01-11', due: '2027-01-10' }]);
    assert.deepEqual(L.planWeek('2027-02-08', [pool('a', { freqByMonth: Array(12).fill(0.25) })], [n('y', '2027-01-11', { due: '2027-01-10' })], st).map(x => x.date), ['2027-02-10']);
  });
  test('fiches inactives, fréquence nulle et date minimale', () => {
    assert.deepEqual(L.planWeek(MON, [pool('a', { active: false }), pool('b', { freqByMonth: Array(12).fill(0) })], [], ST), []);
    const out = L.planWeek(MON, [pool('a')], [], ST, '2026-06-11');
    assert.ok(out.every(s => s.date >= '2026-06-11'));
  });
});

describe('matériel', () => {
  test('equipStatus : âge, date approximative, contrôle récent', () => {
    assert.equal(L.equipStatus({ installed: '2020-01' }, 60, '2026-06-10').level, 'bad');
    assert.equal(L.equipStatus({ installed: '2026-01' }, 60, '2026-06-10').level, 'ok');
    const approx = L.equipStatus({ installed: '2025' }, 24, '2026-06-10');
    assert.equal(approx.approx, true);
    assert.equal(approx.instYm, '2025-07');
    assert.equal(L.equipStatus({}, 24, '2026-06-10').level, 'unknown');
    assert.equal(L.equipStatus({}, 0, '2026-06-10').level, 'none');
    const hs = L.equipStatus({ installed: '2026-01', checks: [{ d: '2026-05-01', s: 'hs' }] }, 60, '2026-06-10');
    assert.equal(hs.level, 'bad');
    assert.equal(hs.why, 'check');
    const fixed = L.equipStatus({ installed: '2015-01', checks: [{ d: '2026-05-01', s: 'neuf' }] }, 60, '2026-06-10');
    assert.equal(fixed.level, 'ok');
  });
  test('equipDue', () => {
    assert.deepEqual(L.equipDue({ installed: '2025-01', life: 12 }, 0, '2025-11'), { due: '2026-01', left: 2, level: 'warn' });
    assert.equal(L.equipDue({}, 12, '2025-11'), null);
  });
});
