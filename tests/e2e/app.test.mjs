// Appli iPhone de bout en bout : connexion, onglets, fiches, journée, devis, e-mail, synchronisation.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, stopServer, openApp } from '../support/app.mjs';
import * as shared from '../../cloud/shared.js';
import { NAMES, PERIODS } from '../support/corpus.mjs';

const ORG = {
  organizationId: 'o1', name: 'Aqua Test', address: '1 rue du Port\n83990 Saint-Tropez', email: 'contact@exemple.fr', phone: '06 00 00 00 00', website: 'exemple.fr',
  currency: 'EUR', quoteNumberFormat: 'DEV-{year}-{number}', quoteNumberCounter: 12,
  texts: { activity: 'Pisciniste', legalMentions: 'TVA non applicable, art. 293 B du CGI.', quoteTerms: 'Validité du devis : 1 mois.' },
  appearance: { fontFamily: 'Helvetica', fontSize: 10, textColor: '#000000', titleColor: '#0F2A3D', accentColor: '#868686' },
  messages: { quoteSubject: 'Devis {numero} – {entreprise}', quoteBody: 'Bonjour {civilite} {nom},\n\nVoici votre devis n° {numero}.\n\nBonne journée,\n{entreprise}' },
};
const SERVICES = { list: [{ id: 's1', name: 'Entretien complet', description: 'Entretien complet\nAspiration du bassin', price: 70, unit: 'passage' }] };
const CLIENTS = { list: [{ id: 'c1', name: 'DURAND Paul', civility: 'M.', address: 'Chemin des Pins\n83990 Saint-Tropez', email: 'durand@exemple.fr', phone: '06 11 22 33 44' }] };
const TABS = ['planning', 'piscines', 'besoins', 'facturation', 'reglages'];

before(startServer);
after(stopServer);

const noErrors = app => assert.deepEqual(app.errors, [], 'aucune erreur JavaScript');
async function withMac(app) {
  await app.remote('mac/org', ORG);
  await app.remote('mac/services', SERVICES);
  await app.remote('mac/clients', CLIENTS);
  await app.page.waitForFunction(() => window.__T.S.mac.org && window.__T.S.mac.clients);
}

describe('démarrage', () => {
  test('connexion, puis chaque onglet s’affiche sans erreur (compte vide)', async () => {
    const app = await openApp();
    for (const tab of TABS) {
      await app.page.click(`.tabs [data-tab=${tab}]`);
      await app.page.waitForFunction(t => window.__T.UI.tab === t, tab);
      assert.ok((await app.page.locator('#view').innerText()).trim().length > 0, `onglet ${tab} vide`);
    }
    noErrors(app);
    await app.close();
  });
  test('mauvais mot de passe : message d’erreur, pas d’accès', async () => {
    const app = await openApp({ signIn: false });
    await app.page.click('#gate [data-g=tologin]');
    await app.page.fill('#glogin [name=email]', 'owner@ex.fr');
    await app.page.fill('#glogin [name=pw]', 'faux');
    await app.page.click('#glogin button[type=submit]');
    await app.page.waitForSelector('#gate .errors');
    assert.equal(await app.page.isVisible('#gate'), true);
    await app.close();
  });
});

