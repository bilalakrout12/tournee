// Message du matin : l'heure de fin calculée par le serveur est celle de l'agenda de l'iPhone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLogic, html } from '../support/load-app.mjs';
import { dayMessage, hm, planDay } from '../../cloud/day.js';
const L = loadLogic();
const gps = (lat, lng) => ({ lat, lng });
const pools = { a: { gps: gps(43.27, 6.58), duration: 45 }, b: { gps: gps(43.31, 6.63), duration: 60 }, c: { duration: 30 }, d: { gps: gps(43.2, 6.5) } };
const st0 = { detour: 1.35, stopOverhead: 3, speedOff: 40, speedPeak: 22, peakMonths: [7, 8], startGps: gps(43.252, 6.531) };
const S = (poolId, order, o = {}) => ({ id: poolId + order, poolId, order, type: 'entretien', status: 'prevu', ...o });
const phone = (date, list, st, leg) => L.schedule([...list].sort((x, y) => x.order - y.order).map(s => (s.type === 'pause' ? { id: s.id, pause: true, duration: +s.duration || 30 } : { id: s.id, gps: pools[s.poolId]?.gps || null, duration: s.duration || pools[s.poolId]?.duration || 40, done: false })), st, date, { start: (st.dayStart || {})[date] || '09:00', nowMin: 0, leg }).endHome;

test('même heure de fin que l’iPhone : saisons, pauses, sans GPS, départ réglé, trafic réel', async () => {
  const days = { '2027-02-09': [S('b', 2), S('a', 1), S('c', 3)], '2027-07-06': [S('a', 1), { id: 'p', type: 'pause', order: 2, duration: 45 }, S('d', 3, { duration: 90 }), S('inconnu', 4)], '2027-05-04': [S('c', 1), S('b', 2)] };
  for (const [date, list] of Object.entries(days)) for (const st of [st0, { ...st0, startGps: null }, { ...st0, dayStart: { [date]: '07:45' } }]) for (const leg of [null, (a, b, t) => ({ min: 10 + (t % 7), km: 5 })]) {
    const d = await planDay({ date, stops: [...list.map(s => ({ ...s, date })), S('a', 1, { date: '2030-01-01' })], pools, settings: st, leg });
    assert.ok(Math.abs(d.end - phone(date, list, st, leg || undefined)) < 1e-6, date);
  }
});
test('réglages par défaut identiques à ceux de l’appli', async () => {
  const src = html();
  for (const x of ['peakMonths: [7, 8], speedOff: 40, speedPeak: 22, detour: 1.35, stopOverhead: 3', "DEFAULT_START = '09:00'", "dayMsg || '07:30'"]) assert.ok(src.includes(x), x);
  const { startGps } = st0, stops = [S('a', 1, { date: '2027-02-09' })];
  assert.equal((await planDay({ date: '2027-02-09', stops, pools, settings: { startGps } })).end, (await planDay({ date: '2027-02-09', stops, pools, settings: st0 })).end);
});
test('texte du message', () => {
  assert.equal(hm(1000), '16 h 40'); assert.equal(hm(539.7), '9 h');
  assert.deepEqual(dayMessage({ start: 540, end: 1000, upkeep: 5, works: 0, unknown: 1 }), { title: '5 entretiens aujourd’hui', body: 'Départ 9 h, fin prévue vers 16 h 40 (trajet non compté pour 1 client sans GPS)', tag: 'day' });
  assert.equal(dayMessage({ start: 540, end: 600, upkeep: 0, works: 2, unknown: 0 }).title, '2 interventions aujourd’hui');
});
