// Connecteur Cloudflare (cloud/worker.js) : OAuth, outils MCP, PDF, trajets, e-mails.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { startBackend, UID, PASSWORD, TINY_JPEG } from '../support/fake-backend.mjs';

const worker = (await import('../../cloud/worker.js')).default;
let B, env, ACCESS = '';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const W = (path, init) => worker.fetch(new Request('https://w.dev' + path, init), env);
const form = body => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
const rpc = async (method, params, { notif = false, token = ACCESS } = {}) => {
  const r = await W('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(notif ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: 1, method, params }) });
  return r.status === 202 ? null : r.json();
};
const tool = async (name, args = {}) => (await rpc('tools/call', { name, arguments: args })).result;
const ok = r => { assert.ok(!r.isError, r.content && r.content[0] && r.content[0].text); return r.structuredContent; };
const refused = r => { assert.equal(r.isError, true); return r.content[0].text; };

before(async () => {
  B = await startBackend();
  env = B.env;
  B.seed('mac/org', {
    organizationId: 'o1', name: 'Aqua Test', address: '1 rue du Port\n83990 Saint-Tropez', email: 'contact@exemple.fr', phone: '06 00 00 00 00',
    website: 'exemple.fr', currency: 'EUR', logoJpeg: { b64: TINY_JPEG, w: 2, h: 2 }, quoteNumberFormat: 'DEV-{year}-{number}', quoteNumberCounter: 12,
    texts: { activity: 'Pisciniste', legalMentions: 'TVA non applicable, art. 293 B du CGI.' },
    messages: { quoteSubject: 'Devis {numero} – {entreprise}', quoteBody: 'Bonjour {civilite} {nom},\n\nVoici votre devis n° {numero}.', signature: 'Signature test' },
  });
  B.seed('mac/services', { list: [{ id: 's1', name: 'Entretien complet', description: 'Entretien complet\nAspiration du bassin', price: 70, unit: 'passage' }] });
  B.seed('mac/clients', { list: [{ id: 'c1', name: 'DURAND Paul', civility: 'M.', address: 'Chemin des Pins\n83990 Saint-Tropez', email: 'durand@exemple.fr' }] });
  B.seed('pools/p1', { name: 'M. MARTIN Luc', address: 'Gassin', email: 'martin@exemple.fr' });
});
after(() => B.close());

describe('connexion OAuth', () => {
  let reg, verifier, code, tokens;
  test('sans jeton : 401 avec l’adresse des métadonnées', async () => {
    const r = await W('/mcp', { method: 'POST', body: '{}' });
    assert.equal(r.status, 401);
    assert.match(r.headers.get('www-authenticate'), /resource_metadata=/);
    const meta = await (await W('/.well-known/oauth-protected-resource')).json();
    assert.deepEqual(meta.authorization_servers, ['https://w.dev']);
  });
  test('enregistrement : adresses de retour en https uniquement', async () => {
    const bad = await W('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.com/cb'] }) });
    assert.equal(bad.status, 400);
    reg = await (await W('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT] }) })).json();
    assert.ok(reg.client_id);
  });
  const params = () => {
    verifier = verifier || randomBytes(32).toString('base64url');
    return { response_type: 'code', client_id: reg.client_id, redirect_uri: REDIRECT, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 'xyz' };
  };
  test('page de connexion, mauvais mot de passe, autre compte', async () => {
    const page = await W('/authorize?' + new URLSearchParams(params()));
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Autoriser Claude/);
    const wrong = await W('/authorize', form({ ...params(), email: 'owner@ex.fr', password: 'faux' }));
    assert.equal(wrong.status, 401);
    assert.match(await wrong.text(), /mot de passe incorrect/);
    const other = await W('/authorize', form({ ...params(), email: 'x@ex.fr', password: PASSWORD }));
    assert.equal(other.status, 401);
    assert.match(await other.text(), /n’a pas accès/);
    const noPkce = await W('/authorize?' + new URLSearchParams({ ...params(), code_challenge_method: 'plain' }));
    assert.equal(noPkce.status, 400);
    const wrongRedirect = await W('/authorize?' + new URLSearchParams({ ...params(), redirect_uri: 'https://evil.com/cb' }));
    assert.equal(wrongRedirect.status, 400);
  });
  test('code → jeton, avec PKCE ; rafraîchissement', async () => {
    const r = await W('/authorize', { ...form({ ...params(), email: 'owner@ex.fr', password: PASSWORD }), redirect: 'manual' });
    assert.equal(r.status, 302);
    const loc = new URL(r.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, REDIRECT);
    assert.equal(loc.searchParams.get('state'), 'xyz');
    code = loc.searchParams.get('code');
    const badPkce = await W('/token', form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: reg.client_id, code_verifier: 'faux' }));
    assert.equal(badPkce.status, 400);
    tokens = await (await W('/token', form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: reg.client_id, code_verifier: verifier }))).json();
    assert.ok(tokens.access_token && tokens.refresh_token);
    assert.equal(tokens.expires_in, 86400);
    const ref = await (await W('/token', form({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token }))).json();
    assert.ok(ref.access_token);
    const swapped = await W('/token', form({ grant_type: 'refresh_token', refresh_token: tokens.access_token }));
    assert.equal(swapped.status, 400);
    ACCESS = tokens.access_token;
  });
  test('jetons falsifiés et ancienne adresse refusés', async () => {
    const [body] = ACCESS.split('.');
    const forged = await W('/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + body + '.AAAA' }, body: '{}' });
    assert.equal(forged.status, 401);
    assert.equal((await W('/mcp/' + env.MCP_TOKEN, { method: 'POST', body: '{}' })).status, 410);
  });
});

