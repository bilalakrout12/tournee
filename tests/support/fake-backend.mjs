// Faux services pour tester le connecteur sans réseau :
// jeton Google (compte de service), Identity Toolkit (connexion), Firestore REST, TomTom et SMTP.
import http from 'node:http';
import net from 'node:net';
import { generateKeyPairSync, createVerify, createPublicKey } from 'node:crypto';

export const UID = 'owner-uid';
export const PROJECT = 'tournee-test';
export const PASSWORD = 'bon-mot-de-passe';
export const SMTP_PASS = 'smtp-secret';

/** Valeur JS → valeur Firestore REST */
export const toFs = v => v === null || v === undefined ? { nullValue: null }
  : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(toFs) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } };

/** Valeur Firestore REST → valeur JS */
export const fromFs = f => 'nullValue' in f ? null : 'booleanValue' in f ? f.booleanValue
  : 'integerValue' in f ? Number(f.integerValue) : 'doubleValue' in f ? f.doubleValue : 'stringValue' in f ? f.stringValue
  : 'arrayValue' in f ? (f.arrayValue.values || []).map(fromFs)
  : Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)]));

// Petit JPEG valide (2 × 2 pixels), pour le logo des PDF
export const TINY_JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDwSiiivQPOP//Z';

export async function startBackend() {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const docs = new Map(); // chemin relatif à users/<uid>/ → champs Firestore
  const state = { push: [], jwtValid: null, smtp: [], tomtom: 0, bank: { jwt: null, auth: null, closed: [], fail: null, pages: [] } };
  const pref = `/v1/projects/${PROJECT}/databases/(default)/documents/users/${UID}/`;

  const srv = http.createServer(async (req, res) => {
    const raw = []; for await (const c of req) raw.push(c); const body = Buffer.concat(raw).toString();
    const u = new URL(req.url, 'http://x');
    const send = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
    if (u.pathname === '/token') {
      const a = new URLSearchParams(body).get('assertion') || '';
      const [h, c, s] = a.split('.');
      const v = createVerify('RSA-SHA256'); v.update(`${h}.${c}`);
      state.jwtValid = v.verify(createPublicKey(pem), Buffer.from(s || '', 'base64url'));
      return send(200, { access_token: 'tok', expires_in: 3600 });
    }
    if (u.pathname === '/v1/accounts:signInWithPassword') {
      const b = JSON.parse(body);
      if (b.password !== PASSWORD) return send(400, { error: { message: 'INVALID_PASSWORD' } });
      return send(200, { localId: b.email === 'owner@ex.fr' ? UID : 'other-uid', idToken: 'idt' });
    }
    if (u.pathname === '/v1/accounts:lookup') {
      const t = JSON.parse(body).idToken;
      return send(200, t === 'id-owner' ? { users: [{ localId: UID }] } : t === 'id-member' ? { users: [{ localId: 'member-uid' }] } : t === 'id-stranger' ? { users: [{ localId: 'stranger' }] } : {});
    }
    if (u.pathname.startsWith('/push/')) { // service de notifications (Apple, Google…)
      state.push.push({ path: u.pathname, headers: req.headers, body: Buffer.concat(raw) });
      res.statusCode = u.pathname === '/push/gone' ? 410 : 201; return res.end();
    }
    if (u.pathname.startsWith('/eb/')) { // Enable Banking
      const [h, c, s] = (req.headers.authorization || '').replace('Bearer ', '').split('.');
      const v = createVerify('RSA-SHA256'); v.update(`${h}.${c}`);
      const okSig = v.verify(createPublicKey(pem), Buffer.from(s || '', 'base64url'));
      state.bank.jwt = { ok: okSig, head: JSON.parse(Buffer.from(h, 'base64url')), claims: JSON.parse(Buffer.from(c, 'base64url')) };
      if (!okSig) return send(401, { error: 'UNAUTHORIZED' });
      if (state.bank.fail) return send(state.bank.fail[0], { error: state.bank.fail[1], message: state.bank.fail[1] });
      const p = u.pathname.slice(3);
      if (p === '/aspsps') return send(200, { aspsps: [{ name: 'Caisse d\'Epargne Côte d\'Azur', maximum_consent_validity: 15552000, required_psu_headers: ['Psu-Ip-Address'] }, { name: 'BNP Paribas' }] });
      if (p === '/auth') { state.bank.auth = JSON.parse(body); return send(200, { url: 'https://banque.example/auth' }); }
      if (p === '/sessions') return JSON.parse(body).code === 'bon' ? send(200, { session_id: 's' + (state.bank.n = (state.bank.n || 0) + 1), aspsp: { name: 'Caisse d\'Epargne Côte d\'Azur' }, access: { valid_until: new Date(Date.now() + 864e7).toISOString() }, accounts: [{ uid: 'acc1', name: 'Compte courant', account_id: { iban: 'FR7612345678901234567890185' }, currency: 'EUR' }] }) : send(400, { error: 'WRONG_CODE', message: 'code refusé' });
      if (p.startsWith('/sessions/') && req.method === 'DELETE') { state.bank.closed.push(p.slice(10)); return send(200, { message: 'OK' }); }
      if (p === '/accounts/acc1/transactions') { const i = +(u.searchParams.get('continuation_key') || 0); state.bank.from = u.searchParams.get('date_from'); state.bank.psu = req.headers['psu-ip-address']; return send(200, { transactions: state.bank.pages[i] || [], continuation_key: i + 1 < state.bank.pages.length ? String(i + 1) : null }); }
      return send(404, { error: 'NOT_FOUND' });
    }
    if (u.pathname.startsWith('/routing/')) {
      state.tomtom++;
      return send(200, { routes: [{ summary: { travelTimeInSeconds: 900, lengthInMeters: 12000, trafficDelayInSeconds: 120, noTrafficTravelTimeInSeconds: 780 } }] });
    }
    if (req.headers.authorization !== 'Bearer tok') return send(401, { error: { message: 'no token' } });
    const full = decodeURIComponent(u.pathname);
    if (full.startsWith(`/v1/projects/${PROJECT}/databases/(default)/documents/members/`)) {
      return full.endsWith('/member-uid') ? send(200, { name: full, fields: {} }) : send(404, {});
    }
    const path = full.slice(pref.length);
    if (req.method === 'GET') {
      if (docs.has(path)) return send(200, { name: 'x/' + path, fields: docs.get(path) });
      if (path.split('/').length % 2 === 1) {
        const kids = [...docs.keys()].filter(k => k.startsWith(path + '/') && k.split('/').length === path.split('/').length + 1);
        return send(200, { documents: kids.map(k => ({ name: 'x/' + k, fields: docs.get(k) })) });
      }
      return send(404, {});
    }
    if (req.method === 'PATCH') {
      const f = JSON.parse(body).fields; const mask = u.searchParams.getAll('updateMask.fieldPaths');
      docs.set(path, mask.length ? { ...(docs.get(path) || {}), ...Object.fromEntries(mask.map(k => [k, f[k]]).filter(([, v]) => v !== undefined)) } : f);
      return send(200, { name: 'x/' + path, fields: docs.get(path) });
    }
    if (req.method === 'DELETE') { docs.delete(path); return send(200, {}); }
    return send(405, {});
  });

  // SMTP minimal : EHLO, AUTH PLAIN, MAIL, RCPT, DATA, QUIT
  const smtp = net.createServer(c => {
    let inData = false, buf = '', mail = { cmds: [], data: '' };
    c.write('220 fake ESMTP\r\n');
    c.on('data', d => {
      buf += d.toString('latin1');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (inData) { if (line === '.') { inData = false; state.smtp.push(mail); mail = { cmds: [], data: '' }; c.write('250 queued\r\n'); } else mail.data += line + '\r\n'; continue; }
        if (line.startsWith('AUTH PLAIN ')) {
          const [, user, pass] = Buffer.from(line.slice(11), 'base64').toString().split('\0');
          mail.cmds.push('AUTH ' + user);
          c.write(pass === SMTP_PASS ? '235 ok\r\n' : '535 bad credentials\r\n');
          continue;
        }
        mail.cmds.push(line);
        if (line.startsWith('EHLO')) c.write('250-fake\r\n250 AUTH PLAIN\r\n');
        else if (line === 'DATA') { inData = true; c.write('354 go\r\n'); }
        else if (line === 'QUIT') { c.write('221 bye\r\n'); c.end(); }
        else c.write('250 ok\r\n');
      }
    });
  });

  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  await new Promise(r => smtp.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  process.env.FAKE_SMTP_PORT = String(smtp.address().port);

  const env = {
    MCP_TOKEN: 'k'.repeat(40), USER_UID: UID, PROJECT_ID: PROJECT,
    FIRESTORE_URL: base + '/v1', IDT_URL: base, TOMTOM_URL: base, TOMTOM_KEY: 'tt',
    FIREBASE_SA: JSON.stringify({ client_email: 'sa@test', private_key: pem, token_uri: base + '/token' }),
    SMTP_HOST: '127.0.0.1', SMTP_USER: 'smtp-user', SMTP_PASS, SMTP_FROM: 'contact@exemple.fr', SMTP_NAME: 'Aqua Test', SMTP_BCC: 'copie@exemple.fr',
    EB_URL: base + '/eb', EB_APP_ID: 'app-1', EB_KEY: pem, PUSH_TEST_ORIGIN: base,
  };
  return {
    env, state, docs,
    seed: (path, obj) => docs.set(path, toFs(obj).mapValue.fields),
    read: path => (docs.has(path) ? fromFs({ mapValue: { fields: docs.get(path) } }) : undefined),
    close: () => Promise.all([new Promise(r => srv.close(r)), new Promise(r => smtp.close(r))]),
  };
}
