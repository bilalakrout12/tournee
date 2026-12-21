// Service worker de l'iPhone : affichage des notifications de paiement (sw.js exécuté dans un faux navigateur)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
const load = (windows = []) => {
  const on = {}, shown = [], opened = [];
  const self = { addEventListener: (t, f) => { on[t] = f; }, location: { origin: 'https://x' }, registration: { showNotification: async (title, o) => { shown.push([title, o.body, o.tag]); } }, clients: { matchAll: async () => windows, openWindow: async u => { opened.push(u); } } };
  vm.runInNewContext(code, { self, caches: {}, URL, Request, Response, fetch });
  const fire = async (type, e) => { let p; on[type]({ ...e, waitUntil: x => { p = x; } }); await p; };
  return { fire, shown, opened };
};
test('chaque message affiche une notification, même illisible (iOS coupe l’abonnement sinon)', async () => {
  const w = load();
  await w.fire('push', { data: { json: () => ({ title: '210,00 € reçus', body: 'M. CRAUS', tag: 'pay-1' }) } });
  await w.fire('push', { data: null });
  assert.deepEqual(w.shown, [['210,00 € reçus', 'M. CRAUS', 'pay-1'], ['Tournée', '', undefined]]);
});
test('toucher la notification : ouvre l’appli, ou revient dessus', async () => {
  const n = { notification: { close() { } } };
  const a = load(); await a.fire('notificationclick', n); assert.deepEqual(a.opened, ['./']);
  let focused = 0; const b = load([{ focus: () => { focused++; } }]); await b.fire('notificationclick', n);
  assert.deepEqual([focused, b.opened], [1, []]);
});
