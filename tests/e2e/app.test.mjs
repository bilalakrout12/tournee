// Appli iPhone de bout en bout : connexion, onglets, fiches, journée, devis, e-mail, synchronisation.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, stopServer, openApp } from '../support/app.mjs';
import * as shared from '../../cloud/shared.js';
import { NAMES, PERIODS } from '../support/corpus.mjs';
import { TINY_JPEG } from '../support/fake-backend.mjs';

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

describe('rythme des passages', () => {
  test('décaler un entretien au mois recale le suivant ; hebdomadaire et ponctuel ne changent rien', async () => {
    const app = await openApp();
    const day = await app.T(T => T.today()), add = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const from = add(day, 3), to = add(day, 5), far = add(day, 33);
    await app.remote('settings/main', { workDays: [1, 2, 3, 4, 5, 6, 7] });
    const pool = (name, f) => ({ active: true, name, freqByMonth: Array(12).fill(f), duration: 40, createdAt: 1 });
    const stop = (poolId, date, x) => ({ poolId, date, type: 'entretien', status: 'prevu', order: 0, createdAt: 1, ...x });
    await app.remote('pools/pm', pool('M. MOIS', 0.25));
    await app.remote('pools/ph', pool('M. HEBDO', 1));
    await app.remote('stops/m1', stop('pm', from));
    await app.remote('stops/mp', stop('pm', add(day, 10), { type: 'ponctuel', label: 'Dépannage' }));
    await app.remote('stops/h1', stop('ph', from));
    await app.remote('stops/h2', stop('ph', far));
    await app.page.waitForFunction(() => window.__T.S.stops.h2 && window.__T.S.pools.ph && (window.__T.settings().workDays || []).length === 7);
    const move = async (id, date) => {
      await app.T((T, i) => T.openStop(i), id);
      await app.page.fill('.sheet #mv-date', date);
      await app.page.click('.sheet [data-v=move-date]');
      await app.page.waitForFunction(([i, d]) => window.__T.S.stops[i].date === d, [id, date]);
    };
    const cares = () => app.page.evaluate(() => Object.values(window.__T.S.stops).filter(s => s.poolId === 'pm' && s.type === 'entretien').map(s => s.date).sort());
    const plusMonth = d => app.page.evaluate(x => window.L.nextDue(x, 0.25), d);
    await move('m1', to);
    await app.page.waitForFunction(() => Object.values(window.__T.S.stops).filter(s => s.poolId === 'pm' && s.type === 'entretien').length === 2);
    assert.deepEqual(await cares(), [to, await plusMonth(to)], 'suivant créé un mois après');
    await move('m1', from);
    const back = await plusMonth(from);
    await app.page.waitForFunction(d => Object.values(window.__T.S.stops).some(s => s.poolId === 'pm' && s.date === d), back);
    assert.deepEqual(await cares(), [from, back], 'suivant recalé, pas doublé');
    await move('mp', add(day, 12));
    await move('h1', to);
    await app.page.waitForTimeout(200);
    assert.deepEqual(await cares(), [from, back], 'ponctuel déplacé : rythme inchangé');
    assert.deepEqual(await app.page.evaluate(() => Object.values(window.__T.S.stops).filter(s => s.poolId === 'ph').map(s => s.date).sort()), [to, far], 'hebdomadaire inchangé');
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


/** Remplit les relevés obligatoires d'un passage (chlore, TAC, stabilisant) et ajoute une photo */
async function fillVisit(page) {
  await page.fill('.sheet [name=cl]', '1,5');
  await page.fill('.sheet [name=tac]', '100');
  await page.fill('.sheet [name=cya]', '30');
  await page.setInputFiles('#vphoto', { name: 'bassin.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(TINY_JPEG, 'base64') });
  await page.waitForTimeout(400);
}

describe('facturer une dose', () => {
  test('dose de pH+ mise : bouton Facturer, arrondi au seau, prix du magasin, ligne créée à la validation', async () => {
    const app = await openApp();
    await app.remote('products/ph-plus', { name: 'pH plus', kind: 'ph_plus', calc: 'step', dose: 10, doseUnit: 'g', step: 0.1, pack: 'Seau 5 kg', packSize: 5, packUnit: 'kg', price: null, variants: [{ id: 'w1', name: 'Leroy Merlin', price: 22 }, { id: 'w2', name: 'Piscine Center', price: 26.5 }] });
    await app.remote('pools/pd', { active: true, name: 'M. DOSE Paul', address: 'Gassin', volume: 50, filtration: 'sable', treatment: 'chlore', freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1 });
    await app.page.waitForFunction(() => window.__T.S.pools.pd && window.__T.S.products['ph-plus']);
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('text=M. DOSE Paul');
    await app.page.click('[data-action=pool-visit]');
    await app.page.fill('.sheet [name=ph]', '6,6');
    await app.page.waitForSelector('.sugg[data-sk="ph_plus"] [data-sf="added"]');
    assert.equal(await app.page.locator('.sugg[data-sk="ph_plus"] [data-sb="open"]').count(), 0, 'pas de bouton tant que rien n’est mis');
    await app.page.fill('.sugg[data-sk="ph_plus"] [data-sf="added"]', '4');
    await app.page.click('.sugg[data-sk="ph_plus"] [data-sb="open"]');
    assert.equal(await app.page.inputValue('.sugg[data-sk="ph_plus"] [data-sbf="qty"]'), '1', '4 kg → 1 seau de 5 kg');
    await app.page.fill('.sugg[data-sk="ph_plus"] [data-sf="added"]', '6');
    assert.equal(await app.page.inputValue('.sugg[data-sk="ph_plus"] [data-sbf="qty"]'), '2', '6 kg → 2 seaux, panneau ouvert');
    assert.equal(await app.page.locator('.sugg[data-sk="ph_plus"] .stepper .st-val').innerText(), '2');
    await app.page.fill('.sugg[data-sk="ph_plus"] [data-sf="added"]', '4');
    assert.equal(await app.page.inputValue('.sugg[data-sk="ph_plus"] [data-sbf="price"]'), '22', 'prix du premier magasin');
    await app.page.click('.sugg[data-sk="ph_plus"] label:has([data-sbf="var"][value="w2"])');
    assert.equal(await app.page.inputValue('.sugg[data-sk="ph_plus"] [data-sbf="price"]'), '26,5');
    await app.page.click('.sugg[data-sk="ph_plus"] .st-btn[data-step="1"]');
    assert.match(await app.page.locator('.sugg[data-sk="ph_plus"] .bpanel .result b').innerText(), /53,00/, '2 seaux à la main');
    await app.page.click('.sugg[data-sk="ph_plus"] .st-btn[data-step="-1"]');
    await app.page.click('.sugg[data-sk="ph_plus"] [data-sb="ok"]');
    assert.match(await app.page.locator('.sugg[data-sk="ph_plus"] .bsum').innerText(), /1 × Seau 5 kg \(Piscine Center\) · 26,50/);
    // Quantité changée à la main : elle reste, même si la dose mise change
    await app.page.fill('.sugg[data-sk="ph_plus"] [data-sf="added"]', '6');
    assert.match(await app.page.locator('.sugg[data-sk="ph_plus"] .bsum').innerText(), /1 × Seau 5 kg/);
    await app.page.click('.sugg[data-sk="ph_plus"] [data-sb="open"]');
    await app.page.click('.sugg[data-sk="ph_plus"] .st-btn[data-step="1"]');
    await app.page.click('.sugg[data-sk="ph_plus"] [data-sb="ok"]');
    assert.match(await app.page.locator('.sugg[data-sk="ph_plus"] .bsum').innerText(), /2 × Seau 5 kg/);
    await fillVisit(app.page);
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.stops).some(s => s.poolId === 'pd' && s.status === 'fait'));
    const lines = await app.T(T => Object.values(T.S.lines).filter(l => l.poolId === 'pd').map(l => [l.kind, l.label, l.qty, l.unit, l.unitPrice, l.variant || null]));
    assert.deepEqual(lines.filter(l => l[0] === 'produit'), [['produit', 'pH plus', 2, 'Seau 5 kg', 26.5, 'Piscine Center']]);
    assert.equal(lines.filter(l => l[0] === 'passage').length, 1);
    noErrors(app);
    await app.close();
  });
  test('prix d’achat pro : gardé sur la ligne, marge dans « Dont produits », jamais transmis au client', async () => {
    const app = await openApp();
    await app.remote('products/ph-plus', { name: 'pH plus', kind: 'ph_plus', calc: 'step', dose: 10, doseUnit: 'g', step: 0.1, pack: 'Seau 5 kg', packSize: 5, packUnit: 'kg', price: null, variants: [{ id: 'w1', name: 'Leroy Merlin', price: 22 }, { id: 'w2', name: 'Piscine Center', price: 26.5 }] });
    await app.page.waitForFunction(() => window.__T.S.products['ph-plus']);
    // Saisie du prix pro dans le catalogue (Réglages)
    await app.page.click('.tabs [data-tab=reglages]');
    await app.page.click('[data-action=product][data-id="ph-plus"]');
    await app.page.fill('.sheet [data-vi="1"] [data-vf="cost"]', '15,9');
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => (window.__T.S.products['ph-plus'].variants[1] || {}).cost === 15.9);
    assert.equal(await app.T(T => T.S.products['ph-plus'].variants[0].cost), undefined, 'vide = pas de prix pro');
    // Passage avec 4 kg mis, facturé chez Piscine Center
    await app.remote('pools/pm', { active: true, name: 'M. MARGE Paul', address: 'Gassin', volume: 50, filtration: 'sable', treatment: 'chlore', freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1 });
    await app.page.waitForFunction(() => window.__T.S.pools.pm);
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('text=M. MARGE Paul');
    await app.page.click('[data-action=pool-visit]');
    await app.page.fill('.sheet [name=ph]', '6,6');
    await app.page.fill('.sugg[data-sk="ph_plus"] [data-sf="added"]', '4');
    await app.page.click('.sugg[data-sk="ph_plus"] [data-sb="open"]');
    await app.page.click('.sugg[data-sk="ph_plus"] label:has([data-sbf="var"][value="w2"])');
    await app.page.click('.sugg[data-sk="ph_plus"] [data-sb="ok"]');
    await fillVisit(app.page);
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.lines).some(l => l.poolId === 'pm' && l.kind === 'produit'));
    const ln = await app.T(T => Object.values(T.S.lines).find(l => l.poolId === 'pm' && l.kind === 'produit'));
    assert.equal(ln.unitPrice, 26.5);
    assert.equal(ln.unitCost, 15.9);
    // Une ligne ancienne sans coût enregistré : coût retrouvé par marque
    const m = ln.month;
    await app.remote('lines/old1', { poolId: 'pm', month: m, date: ln.date, kind: 'produit', label: 'pH plus', qty: 1, unit: 'Seau 5 kg', unitPrice: 26.5, variant: 'Piscine Center' });
    await app.remote('lines/old2', { poolId: 'pm', month: m, date: ln.date, kind: 'produit', label: 'pH plus', qty: 1, unit: 'Seau 5 kg', unitPrice: 22, variant: 'Leroy Merlin' });
    await app.page.waitForFunction(() => window.__T.S.lines.old2);
    await app.page.keyboard.press('Escape');
    await app.page.waitForTimeout(400);
    await app.page.click('.tabs [data-tab=facturation]');
    assert.match(await app.page.locator('[data-action=prod-margin]').innerText(), /75,00[\s\S]*marge 21,20/);
    await app.page.click('[data-action=prod-margin]');
    const sheet = await app.page.locator('.sheet').innerText();
    assert.match(sheet, /Vendu\s+75,00/);
    assert.match(sheet, /Prix d’achat\s+31,80/);
    assert.match(sheet, /Marge\s+21,20/);
    assert.match(sheet, /22,00\s€ de ventes sans prix d’achat/);
    noErrors(app);
    await app.close();
  });
  test('sans le bouton Facturer : dose enregistrée, rien de facturé', async () => {
    const app = await openApp();
    await app.remote('products/ph-plus', { name: 'pH plus', kind: 'ph_plus', calc: 'step', dose: 10, doseUnit: 'g', step: 0.1, pack: 'Seau 5 kg', packSize: 5, packUnit: 'kg', price: 20 });
    await app.remote('pools/pe', { active: true, name: 'M. SANS Facture', address: 'Gassin', volume: 50, filtration: 'sable', treatment: 'chlore', freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1 });
    await app.page.waitForFunction(() => window.__T.S.pools.pe && window.__T.S.products['ph-plus']);
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('text=M. SANS Facture');
    await app.page.click('[data-action=pool-visit]');
    await app.page.fill('.sheet [name=ph]', '6,6');
    await app.page.fill('.sugg[data-sk="ph_plus"] [data-sf="added"]', '4');
    await fillVisit(app.page);
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.stops).some(s => s.poolId === 'pe' && s.status === 'fait'));
    const kinds = await app.T(T => Object.values(T.S.lines).filter(l => l.poolId === 'pe').map(l => l.kind));
    assert.deepEqual(kinds, ['passage']);
    noErrors(app);
    await app.close();
  });
});