describe('protocole MCP', () => {
  test('initialize, notification, liste des outils', async () => {
    assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'tournee');
    assert.equal(await rpc('notifications/initialized', {}, { notif: true }), null);
    const names = (await rpc('tools/list', {})).result.tools.map(t => t.name);
    for (const n of ['chercher_clients', 'lister_prestations', 'creer_devis', 'envoyer_devis_email', 'lister_devis', 'marquer_devis_envoye', 'decrire_donnees', 'lister', 'lire', 'creer', 'modifier', 'supprimer']) assert.ok(names.includes(n), n);
  });
  test('méthode inconnue → erreur JSON-RPC', async () => {
    const r = await rpc('inexistant', {});
    assert.equal(r.error.code, -32601);
  });
});

describe('devis', () => {
  let quote;
  test('chercher clients et prestations', async () => {
    const c = ok(await tool('chercher_clients', { recherche: 'saint tropez' }));
    assert.deepEqual(c.clients.map(x => x.source), ['Tournée Mac']);
    assert.equal(B.state.jwtValid, true, 'le jeton du compte de service est bien signé');
    assert.equal(ok(await tool('lister_prestations')).prestations[0].nom, 'Entretien complet');
  });
  test('chercher clients : la fiche rattachée n’apparaît pas en double', async () => {
    const before = ok(await tool('chercher_clients', { recherche: 'martin' })).clients;
    assert.deepEqual(before.map(x => [x.source, x.id_mac]), [['fiche iPhone', null]]);
    B.seed('pools/p1', { name: 'M. MARTIN Luc', address: 'Gassin', email: 'martin@exemple.fr', macId: 'c1' });
    const all = ok(await tool('chercher_clients', {})).clients;
    assert.deepEqual(all.filter(x => (x.fiches_iphone || []).includes('p1')).map(x => x.id_mac), ['c1']);
    B.seed('pools/p1', { name: 'M. MARTIN Luc', address: 'Gassin', email: 'martin@exemple.fr' });
  });
  test('création : numéro, nom normalisé, période sans année, PDF signé', async () => {
    quote = ok(await tool('creer_devis', {
      client: { id_mac: 'c1' }, id_prestation: 's1', prestation: 'Entretien complet', inclus: ['Aspiration du bassin'], prix_par_passage: 70,
      planning: [{ debut: '2027-05', fin: '2027-09', frequence: 'weekly' }, { debut: '10', fin: '3', frequence: 'monthly' }], date: '2026-12-12',
    }));
    assert.equal(quote.numero, 'DEV-2026-13');
    assert.equal(quote.email_client, 'durand@exemple.fr');
    assert.match(quote.message, /^Bonjour M\. DURAND Paul,/);
    const saved = B.read('quotes/' + quote.id);
    assert.deepEqual(saved.details.schedule.map(r => r.period), [['2000-05', '2000-09'], ['2000-10', '2001-03']]);
    const pdf = await worker.fetch(new Request(quote.lien_pdf), env);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    const forged = await worker.fetch(new Request(quote.lien_pdf.replace(/sig=../, 'sig=00')), env);
    assert.equal(forged.status, 403);
  });
  test('nouveau client, prix manquant refusé, liste, marqué envoyé', async () => {
    const n = ok(await tool('creer_devis', { client: { nom: 'Mme Nouvelle Anne', email: 'n@ex.fr' }, prestation: 'Remise en route', prix_par_passage: 180 }));
    assert.equal(n.email_client, 'n@ex.fr');
    assert.match(refused(await tool('creer_devis', { client: { nom: 'Z' }, prestation: 'x' })), /Prix par passage invalide/);
    const list = ok(await tool('lister_devis')).devis;
    assert.ok(list.length >= 2);
    assert.equal(ok(await tool('marquer_devis_envoye', { id: quote.id })).envoye, true);
  });
  test('envoi par e-mail : PDF joint, signature, copie, devis marqué envoyé', async () => {
    const before = B.state.smtp.length;
    const r = ok(await tool('envoyer_devis_email', { id: quote.id }));
    assert.deepEqual(r.a, ['durand@exemple.fr']);
    const mail = B.state.smtp[before];
    assert.ok(mail.cmds.includes('RCPT TO:<durand@exemple.fr>'));
    assert.ok(mail.cmds.includes('RCPT TO:<copie@exemple.fr>'));
    assert.match(mail.data, /filename="Devis DEV-2026-13\.pdf"/);
    assert.ok(B.read('quotes/' + quote.id).sentAt);
  });
});