describe('fiches piscines', () => {
  test('création d’une fiche : nom uniformisé « NOM Prénom », visible dans la liste', async () => {
    const app = await openApp();
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('[data-action=new-pool]');
    await app.page.fill('.sheet [name=name]', 'jean-pierre MARTIN');
    await app.page.fill('.sheet [name=volume]', '50');
    await app.page.click('.sheet [data-v=save], .sheet button[type=submit]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.pools).some(p => /MARTIN/.test(p.name)));
    const name = await app.T(T => Object.values(T.S.pools).find(p => /MARTIN/.test(p.name)).name);
    assert.equal(name, 'MARTIN Jean-Pierre');
    assert.match(await app.page.locator('#view').innerText(), /MARTIN Jean-Pierre/);
    noErrors(app);
    await app.close();
  });
  test('boutons Copier : numéro, e-mail, adresse, code portail', async () => {
    const app = await openApp();
    await app.remote('pools/pc', { active: true, name: 'M. COPIE Jean', address: '12 chemin des Pins, 83990 Saint-Tropez', phone: '06 11 22 33 44', email: 'jean@ex.fr', access: { gate: '1982' }, volume: 50, freqByMonth: Array(12).fill(1), createdAt: 1 });
    await app.page.waitForFunction(() => window.__T.S.pools.pc);
    await app.page.evaluate(() => { window.__copied = []; navigator.clipboard.writeText = async t => { window.__copied.push(t); }; });
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('text=M. COPIE Jean');
    for (const label of ['Copier l’adresse', 'Copier le numéro', 'Copier l’e-mail', 'Copier le code']) await app.page.click(`button:has-text("${label}")`);
    assert.deepEqual(await app.page.evaluate(() => window.__copied), ['12 chemin des Pins, 83990 Saint-Tropez', '06 11 22 33 44', 'jean@ex.fr', '1982']);
    assert.equal(await app.page.evaluate(() => getComputedStyle(document.querySelector('.fiche-title h1')).userSelect), 'none', 'texte non sélectionnable');
    noErrors(app);
    await app.close();
  });
  test('règle des noms', async () => {
    const app = await openApp();
    const out = await app.T(T => [
      T.normClientName('mme DUPONT marie'),
      T.normClientName('mme marie dupont'),
      T.normClientName('DUPONT', 'Monsieur'),
      T.normClientName('M. et Mme LEROY Paul'),
      T.normClientName('SCI Les Pins'),
    ]);
    assert.equal(out[0].full, 'Mme DUPONT Marie');
    assert.equal(out[0].ambiguous, false);
    assert.equal(out[1].full, 'Mme DUPONT Marie', 'sans capitales : « Prénom Nom » supposé');
    assert.equal(out[1].ambiguous, true, '… et signalé à vérifier');
    assert.equal(out[2].full, 'M. DUPONT');
    assert.equal(out[3].full, 'M. et Mme LEROY Paul');
    assert.equal(out[4].org, true);
    await app.close();
  });
});

describe('journée', () => {
  test('heure de départ : 9 h par défaut, « maintenant » une fois l’heure passée, modifiable par jour', async () => {
    const app = await openApp();
    const future = await app.T(T => T.dayStartFor('2099-06-10'));
    assert.deepEqual(future, { time: '09:00', now: false, set: '09:00' }, '9 h par défaut');
    const today = await app.T(T => T.today());
    await app.T((T, d) => T.setDayStart(d, '00:00'), today);
    const passed = await app.T((T, d) => T.dayStartFor(d), today);
    assert.equal(passed.now, true, 'heure déjà passée : départ maintenant');
    assert.match(passed.time, /^\d{2}:\d{2}$/);
    await app.T((T, d) => T.setDayStart(d, '23:59'), today);
    assert.deepEqual(await app.T((T, d) => T.dayStartFor(d), today), { time: '23:59', now: false, set: '23:59' });
    assert.equal((await app.T(T => T.dayStartFor('2099-06-11'))).time, '09:00', 'les autres jours restent à 9 h');
    noErrors(app);
    await app.close();
  });
});

describe('journée : passage validé', () => {
  test('placé à son heure de validation, le suivant recalculé à partir de là', async () => {
    const app = await openApp();
    const today = await app.T(T => T.today());
    const pool = (id, lng) => ({ active: true, name: 'M. TEST ' + id, address: 'Gassin', gps: { lat: 43.25, lng }, duration: 40, freqByMonth: Array(12).fill(1), createdAt: 1 });
    await app.remote('pools/pa', pool('A', 6.58));
    await app.remote('pools/pb', pool('B', 6.62));
    // Validé à 12 h 36 (heure locale), alors que la journée commençait à 9 h
    const at = await app.page.evaluate(d => new Date(d + 'T12:36:00').toISOString(), today);
    await app.remote('visits/va', { poolId: 'pa', date: today, at, label: 'Entretien' });
    await app.remote('stops/sa', { poolId: 'pa', date: today, type: 'entretien', status: 'fait', visitId: 'va', order: 0, createdAt: 1 });
    await app.remote('stops/sb', { poolId: 'pb', date: today, type: 'entretien', status: 'prevu', order: 1, createdAt: 2 });
    await app.page.waitForFunction(() => window.__T.S.stops.sb && window.__T.S.visits.va);
    await app.T((T, d) => T.setDayStart(d, '09:00'), today);
    const { rows } = await app.T((T, d) => T.scheduleFor(d).sch, today);
    assert.equal(rows[0].leave, 12 * 60 + 36, 'fin réelle = validation');
    assert.equal(rows[0].arrive, 12 * 60 - 4, 'arrivée déduite : 40 min avant');
    assert.equal(rows[1].depart, rows[0].leave, 'le trajet suivant commence à la fin réelle (pas de trou)');
    assert.ok(rows[1].arrive >= rows[0].leave + rows[1].travel - 1e-9, 'arrivée après le trajet, pas avant la fin réelle');
    noErrors(app);
    await app.close();
  });
});

describe('pauses', () => {
  test('ajout d’une pause : décale la suite, pas comptée comme passage ni dans la durée', async () => {
    const app = await openApp();
    const today = await app.T(T => T.today());
    const pool = (id, lng) => ({ active: true, name: 'M. TEST ' + id, address: 'Gassin', gps: { lat: 43.25, lng }, duration: 40, freqByMonth: Array(12).fill(1), createdAt: 1 });
    await app.remote('pools/pa', pool('A', 6.58));
    await app.remote('pools/pb', pool('B', 6.62));
    const at = h => app.page.evaluate(([d, h]) => new Date(d + 'T' + h + ':00').toISOString(), [today, h]);
    await app.remote('visits/va', { poolId: 'pa', date: today, at: await at('10:00'), label: 'Entretien' });
    await app.remote('visits/vb', { poolId: 'pb', date: today, at: await at('12:00'), label: 'Entretien' });
    await app.remote('stops/sa', { poolId: 'pa', date: today, type: 'entretien', status: 'fait', visitId: 'va', order: 0, createdAt: 1 });
    await app.remote('stops/sb', { poolId: 'pb', date: today, type: 'entretien', status: 'fait', visitId: 'vb', order: 1, createdAt: 2 });
    await app.page.waitForFunction(() => window.__T.S.stops.sb);
    const before = await app.T((T, d) => T.scheduleFor(d).sch.rows[1], today);
    assert.equal(before.measured, true);
    // Pause de 45 min entre les deux, ajoutée par le bouton
    await app.page.click('.tabs [data-tab=planning]');
    await app.page.click(`[data-action=add-pause][data-date="${today}"]`);
    await app.page.click('.sheet [data-pmin="45"]');
    await app.page.selectOption('.sheet [name=at]', '1');
    await app.page.click('.sheet [data-v=go]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.stops).some(s => s.type === 'pause'));
    const { rows } = await app.T((T, d) => T.scheduleFor(d).sch, today);
    assert.equal(rows[1].pause, true);
    assert.equal(rows[1].arrive, 10 * 60, 'la pause commence à la fin du passage précédent');
    assert.equal(rows[1].duration, 45);
    assert.equal(rows[2].arrive, 10 * 60 + 45 + rows[2].travel, 'arrivée après la pause et le trajet');
    assert.equal(rows[2].duration, before.duration - 45, 'la pause n’est pas comptée dans la durée du passage');
    const head = await app.page.locator('.dayline p').first().innerText();
    assert.match(head, /2 passages · 2 faits · pause 45 min/);
    // Départ réel : premier passage validé
    assert.equal(await app.page.getAttribute(`[data-dstart="${today}"]`, 'readonly'), '');
    noErrors(app);
    await app.close();
  });
});

describe('devis', () => {
  test('devis d’entretien : mois sans année, PDF, enregistré', async () => {
    const app = await openApp();
    await withMac(app);
    await app.page.click('.tabs [data-tab=facturation]');
    await app.page.click('label:has(input[value=quotes])');
    await app.page.click('[data-action=new-quote] >> nth=0');
    await app.page.waitForSelector('.sheet [data-q=from]');
    const months = await app.page.$$eval('.sheet [data-q=from] option', o => o.map(x => x.textContent));
    assert.deepEqual(months.slice(1, 4), ['Janvier', 'Février', 'Mars']);
    assert.ok(months.every(m => !/\d{4}/.test(m)), 'aucune année proposée');
    assert.equal(await app.page.inputValue('.sheet [name=included]'), 'Aspiration du bassin\nNettoyage de la poche filtrante\nÉquilibrage de l\'eau\nVérification des installations', 'éléments inclus pré-remplis');
    await app.page.selectOption('.sheet [name=client]', 'c1');
    await app.page.fill('.sheet [name=title]', 'Entretien hiver');
    await app.page.fill('.sheet [name=price]', '70');
    await app.page.selectOption('.sheet [data-q=from] >> nth=0', '9');
    await app.page.selectOption('.sheet [data-q=to] >> nth=0', '2');
    await app.page.click('.sheet .foot .btn.primary, .sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.quotes).some(q => q.details.title === 'Entretien hiver'));
    const q = await app.T(T => Object.values(T.S.quotes).find(x => x.details.title === 'Entretien hiver'));
    assert.equal(q.number, 'DEV-2026-13'.replace('2026', q.date.slice(0, 4)));
    assert.deepEqual(q.details.schedule[0].period, ['2000-10', '2001-03']);
    assert.match(q.details.included, /^Aspiration du bassin\n/);
    assert.equal(await app.T((T, p) => T.quotePeriod(p), q.details.schedule[0].period), 'D\'octobre à mars');
    const freq = await app.T((T, s) => T.freqFromSchedule(s), q.details.schedule);
    assert.deepEqual(freq.map((f, i) => f > 0 ? i + 1 : 0).filter(Boolean), [1, 2, 3, 10, 11, 12]);
    noErrors(app);
    await app.close();
  });
  test('anciens devis datés : l’année est ignorée à l’affichage et dans les fréquences', async () => {
    const app = await openApp();
    const out = await app.T(T => [
      T.quotePeriod(['2027-05', '2027-09']), T.quotePeriod(['2026-10', '2027-03']), T.quotePeriod(['2027-06', '2027-06']),
      T.freqFromSchedule([{ period: ['2026-10', '2027-03'], frequency: 'monthly' }, { period: ['2027-05', '2027-09'], frequency: 'weekly' }]),
    ]);
    assert.deepEqual(out.slice(0, 3), ['De mai à septembre', 'D\'octobre à mars', 'Juin']);
    assert.deepEqual(out[3], [0.25, 0.25, 0.25, 0, 1, 1, 1, 1, 1, 0.25, 0.25, 0.25]);
    await app.close();
  });
  test('e-mail direct : PDF joint, jeton du compte, devis marqué envoyé', async () => {
    const sent = [];
    const app = await openApp({
      routes: {
        'https://tournee-connecteur.bilalakrout12.workers.dev/send': async route => {
          if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type' } });
          const body = JSON.parse(route.request().postData());
          sent.push({ auth: route.request().headers().authorization, body });
          return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, to: body.to, from: 'contact@exemple.fr' }) });
        },
      },
    });
    await withMac(app);
    await app.remote('quotes/q1', { organizationId: 'o1', number: 'DEV-2026-5', counter: 5, date: '2026-12-12', validUntil: '2027-01-11', currency: 'EUR', createdAt: '2026-12-12T10:00:00Z', client: { name: 'M. DURAND Paul', civility: 'M.', email: 'durand@exemple.fr' }, details: { title: 'Entretien complet', pricePerPassage: 80, schedule: [{ frequency: 'weekly', period: ['2000-06', '2000-09'] }] } });
    await app.page.waitForFunction(() => window.__T.S.quotes.q1);
    await app.page.click('.tabs [data-tab=facturation]');
    await app.page.click('label:has(input[value=quotes])');
    await app.page.click('.qitem[data-action=quote-open]');
    await app.page.waitForSelector('.sheet [data-v=mail]:not([disabled])', { timeout: 15000 });
    await app.page.click('.sheet [data-v=mail]');
    assert.equal(await app.page.inputValue('#qm-to'), 'durand@exemple.fr');
    assert.match(await app.page.inputValue('#qm-body'), /^Bonjour M\. DURAND Paul,/, 'pas de « M. M. »');
    await app.page.fill('#qm-to', 'pas valide');
    await app.page.click('.sheet [data-v=go]');
    assert.equal(sent.length, 0, 'adresse invalide : rien n’est envoyé');
    await app.page.fill('#qm-to', 'durand@exemple.fr, copie@exemple.fr');
    await app.page.click('.sheet [data-v=go]');
    await app.page.waitForFunction(() => window.__T.S.quotes.q1.sentAt);
    assert.equal(sent.length, 1);
    assert.match(sent[0].auth, /^Bearer /);
    assert.deepEqual(sent[0].body.to, ['durand@exemple.fr', 'copie@exemple.fr']);
    assert.equal(sent[0].body.attachments[0].filename, 'Devis DEV-2026-5.pdf');
    assert.equal(Buffer.from(sent[0].body.attachments[0].b64, 'base64').subarray(0, 5).toString(), '%PDF-');
    noErrors(app);
    await app.close();
  });
  test('devis de travaux du Mac : listé avec ses lignes', async () => {
    const app = await openApp();
    await withMac(app);
    await app.remote('mac_docs/w1', { kind: 'quote', number: 'DEV-2026-3', state: 'sent', clientId: 'c1', organizationId: 'o1', quoteDetails: '{"mode":"works"}', subject: 'Remplacement pompe', total: 120000, lineItems: [{ description: 'Pompe 1 CV', quantity: 1, unitPrice: 90000 }, { description: 'Main d’œuvre', quantity: 1, unitPrice: 30000 }], by: 'mac', updatedAt: '2026-12-12T08:00:00Z' });
    await app.page.waitForFunction(() => window.__T.S.mac_docs.w1);
    await app.page.click('.tabs [data-tab=facturation]');
    await app.page.click('label:has(input[value=quotes])');
    assert.match(await app.page.locator('#view').innerText(), /DEV-2026-3/);
    await app.page.click('[data-action=mac-quote-open]');
    const sheet = await app.page.locator('.sheet').innerText();
    assert.match(sheet, /Pompe 1 CV/);
    assert.match(sheet, /Main d’œuvre/);
    noErrors(app);
    await app.close();
  });
});