describe('prix d’achat saisi hors Réglages', () => {
  test('validation : prix d’achat prérempli, modifiable (reporté au catalogue), aussi pour un produit hors liste', async () => {
    const app = await openApp();
    await app.remote('products/clar', { name: 'Clarifiant', kind: 'autre', calc: 'none', pack: 'Bidon 1 L', price: null, variants: [{ id: 'd1', name: 'DARIC', price: 18, cost: 11 }] });
    await app.remote('pools/pa', { active: true, name: 'M. ACHAT Paul', address: 'Gassin', volume: 50, filtration: 'sable', treatment: 'chlore', freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1 });
    await app.page.waitForFunction(() => window.__T.S.pools.pa && window.__T.S.products.clar);
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('text=M. ACHAT Paul');
    await app.page.click('[data-action=pool-visit]');
    await app.page.fill('.sheet [name=ph]', '7,2');
    await app.page.click('.sheet [data-v=add-prod]');
    await app.page.selectOption('.prow[data-i="0"] select[data-f=productId]', 'clar');
    assert.equal(await app.page.inputValue('.prow[data-i="0"] [data-f=cost]'), '11', 'prérempli depuis Réglages');
    await app.page.fill('.prow[data-i="0"] [data-f=cost]', '12,5');
    await app.T(T => { const i = document.querySelector('.prow[data-i="0"] input[data-f=packs]'); i.value = '1'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await app.page.click('.sheet [data-v=add-prod]');
    await app.page.selectOption('.prow[data-i="1"] select[data-f=productId]', '__custom');
    await app.page.fill('.prow[data-i="1"] [data-f=cname]', 'Joint de pompe');
    await app.page.fill('.prow[data-i="1"] [data-f=cprice]', '15');
    await app.page.fill('.prow[data-i="1"] [data-f=ccost]', '6');
    // Besoin produit « autre » depuis la fiche du passage, créé au catalogue
    await app.page.click('.sheet [data-v=add-need]');
    await app.page.selectOption('.prow[data-kind=need] select[data-f=productId]', '__custom');
    await app.page.fill('.prow[data-kind=need] [data-f=cname]', 'Anti-calcaire');
    await app.page.fill('.prow[data-kind=need] [data-f=cpack]', 'Bidon 2 L');
    await app.page.fill('.prow[data-kind=need] [data-f=ccost]', '9');
    await app.page.check('.prow[data-kind=need] [data-f=ccreate]');
    await fillVisit(app.page);
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.lines).filter(l => l.poolId === 'pa' && l.kind === 'produit').length === 2);
    await app.page.waitForFunction(() => Object.values(window.__T.S.needs).some(n => n.poolId === 'pa' && n.name === 'Anti-calcaire'));
    const nd = await app.T(T => Object.values(T.S.needs).find(n => n.name === 'Anti-calcaire'));
    assert.deepEqual([nd.unit, nd.cost, !!nd.productId], ['Bidon 2 L', 9, true]);
    assert.deepEqual(await app.T(T => T.S.products[Object.values(T.S.needs).find(n => n.name === 'Anti-calcaire').productId].variants.map(v => [v.name, v.cost])), [['Divers', 9]]);
    const ls = await app.T(T => Object.values(T.S.lines).filter(l => l.poolId === 'pa' && l.kind === 'produit').map(l => [l.label, l.unitPrice, l.unitCost]).sort());
    assert.deepEqual(ls, [['Clarifiant', 18, 12.5], ['Joint de pompe', 15, 6]]);
    await app.page.waitForFunction(() => window.__T.S.products.clar.variants[0].cost === 12.5);
    noErrors(app);
    await app.close();
  });

  test('Besoins : produit « autre » à remplir, créé au catalogue, prix d’achat repris à l’achat', async () => {
    const app = await openApp();
    await app.remote('pools/pb', { active: true, name: 'M. BESOIN Luc', address: 'Gassin', volume: 50, filtration: 'sable', treatment: 'chlore', freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1 });
    await app.page.waitForFunction(() => window.__T.S.pools.pb);
    await app.page.click('.tabs [data-tab=besoins]');
    await app.page.click('[data-action=add-need]');
    await app.page.selectOption('.sheet [name=productId]', '__custom');
    await app.page.fill('.sheet [name=cname]', 'Floculant');
    await app.page.fill('.sheet [name=cpack]', 'Bidon 5 L');
    await app.page.fill('.sheet [name=cstore]', 'DARIC');
    await app.page.fill('.sheet [name=cprice]', '32');
    await app.page.fill('.sheet [name=ccost]', '20,8');
    await app.page.check('.sheet [name=ccreate]');
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.needs).some(n => n.name === 'Floculant'));
    const pr = await app.T(T => Object.values(T.S.products).find(p => p.name === 'Floculant'));
    assert.equal(pr.pack, 'Bidon 5 L');
    assert.deepEqual(pr.variants.map(v => [v.name, v.price, v.cost]), [['DARIC', 32, 20.8]]);
    const nid = await app.T(T => Object.values(T.S.needs).find(n => n.name === 'Floculant').id);
    await app.page.click(`[data-action=need-buy][data-id="${nid}"]`);
    assert.equal(await app.page.inputValue('.sheet [name=cost]'), '20,8');
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.lines).some(l => l.label === 'Floculant'));
    const ln = await app.T(T => Object.values(T.S.lines).find(l => l.label === 'Floculant'));
    assert.deepEqual([ln.unitPrice, ln.unitCost, ln.variant, ln.unit], [32, 20.8, 'DARIC', 'Bidon 5 L']);
    // Sans la case : rien dans le catalogue, mais le besoin garde son prix d’achat
    await app.page.click('[data-action=add-need]');
    await app.page.selectOption('.sheet [name=productId]', '__custom');
    await app.page.fill('.sheet [name=cname]', 'Joint torique');
    await app.page.fill('.sheet [name=ccost]', '3');
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.needs).some(n => n.name === 'Joint torique'));
    assert.equal(await app.T(T => Object.values(T.S.products).some(p => p.name === 'Joint torique')), false);
    assert.equal(await app.T(T => Object.values(T.S.needs).find(n => n.name === 'Joint torique').cost), 3);
    noErrors(app);
    await app.close();
  });
});