describe('contrôle complet des données', () => {
  before(() => {
    B.seed('mac_docs/f1', { kind: 'invoice', number: 'F-12', state: 'sent', clientId: 'c1', lineItems: [{ description: 'Passage', quantity: 4, unitPrice: 7000 }], total: 28000, organizationId: 'o1', by: 'mac', updatedAt: '2026-12-12T08:00:00Z' });
    B.seed('lines/l1', { poolId: 'p1', month: '2026-12', date: '2026-12-03', kind: 'passage', label: 'Entretien', qty: 1, unitPrice: 70 });
  });
  test('décrire et lister', async () => {
    assert.ok(Object.keys(ok(await tool('decrire_donnees')).collections).includes('factures_devis'));
    assert.equal(ok(await tool('lister', { collection: 'lignes', depuis: '2026-12-01' })).nombre, 1);
  });
  test('créer une fiche et un client : noms normalisés, auteur « claude »', async () => {
    const f = ok(await tool('creer', { collection: 'fiches', donnees: { name: 'jean-pierre MARTIN', price: 75 } }));
    assert.equal(f.cree.name, 'MARTIN Jean-Pierre');
    const c = ok(await tool('creer', { collection: 'clients', donnees: { name: 'Martin Jean-Pierre', civility: 'Monsieur' } }));
    assert.equal(c.cree.civility, 'M.');
    assert.equal(c.cree.by, 'claude');
    const inv = ok(await tool('creer', { collection: 'factures_devis', donnees: { kind: 'invoice', clientId: c.id, date: '2026-12-31', lineItems: [{ description: 'x', quantity: 1, unitPrice: 100 }], number: 'PIRATE' } }));
    assert.equal(inv.cree.state, 'draft');
    assert.equal(inv.cree.number, undefined, 'le Mac seul numérote les factures');
    assert.equal(ok(await tool('supprimer', { collection: 'fiches', id: f.id })).archive, true);
  });
  test('facture émise : seul l’état change, suppression interdite', async () => {
    assert.match(refused(await tool('modifier', { collection: 'factures_devis', id: 'f1', champs: { lineItems: [] } })), /seul l’état peut changer/);
    assert.deepEqual(ok(await tool('modifier', { collection: 'factures_devis', id: 'f1', champs: { state: 'paid' } })).modifie, ['state']);
    assert.match(refused(await tool('supprimer', { collection: 'factures_devis', id: 'f1' })), /suppression interdite/);
  });
  test('lignes : modification et suppression', async () => {
    assert.deepEqual(ok(await tool('modifier', { collection: 'lignes', id: 'l1', champs: { qty: 2 } })).modifie, ['qty']);
    assert.equal(ok(await tool('supprimer', { collection: 'lignes', id: 'l1' })).supprime, true);
    assert.equal(B.docs.has('lines/l1'), false);
  });
});