describe('règles partagées', () => {
  test('noms et périodes : iPhone = connecteur (et donc = Mac)', async () => {
    const app = await openApp();
    const phone = await app.T((T, c) => ({ names: c.NAMES.map(([n, v]) => T.normClientName(n, v)), periods: c.PERIODS.map(p => T.quotePeriod(p)) }), { NAMES, PERIODS });
    NAMES.forEach(([n, v], i) => assert.deepEqual(phone.names[i], shared.normClientName(n, v), JSON.stringify([n, v])));
    PERIODS.forEach((p, i) => assert.equal(phone.periods[i], shared.quotePeriod(p), JSON.stringify(p)));
    await app.close();
  });
});

describe('synchronisation', () => {
  test('une fiche modifiée sur un autre appareil apparaît, une suppression disparaît', async () => {
    const app = await openApp();
    await app.page.click('.tabs [data-tab=piscines]');
    await app.remote('pools/remote1', { active: true, name: 'M. DISTANT Paul', address: 'Ramatuelle', freqByMonth: Array(12).fill(1), createdAt: Date.now() });
    await app.page.waitForFunction(() => /DISTANT/.test(document.getElementById('view').innerText));
    await app.remote('pools/remote1', null);
    await app.page.waitForFunction(() => !/DISTANT/.test(document.getElementById('view').innerText));
    noErrors(app);
    await app.close();
  });
});