describe('une seule liste de clients', () => {
  test('nouvelle fiche à partir d’un client du Mac : coordonnées reprises, client rattaché, plus proposé ensuite', async () => {
    const app = await openApp();
    await app.remote('mac/clients', { list: [{ id: 'mc1', civility: 'M.', name: 'RIVE Marc', phone: '06 10 20 30 40', email: 'r@ex.fr', address: '3 rue B\n83310 Cogolin' }, { id: 'mc2', name: 'LIBRE Zoé' }] });
    await app.page.waitForFunction(() => window.__T.S.mac.clients && window.__T.S.mac.clients.list.length === 2);
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('[data-action=new-pool]');
    await app.page.selectOption('#mac-client', 'mc1');
    assert.equal(await app.page.inputValue('.sheet [name=name]'), 'M. RIVE Marc');
    assert.equal(await app.page.inputValue('.sheet [name=address]'), '3 rue B, 83310 Cogolin');
    await app.page.fill('.sheet [name=gps]', '43.25, 6.53');
    await app.page.fill('.sheet [name=volume]', '40');
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => Object.values(window.__T.S.pools).some(p => p.macId === 'mc1' && p.phone === '06 10 20 30 40'));
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.evaluate(() => { window.__T.UI.poolId = null; window.__T.render(); });
    await app.page.click('[data-action=new-pool]');
    assert.deepEqual(await app.page.$$eval('#mac-client option', o => o.map(x => x.value)), ['', 'mc2']);
    noErrors(app);
    await app.close();
  });
});

