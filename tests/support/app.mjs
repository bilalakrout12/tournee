// Ouvre l'appli iPhone dans un vrai navigateur (Chromium, taille iPhone), avec un faux Firebase.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MOCK = fileURLToPath(new URL('./firebase-mock.js', import.meta.url));
export const OWNER = 'adnBdZKvrmXzPfxF4fvBExWlWer1'; // propriétaire attendu par l'appli (OWNER_UID)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

let server, port, browser;

export async function startServer() {
  if (server) return;
  server = http.createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const file = join(ROOT, path.endsWith('/') ? path + 'index.html' : path);
      if (!file.startsWith(ROOT)) throw new Error('hors du dépôt');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  browser ??= await chromium.launch();
}

/** Coupe seulement le serveur (le navigateur reste ouvert) : l'appli n'a plus de réseau */
export async function haltServer() {
  const s = server; server = undefined;
  s.closeAllConnections(); await new Promise(r => s.close(r));
}

export async function stopServer() {
  await browser?.close();
  await new Promise(r => server ? server.close(r) : r());
  server = browser = undefined;
}

/**
 * Nouvelle page connectée au compte du propriétaire.
 * Renvoie { page, T (évalue une fonction avec les internes de l'appli), errors, remote (écriture « distante ») }.
 */
export async function openApp({ signIn = true, routes = {}, serviceWorkers = 'block' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const mock = await readFile(MOCK, 'utf8');
  await ctx.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route('https://fonts.gstatic.com/**', r => r.fulfill({ status: 404, body: '' }));
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: mock }));
  for (const [pattern, handler] of Object.entries(routes)) await ctx.route(pattern, handler);
  await ctx.addInitScript(owner => {
    window.__tourneeTest = api => { window.__T = api; };
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('__seeded', '1');
      localStorage.setItem('__mockacc', JSON.stringify({ 'owner@ex.fr': { pw: 'secret0', uid: owner } }));
    }
  }, OWNER);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/`);
  if (signIn) {
    await page.click('#gate [data-g=tologin]');
    await page.fill('#glogin [name=email]', 'owner@ex.fr');
    await page.fill('#glogin [name=pw]', 'secret0');
    await page.click('#glogin button[type=submit]');
    await page.waitForFunction(() => window.__T && window.__T.S.ready && document.getElementById('gate').hidden, null, { timeout: 15000 });
    // Le tuto de prise en main peut s'ouvrir après la connexion (selon la vitesse de la machine) : masqué pour de bon
    await page.addStyleTag({ content: '#tour{display:none!important}' });
  }
  return {
    page, ctx, errors,
    T: (fn, arg) => page.evaluate(([src, a]) => (0, eval)(`(${src})`)(window.__T, a), [fn.toString(), arg]),
    remote: (path, data) => page.evaluate(([p, d]) => window.__remote(p, d), [`users/${OWNER}/${path}`, data]),
    close: () => ctx.close(),
  };
}
