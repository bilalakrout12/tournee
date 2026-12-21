// L'appli doit s'ouvrir sans réseau : service worker réel, puis coupure et rechargement.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { haltServer, openApp, startServer, stopServer } from '../support/app.mjs';
before(startServer);
after(stopServer);

test('sans réseau : l’appli se recharge avec les données du téléphone', async () => {
  const app = await openApp({ serviceWorkers: 'allow' });
  await app.remote('pools/off', { active: true, name: 'M. HORSLIGNE Max', address: 'Gassin', volume: 50, freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1 });
  await app.page.waitForFunction(() => window.__T.S.pools.off);
  await app.page.evaluate(() => navigator.serviceWorker.ready);
  await app.page.waitForFunction(async () => (await caches.keys()).some(k => k.startsWith('tournee-v')) && !!(await caches.match('./index.html')));
  await app.page.reload(); // le service worker prend la main
  await app.page.waitForFunction(() => window.__T && window.__T.S.ready && navigator.serviceWorker.controller);
  await app.ctx.setOffline(true);
  await haltServer(); // la coupure du navigateur ne vaut pas toujours pour le service worker
  await app.page.reload();
  await app.page.waitForFunction(() => window.__T && window.__T.S.pools.off, null, { timeout: 15000 });
  assert.equal(await app.T(T => T.S.pools.off.name), 'M. HORSLIGNE Max');
  await app.close();
});

test('notification de paiement : affichée par le service worker', async () => {
  await startServer();
  const app = await openApp({ serviceWorkers: 'allow' });
  const origin = new URL(app.page.url()).origin;
  await app.ctx.grantPermissions(['notifications'], { origin });
  await app.page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await app.ctx.newCDPSession(app.page);
  const reg = new Promise(r => cdp.on('ServiceWorker.workerRegistrationUpdated', e => { const x = e.registrations.find(y => y.scopeURL.startsWith(origin)); if (x) r(x.registrationId); }));
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId: await reg, data: JSON.stringify({ title: '210,00 € reçus', body: 'M. CRAUS', tag: 'pay-1' }) });
  const shown = await app.page.waitForFunction(async () => { const l = await (await navigator.serviceWorker.ready).getNotifications(); return l.length ? l.map(n => [n.title, n.body]) : null; });
  assert.deepEqual(await shown.jsonValue(), [['210,00 € reçus', 'M. CRAUS']]);
  await app.close();
});