describe('état des factures du Mac', () => {
  test('envoyée, payée, brouillon, montant différent, facture manuelle, mois sans passage', async () => {
    const app = await openApp();
    const pool = (name, o) => ({ active: true, name, address: 'Gassin', volume: 50, freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1, ...o });
    const line = poolId => ({ poolId, month: '2026-11', date: '2026-11-17', kind: 'passage', source: 'visite', label: 'Entretien', qty: 1, unit: '', unitPrice: 70 });
    const doc = (clientName, clientId, state, o = {}) => ({ kind: 'invoice', organizationId: 'o1', number: '#' + clientId, clientId, clientName, state, date: Date.parse('2026-11-30T11:00:00Z'), total: 7000, importKey: `tournee:${clientId}:2026-11`, lineItems: [], ...o });
    await app.remote('mac/org', { organizationId: 'o1' });
    await app.remote('pools/a', pool('M. ENVOYE Jean', { ardoiseRef: 'ma' }));
    await app.remote('pools/b', pool('Mme PAYEE Anne', { macId: 'mb' }));
    await app.remote('pools/c', pool('M. RIEN Luc'));
    await app.remote('pools/d', pool('M. MANUEL Paul'));
    for (const k of ['a', 'b', 'c', 'd']) await app.remote('lines/l' + k, line(k));
    await app.remote('mac_docs/1', doc('ENVOYE Jean', 'ma', 'sent', { total: 9000 }));
    await app.remote('mac_docs/2', doc('PAYEE Anne', 'mb', 'draft'));
    await app.remote('mac_docs/3', doc('RIEN Luc', 'mc', 'paid', { importKey: null, date: Date.parse('2026-11-03T11:00:00Z'), lineItems: [{ description: 'ENTRETIEN 14 Octobre' }] }));
    await app.remote('mac_docs/4', doc('MANUEL Paul', 'md', 'sent', { importKey: null }));
    await app.remote('mac_docs/5', doc('PHOTO Client', 'mp', 'sent', { organizationId: 'photo' }));
    await app.page.waitForFunction(() => Object.keys(window.__T.S.mac_docs).length === 5 && window.__T.S.lines.ld);
    const go = m => app.page.evaluate(x => { window.__T.UI.tab = 'facturation'; window.__T.UI.billMonth = x; window.__T.render(); }, m);
    const badges = () => app.page.$$eval('.bclient', l => Object.fromEntries(l.map(x => [x.querySelector('strong').textContent, x.querySelector('.badge').textContent])));
    await go('2026-11');
    assert.deepEqual(await badges(), { 'M. RIEN Luc': 'À facturer', 'M. ENVOYE Jean': 'Envoyée', 'M. MANUEL Paul': 'Envoyée', 'Mme PAYEE Anne': 'Brouillon' });
    assert.equal(await app.page.locator('#mac-inv').count(), 0, 'ni octobre, ni l’autre entreprise');
    await app.page.click('[data-action=bill-toggle][data-id=a]');
    assert.match(await app.page.locator('.bdetail').innerText(), /90,00\s€[\s\S]*montant diffère/);
    assert.equal(await app.page.locator('[data-action=bill-invoiced]').count(), 0);
    // Payée sur le Mac : visible en direct
    await app.remote('mac_docs/2', doc('PAYEE Anne', 'mb', 'paid', { paidAt: Date.parse('2026-12-05T11:00:00Z') }));
    await app.page.waitForFunction(() => /Payée/.test(document.getElementById('view').innerText));
    assert.match(await app.page.locator('#view').innerText(), /70,00\s€ payés · 160,00\s€ en attente/);
    await app.page.click('[data-action=bill-toggle][data-id=b]');
    assert.match(await app.page.locator('#view').innerText(), /payée le/);
    // Mois sans passage dans Tournée : les factures du Mac sont listées quand même
    await go('2026-10');
    assert.match(await app.page.locator('#mac-inv').innerText(), /RIEN Luc[\s\S]*Payée/);
    noErrors(app);
    if (process.env.SHOT) { await go('2026-11'); await app.page.screenshot({ path: process.env.SHOT }); }
    await app.close();
  });
});