describe('trajets (/route)', () => {
  const route = (token, body) => W('/route', { method: 'POST', headers: { Authorization: 'Bearer ' + token, Origin: 'https://bilalakrout12.github.io', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  test('propriétaire et membres seulement', async () => {
    assert.equal((await route('nope', { legs: [] })).status, 401);
    assert.equal((await route('id-stranger', { legs: [] })).status, 401);
    assert.equal((await route('id-member', { legs: [] })).status, 200);
  });
  test('temps réel, coordonnées invalides, cache', async () => {
    const r = await route('id-owner', { legs: [{ a: [43.27, 6.54], b: [43.3, 6.6] }, { a: [999, 0], b: [43, 6] }] });
    assert.equal(r.headers.get('access-control-allow-origin'), 'https://bilalakrout12.github.io');
    const j = await r.json();
    assert.equal(j.legs[0].min, 15);
    assert.equal(j.legs[0].delay, 2);
    assert.match(j.legs[1].error, /invalides/);
    const calls = B.state.tomtom;
    await route('id-owner', { legs: [{ a: [43.27, 6.54], b: [43.3, 6.6] }] });
    assert.equal(B.state.tomtom, calls, 'le même trajet est servi depuis le cache');
  });
});

describe('e-mails (/send)', () => {
  const send = (token, body) => W('/send', { method: 'POST', headers: { Authorization: 'Bearer ' + token, Origin: 'tauri://localhost', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const pdf = Buffer.from('%PDF-1.4 test').toString('base64');
  test('réservé au propriétaire', async () => {
    assert.equal((await send('nope', {})).status, 401);
    assert.equal((await send('id-member', { to: ['a@b.fr'], subject: 's', text: 't' })).status, 401);
  });
  test('message complet : expéditeur, objet encodé, PDF, logo, signature, point protégé', async () => {
    const n = B.state.smtp.length;
    const r = await send('id-owner', { to: ['client@exemple.fr'], subject: 'Facture F-12 – été', text: 'Bonjour,\n.\nFin', attachments: [{ filename: 'Facture F-12.pdf', contentType: 'application/pdf', b64: pdf }] });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), 'tauri://localhost');
    const m = B.state.smtp[n];
    assert.deepEqual(m.cmds.slice(0, 5), ['EHLO tournee.app', 'AUTH smtp-user', 'MAIL FROM:<contact@exemple.fr>', 'RCPT TO:<client@exemple.fr>', 'RCPT TO:<copie@exemple.fr>']);
    assert.match(m.data, /From: Aqua Test <contact@exemple\.fr>/);
    assert.match(m.data, /Subject: =\?UTF-8\?B\?/);
    assert.doesNotMatch(m.data, /Content-ID:/, 'aucune image jointe : le logo vient du site, comme dans Gmail');
    assert.match(m.data, /filename="Facture F-12\.pdf"/);
    const html = Buffer.from(m.data.split('Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('--')[0].replace(/\r\n/g, ''), 'base64').toString();
    assert.match(html, /class="gmail_signature"/, 'signature Gmail');
    assert.match(html, /https:\/\/aquaprestigesttropez\.com\/logo\.png/);
    assert.match(html, /<div>Bonjour,<\/div><div>\.<\/div><div>Fin<\/div>/, 'une ligne par bloc, comme Gmail');
    assert.doesNotMatch(m.data, /\r\n\.\r\n/, 'une ligne « . » est doublée pour ne pas couper le message');
    const text = m.data.split('Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('--')[0].replace(/\r\n/g, '');
    assert.match(Buffer.from(text, 'base64').toString(), /Fin\n\n\[image: Aqua Prestige Saint-Tropez\][\s\S]*Instagram\n<https:\/\/www\.instagram\.com\/aquaprestigesttropez\/>$/);
    const log = [...B.docs.keys()].filter(k => k.startsWith('mail_log/'));
    assert.ok(log.length >= 1);
  });
  test('adresse invalide et mauvais identifiants SMTP', async () => {
    const bad = await send('id-owner', { to: ['pas-une-adresse'], subject: 's', text: 't' });
    assert.equal(bad.status, 502);
    assert.match((await bad.json()).message, /Adresse e-mail invalide/);
    const saved = env.SMTP_PASS;
    env.SMTP_PASS = 'faux';
    const r = await send('id-owner', { to: ['a@b.fr'], subject: 's', text: 't' });
    env.SMTP_PASS = saved;
    assert.equal(r.status, 502);
    assert.match((await r.json()).message, /SMTP 535/);
  });
  test('sans identifiants : envoi désactivé proprement', async () => {
    const saved = env.SMTP_PASS;
    delete env.SMTP_PASS;
    const r = await send('id-owner', { to: ['a@b.fr'], subject: 's', text: 't' });
    env.SMTP_PASS = saved;
    assert.match((await r.json()).message, /non activé/);
  });
});

test('le propriétaire attendu par le test est bien celui configuré', () => assert.equal(env.USER_UID, UID));

describe('banque en lecture seule (/bank)', () => {
  const bank = async (body, token = 'id-owner') => { const r = await W('/bank', { method: 'POST', headers: { Authorization: 'Bearer ' + token, Origin: 'tauri://localhost', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, cors: r.headers.get('access-control-allow-origin'), ...(await r.json()) }; };
  const tx = (o = {}) => ({ status: 'BOOK', credit_debit_indicator: 'CRDT', transaction_amount: { currency: 'EUR', amount: '280.10' }, booking_date: '2027-06-05', debtor: { name: 'CRAUS DENIS' }, remittance_information: ['Facture  F-12', 'mai'], ...o });
  let state;
  test('réservé au propriétaire ; pré-requête CORS acceptée', async () => {
    assert.equal((await bank({ action: 'status' }, 'id-member')).status, 401);
    assert.equal((await bank({ action: 'credits' }, 'nope')).status, 401);
    const o = await W('/bank', { method: 'OPTIONS', headers: { Origin: 'tauri://localhost' } });
    assert.equal(o.headers.get('access-control-allow-origin'), 'tauri://localhost');
  });
  test('sans clé : indiqué clairement', async () => {
    const saved = env; env = { ...env, EB_KEY: '' };
    try { assert.deepEqual([(await bank({ action: 'status' })).configured, (await bank({ action: 'banks' })).status], [false, 501]); } finally { env = saved; }
  });
  test('connexion : jeton signé, lecture des opérations seulement, retour protégé', async () => {
    assert.ok((await bank({ action: 'banks' })).banks.includes("Caisse d'Epargne Côte d'Azur"));
    assert.deepEqual([B.state.bank.jwt.head.kid, B.state.bank.jwt.claims.aud], ['app-1', 'api.enablebanking.com']);
    const c = await bank({ action: 'connect', bank: "Caisse d'Epargne Côte d'Azur" });
    assert.equal(c.url, 'https://banque.example/auth');
    const a = B.state.bank.auth;
    assert.deepEqual([a.psu_type, a.redirect_url, a.access.transactions, a.access.balances], ['personal', 'https://w.dev/bank/callback', true, false]);
    assert.ok(new Date(a.access.valid_until) < new Date(Date.now() + 180 * 864e5));
    state = a.state;
    assert.equal((await W('/bank/callback?code=bon&state=faux')).status, 400);
    assert.equal(B.read('bank/session'), undefined);
    assert.equal((await W('/bank/callback?error=access_denied&state=' + state)).status, 400);
    const okp = await W('/bank/callback?code=bon&state=' + state);
    assert.match(await okp.text(), /Banque reliée/);
    const s = await bank({ action: 'status' });
    assert.deepEqual([s.connected, s.accounts], [true, [{ name: 'Compte courant', last4: '0185' }]]);
    assert.ok(!JSON.stringify(B.read('bank/session')).includes('FR76'), 'IBAN jamais enregistré');
  });
  test('seuls les virements reçus sortent, toutes pages lues, identifiants stables', async () => {
    B.state.bank.pages = [[tx(), tx(), tx({ credit_debit_indicator: 'DBIT', remittance_information: ['LOYER'] })], [tx({ status: 'PDNG' }), tx({ transaction_amount: { currency: 'EUR', amount: '70' }, debtor: null, booking_date: '2027-06-09' })]];
    const r1 = await bank({ action: 'credits', since: '2020-01-01' }), r2 = await bank({ action: 'credits' });
    assert.deepEqual(r1.credits.map(x => [x.date, x.amount, x.from, x.text]), [['2027-06-09', 7000, '', 'Facture F-12 mai'], ['2027-06-05', 28010, 'CRAUS DENIS', 'Facture F-12 mai'], ['2027-06-05', 28010, 'CRAUS DENIS', 'Facture F-12 mai']]);
    assert.equal(new Set(r1.credits.map(x => x.id)).size, 3);
    assert.deepEqual(r1.credits, r2.credits);
    assert.ok(!JSON.stringify(r1).includes('LOYER'));
    assert.ok((Date.now() - new Date(B.state.bank.from)) / 864e5 < 90.5, 'jamais plus de 90 jours');
  });
  test('autorisation expirée, limite de lectures, déconnexion', async () => {
    B.state.bank.fail = [401, 'EXPIRED_SESSION'];
    assert.equal((await bank({ action: 'credits' })).error, 'expired');
    B.state.bank.fail = [429, 'ASPSP_RATE_LIMIT_EXCEEDED'];
    assert.equal((await bank({ action: 'credits' })).error, 'rate');
    B.state.bank.fail = null;
    await bank({ action: 'disconnect' });
    assert.deepEqual(B.state.bank.closed, ['s1']);
    assert.equal((await bank({ action: 'status' })).connected, false);
    assert.equal((await bank({ action: 'credits' })).error, 'disconnected');
  });
});

describe('notifications de paiement (/push et lecture automatique)', () => {
  // Faux iPhone : clés de l'appareil, et déchiffrement écrit à part (RFC 8291) pour vérifier celui du serveur
  const dev = createECDH('prime256v1'); dev.generateKeys(); const auth = randomBytes(16);
  const post = async (path, body, token = 'id-owner', extra = {}) => { const r = await W(path, { method: 'POST', headers: { Authorization: 'Bearer ' + token, Origin: 'https://bilalakrout12.github.io', 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  const mac = (k, d) => createHmac('sha256', k).update(d).digest();
  const open = m => {
    const b = m.body, salt = b.subarray(0, 16), pub = b.subarray(21, 86), ct = b.subarray(86);
    const ikm = mac(mac(auth, dev.computeSecret(pub)), Buffer.concat([Buffer.from('WebPush: info\0'), dev.getPublicKey(), pub, Buffer.from([1])]));
    const prk = mac(salt, ikm), d = createDecipheriv('aes-128-gcm', mac(prk, 'Content-Encoding: aes128gcm\0\x01').subarray(0, 16), mac(prk, 'Content-Encoding: nonce\0\x01').subarray(0, 12));
    d.setAuthTag(ct.subarray(-16)); const t = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]);
    assert.equal(t.at(-1), 2); return JSON.parse(t.subarray(0, -1));
  };
  const cron = async () => { let p; await worker.scheduled({}, env, { waitUntil: x => { p = x; } }); await p; };
  const tx = (amount, name, date = new Date().toISOString().slice(0, 10)) => ({ status: 'BOOK', credit_debit_indicator: 'CRDT', transaction_amount: { currency: 'EUR', amount }, booking_date: date, debtor: { name }, remittance_information: ['VIR SEPA'] });
  const sub = path => ({ endpoint: env.PUSH_TEST_ORIGIN + path, p256dh: dev.getPublicKey().toString('base64url'), auth: auth.toString('base64url') });
  const take = () => B.state.push.splice(0);

  test('réservé au propriétaire ; adresse d’envoi inconnue refusée', async () => {
    assert.equal((await post('/push', { action: 'test' }, 'id-member')).status, 401);
    assert.equal((await post('/push', { action: 'subscribe', subscription: { ...sub('/push/a'), endpoint: 'https://pirate.example/x' } })).status, 502);
    assert.equal((await post('/push', { action: 'test' })).sent, 0);
  });
  test('test : contenu chiffré pour l’appareil, signature VAPID valide', async () => {
    const { key } = await post('/push', { action: 'key' });
    assert.equal((await post('/push', { action: 'key' })).key, key, 'clé stable');
    await post('/push', { action: 'subscribe', subscription: sub('/push/a') });
    assert.equal((await post('/push', { action: 'test' })).sent, 1);
    const [m] = take();
    assert.match(open(m).title, /reçus/);
    const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(m.headers.authorization), [h, c, s] = t.split('.');
    assert.equal(k, key);
    const raw = Buffer.from(key, 'base64url'), jwk = { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') };
    assert.ok(verify('sha256', Buffer.from(h + '.' + c), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
    const claims = JSON.parse(Buffer.from(c, 'base64url'));
    assert.deepEqual([claims.aud, claims.sub], [env.PUSH_TEST_ORIGIN, 'mailto:contact@exemple.fr']);
  });
  test('lecture automatique : rien au premier passage, puis une notification par nouveau virement', async () => {
    await cron(); // banque déconnectée : silencieux
    assert.equal(take().length, 0);
    const { url } = await post('/bank', { action: 'connect', bank: "Caisse d'Epargne Côte d'Azur" }); assert.ok(url);
    await W('/bank/callback?code=bon&state=' + B.state.bank.auth.state);
    B.state.bank.pages = [[tx('70', 'ANCIEN')]];
    await cron();
    assert.equal(take().length, 0, 'virements déjà présents');
    B.seed('bank_payers/r1', { words: 'durand', clientId: 'c1', clientName: 'x' });
    B.seed('bank_payers/r2', { words: 'maman', clientId: null, ignore: true });
    B.state.bank.pages = [[tx('70', 'ANCIEN'), tx('1280.5', 'M PAUL DURAND'), tx('50', 'MAMAN'), tx('99', 'SCI BLEUE')]];
    await cron();
    assert.deepEqual(take().map(open).map(x => [x.title, x.body]).sort(), [['1 280,50 € reçus', 'M. DURAND Paul'], ['99,00 € reçus', 'SCI BLEUE · à attribuer à un client']]);
    await cron();
    assert.equal(take().length, 0, 'jamais deux fois');
  });
  test('reconnexion de la banque : pas de doublon ; rafale regroupée', async () => {
    await post('/bank', { action: 'connect', bank: "Caisse d'Epargne Côte d'Azur" });
    await W('/bank/callback?code=bon&state=' + B.state.bank.auth.state);
    await cron();
    assert.equal(take().length, 0);
    B.state.bank.pages = [Array.from({ length: 7 }, (_, i) => tx('10', 'CLIENT ' + i))];
    await cron();
    assert.deepEqual(take().map(open).map(x => [x.title, x.body]), [['7 virements reçus', '70,00 € au total']]);
  });
  test('utilisateur présent : adresse transmise à la banque ; absente en lecture automatique', async () => {
    await post('/bank', { action: 'credits' }, 'id-owner', { 'cf-connecting-ip': '1.2.3.4', 'user-agent': 'Tournee' });
    assert.equal(B.state.bank.psu, '1.2.3.4');
    await cron();
    assert.equal(B.state.bank.psu, undefined);
  });
  test('autorisation expirée : prévenu une seule fois ; appareil disparu oublié', async () => {
    B.state.bank.fail = [401, 'EXPIRED_SESSION'];
    await cron(); await cron();
    assert.deepEqual(take().map(m => open(m).title), ['Banque déconnectée']);
    B.state.bank.fail = null;
    await post('/push', { action: 'unsubscribe', endpoint: sub('/push/a').endpoint });
    await post('/push', { action: 'subscribe', subscription: sub('/push/gone') });
    assert.equal((await post('/push', { action: 'test' })).sent, 0);
    take(); await post('/push', { action: 'test' });
    assert.equal(take().length, 0);
  });

  test('message du matin : à l’heure de Paris, une fois par jour, avec le trafic réel', async () => {
    await post('/push', { action: 'subscribe', subscription: sub('/push/a') });
    const at = async iso => { let p; await worker.scheduled({ cron: '*/15 4-9 * * *', scheduledTime: Date.parse(iso) }, env, { waitUntil: x => { p = x; } }); await p; return take().map(open).map(x => [x.title, x.body]); };
    B.seed('pools/a', { name: 'A', gps: { lat: 43.27, lng: 6.58 }, duration: 45 });
    const stop = (id, o) => B.seed('stops/' + id, { poolId: 'a', date: '2027-01-12', type: 'entretien', status: 'prevu', order: 1, ...o });
    B.seed('settings/main', { startGps: { lat: 43.25, lng: 6.53 } });
    assert.deepEqual(await at('2027-01-12T06:30:00Z'), [], 'jour sans passage : rien');
    stop('s1'); stop('s2', { order: 2 }); stop('s3', { order: 3, type: 'ponctuel', duration: 60 });
    assert.deepEqual(await at('2027-01-12T06:15:00Z'), [], '7 h 15 : trop tôt');
    // TomTom simulé : 15 min par trajet, + 3 min par arrêt : 540 + 3×18 + 45 + 45 + 60 + 15 = 759
    assert.deepEqual(await at('2027-01-12T06:30:00Z'), [['2 entretiens et 1 intervention aujourd’hui', 'Départ 9 h, fin prévue vers 12 h 39']]);
    assert.deepEqual(await at('2027-01-12T06:45:00Z'), [], 'une seule fois');
    // Été : 7 h 30 à Paris = 5 h 30 UTC ; départ réglé à 7 h : prévenu à 6 h 30
    stop('e1', { date: '2027-07-06' }); stop('e2', { date: '2027-07-07' }); stop('e3', { date: '2027-07-08', status: 'fait' });
    B.seed('settings/main', { startGps: null, dayStart: { '2027-07-07': '07:00' } });
    assert.deepEqual(await at('2027-07-06T05:15:00Z'), []);
    assert.deepEqual(await at('2027-07-06T05:30:00Z'), [['1 entretien aujourd’hui', 'Départ 9 h, fin prévue vers 9 h 45']]);
    assert.deepEqual(await at('2027-07-07T04:30:00Z'), [['1 entretien aujourd’hui', 'Départ 7 h, fin prévue vers 7 h 45']]);
    assert.deepEqual(await at('2027-07-08T05:30:00Z'), [], 'tournée déjà commencée');
    B.seed('settings/main', { dayMsg: 'off' });
    stop('e4', { date: '2027-07-09' });
    assert.deepEqual(await at('2027-07-09T05:30:00Z'), []);
    assert.equal((await post('/push', { action: 'day' })).empty, true);
  });
});