describe('notifications de paiement', () => {
  test('activer, tester, désactiver depuis Réglages', async () => {
    const calls = [];
    const app = await openApp({ routes: { 'https://tournee-connecteur.bilalakrout12.workers.dev/push': async route => { const b = JSON.parse(route.request().postData()); calls.push(b); await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(b.action === 'key' ? { key: 'BA' + 'A'.repeat(85) } : { ok: true, sent: 1 }) }); } } });
    await app.page.evaluate(() => {
      let sub = null; const buf = n => new Uint8Array(n).buffer;
      const pushManager = { getSubscription: async () => sub, subscribe: async o => (sub = { endpoint: 'https://web.push.apple.com/abc', options: o, getKey: k => buf(k === 'auth' ? 16 : 65), unsubscribe: async () => { sub = null; } }) };
      Object.defineProperty(navigator.serviceWorker, 'ready', { value: Promise.resolve({ pushManager }) });
      let perm = 'default';
      Object.defineProperty(Notification, 'permission', { get: () => perm });
      Notification.requestPermission = async () => (perm = 'granted');
    });
    await app.page.evaluate(() => { window.__T.UI.tab = 'reglages'; window.__T.render(); });
    await app.page.click('[data-action=push-on]');
    await app.page.click('[data-action=push-test]');
    await app.page.waitForFunction(() => /Test envoyé/.test(document.body.innerText));
    assert.deepEqual(calls.map(c => c.action), ['key', 'subscribe', 'test']);
    assert.equal(Buffer.from(calls[1].subscription.p256dh, 'base64url').length, 65);
    await app.page.selectOption('[name=day-msg]', '06:30');
    await app.page.waitForFunction(() => window.__T.settings().dayMsg === '06:30');
    await app.page.click('[data-action=push-day]');
    await app.page.waitForFunction(() => /Message envoyé/.test(document.body.innerText));
    assert.equal(await app.page.inputValue('[name=day-msg]'), '06:30');
    await app.page.click('[data-action=push-off]');
    await app.page.waitForSelector('[data-action=push-on]');
    assert.equal(calls.at(-1).endpoint, 'https://web.push.apple.com/abc');
    noErrors(app);
    await app.close();
  });
});

describe('modes de facturation', () => {
  test('comptant : cumul tous mois, rappel au passage, Encaissé ; trimestriel groupé ; réglage sur la fiche', async () => {
    const app = await openApp();
    const m = await app.T(T => T.today().slice(0, 7));
    const prev = await app.T(T => { const [y, mo] = T.today().split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; });
    const pool = (name, billing) => ({ active: true, name, address: 'Gassin', volume: 50, filtration: 'sable', treatment: 'chlore', freqByMonth: Array(12).fill(1), price: 70, duration: 40, createdAt: 1, ...(billing ? { billing } : {}) });
    await app.remote('pools/tx', pool('M. TAXIL Jean', 'comptant'));
    await app.remote('pools/ho', pool('Mme HOET Anne', 'trimestrielle'));
    await app.remote('pools/mn', pool('M. MENSUEL Paul'));
    const line = (poolId, month, day) => ({ poolId, month, date: `${month}-${day}`, kind: 'passage', source: 'visite', label: 'Entretien', qty: 1, unit: '', unitPrice: 70 });
    await app.remote('lines/tx1', line('tx', prev, '10'));
    await app.remote('lines/tx2', line('tx', m, '02'));
    await app.remote('lines/ho1', line('ho', m, '03'));
    await app.remote('lines/mn1', line('mn', m, '04'));
    await app.page.waitForFunction(() => window.__T.S.lines.mn1 && window.__T.S.pools.tx);
    // Rappel en validant le passage de M. Taxil
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('text=M. TAXIL Jean');
    await app.page.click('[data-action=pool-visit]');
    assert.match(await app.page.locator('#cash-due').innerText(), /te doit 140,00/);
    await app.page.keyboard.press('Escape');
    await app.page.waitForTimeout(400);
    // Onglet Facturation : trois blocs
    await app.page.click('.tabs [data-tab=facturation]');
    const view = () => app.page.locator('#view').innerText();
    const quarterEnd = +m.slice(5) % 3 === 0;
    const txt = await view();
    assert.match(txt, /À ENCAISSER · COMPTANT[\s\S]*M\. TAXIL Jean[\s\S]*140,00/i);
    assert.match(txt, quarterEnd ? /À FACTURER[\s\S]*Mme HOET Anne[\s\S]*À ENCAISSER/i : /EN COURS · TRIMESTRIEL[\s\S]*Mme HOET Anne/i);
    assert.match(txt, /À FACTURER[\s\S]*M\. MENSUEL Paul[\s\S]*À ENCAISSER/i);
    // Encaissé : confirmation, puis plus rien à encaisser
    await app.page.click('[data-action=bill-toggle][data-id=tx]');
    await app.page.click('[data-action=bill-cash]');
    await app.page.click('[data-action=bill-cash]');
    await app.page.waitForFunction(() => window.__T.S.lines.tx1.cashAt && window.__T.S.lines.tx2.cashAt);
    await app.page.waitForFunction(() => !/TAXIL/.test(document.getElementById('view').innerText));
    // Une nouvelle ligne après l’encaissement repart de zéro
    await app.remote('lines/tx3', line('tx', m, '20'));
    await app.page.waitForFunction(() => /TAXIL[\s\S]*70,00/.test(document.getElementById('view').innerText));
    // Réglage sur la fiche : forfait
    await app.T(T => T.UI.poolId = 'mn');
    await app.page.click('.tabs [data-tab=piscines]');
    await app.page.click('text=M. MENSUEL Paul');
    await app.page.click('[data-action=edit-pool]');
    assert.equal(await app.page.locator('#forfait-box').isHidden(), true);
    await app.page.selectOption('.sheet [name=billing]', 'forfait');
    assert.equal(await app.page.locator('#forfait-box').isHidden(), false);
    await app.page.fill('.sheet [name=forfaitStart]', m);
    await app.page.fill('.sheet [name=forfaitPlanned]', '26');
    await app.page.click('.sheet [data-v=save]');
    await app.page.waitForFunction(() => window.__T.S.pools.mn.billing === 'forfait');
    assert.equal(await app.T(T => T.S.pools.mn.forfaitPlanned), 26);
    await app.page.click('.tabs [data-tab=facturation]');
    assert.match(await view(), /M\. MENSUEL Paul[\s\S]*1 inclus au forfait · forfait 1\/26 passages[\s\S]*Inclus/);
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
