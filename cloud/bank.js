// Compte bancaire en lecture seule, par Enable Banking (agrégateur agréé DSP2, mode « restreint » :
// seulement les comptes que le propriétaire a reliés lui-même).
//
// - Aucun virement ne peut être fait d'ici : seule l'autorisation « lire les opérations » est demandée.
// - Rien n'est stocké à part la référence de la session (users/<uid>/bank/session) : les opérations sont
//   lues à la demande, et seuls les virements REÇUS sont renvoyés au Mac. Les dépenses ne sortent jamais d'ici.
//
// Secrets : EB_APP_ID (identifiant de l'application) et EB_KEY (contenu du fichier .pem).
const API = env => env.EB_URL || 'https://api.enablebanking.com';
export const bankReady = env => !!(env.EB_APP_ID && env.EB_KEY);

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const strUrl = s => b64url(new TextEncoder().encode(s));
async function jwt(env) {
  const pem = String(env.EB_KEY);
  if (/BEGIN RSA PRIVATE KEY/.test(pem)) throw new Error('Clé Enable Banking au mauvais format : il faut le fichier .pem fourni par leur site (« BEGIN PRIVATE KEY »).');
  const raw = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', raw, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const body = strUrl(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: String(env.EB_APP_ID).trim() })) + '.' + strUrl(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 600 }));
  return body + '.' + b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body)));
}
export class BankError extends Error { constructor(code, message) { super(message); this.code = code; } }
async function call(env, path, init = {}) {
  const r = await fetch(API(env) + path, { ...init, headers: { Authorization: 'Bearer ' + await jwt(env), 'Content-Type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const code = String(j.error || r.status), detail = String(j.message || j.detail || '');
  if (/EXPIRED_SESSION|CLOSED_SESSION|REVOKED|SESSION_DOES_NOT_EXIST|WRONG_SESSION/i.test(code)) throw new BankError('expired', 'L’autorisation de ta banque a expiré : reconnecte-la.');
  if (r.status === 429 || /RATE_LIMIT/i.test(code)) throw new BankError('rate', 'Ta banque limite le nombre de lectures par jour : réessaie dans quelques heures.');
  throw new BankError('bank', `Enable Banking : ${detail || code}`);
}

/** Banques françaises proposées (nom exact attendu par l'API) */
export async function listBanks(env) {
  const j = await call(env, '/aspsps?country=FR&psu_type=personal');
  return (j.aspsps || []).map(b => b.name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
}
/** Démarre l'autorisation : renvoie l'adresse de la page de la banque */
export async function startAuth(env, { bank, state, redirect }) {
  const j = await call(env, '/aspsps?country=FR&psu_type=personal');
  const b = (j.aspsps || []).find(x => x.name === bank);
  if (!b) throw new BankError('bank', 'Banque inconnue.');
  const max = Math.min(+b.maximum_consent_validity || 180 * 86400, 180 * 86400) - 300;
  const out = await call(env, '/auth', {
    method: 'POST', body: JSON.stringify({
      access: { valid_until: new Date(Date.now() + max * 1000).toISOString(), transactions: true, balances: false },
      aspsp: { name: b.name, country: 'FR' }, state, redirect_url: redirect, psu_type: 'personal', language: 'fr'
    })
  });
  return out.url;
}
/** Retour de la banque : échange le code contre une session, garde seulement de quoi relire les opérations */
export async function finishAuth(env, fs, code) {
  const s = await call(env, '/sessions', { method: 'POST', body: JSON.stringify({ code }) });
  const accounts = (s.accounts || []).filter(a => a.uid).map(a => ({
    uid: a.uid, name: String(a.name || a.product || 'Compte').slice(0, 60),
    last4: String((a.account_id && a.account_id.iban) || '').slice(-4), currency: a.currency || 'EUR'
  }));
  if (!accounts.length) throw new BankError('bank', 'Aucun compte autorisé. Vérifie que le compte est bien relié dans Enable Banking (« Link accounts »).');
  const old = await fs.get('bank/session');
  await fs.set('bank/session', { sessionId: s.session_id, bank: (s.aspsp && s.aspsp.name) || '', accounts, validUntil: (s.access && s.access.valid_until) || null, at: new Date().toISOString() });
  if (old && old.sessionId && old.sessionId !== s.session_id) await call(env, `/sessions/${encodeURIComponent(old.sessionId)}`, { method: 'DELETE' }).catch(() => { });
}
export async function bankStatus(env, fs) {
  if (!bankReady(env)) return { configured: false, connected: false };
  const s = await fs.get('bank/session');
  if (!s || !s.sessionId) return { configured: true, connected: false };
  const expired = !!s.validUntil && new Date(s.validUntil).getTime() < Date.now();
  return { configured: true, connected: !expired, expired, bank: s.bank, validUntil: s.validUntil, accounts: (s.accounts || []).map(a => ({ name: a.name, last4: a.last4 })) };
}
const cents = v => Math.round(parseFloat(String(v)) * 100);
const digest = async s => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).slice(0, 24);
/** Virements reçus depuis `since` (90 jours au plus, limite des banques sans nouvelle identification) */
export async function listCredits(env, fs, since) {
  const s = await fs.get('bank/session');
  if (!s || !s.sessionId) throw new BankError('disconnected', 'Aucune banque connectée.');
  const floor = new Date(Date.now() - 89 * 864e5).toISOString().slice(0, 10);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(since || '') && since > floor ? since : floor;
  const out = [], seen = new Map();
  for (const a of s.accounts || []) {
    let next = '', guard = 0;
    do {
      const j = await call(env, `/accounts/${encodeURIComponent(a.uid)}/transactions?date_from=${from}${next ? '&continuation_key=' + encodeURIComponent(next) : ''}`);
      for (const t of j.transactions || []) {
        const amt = t.transaction_amount || {}, value = cents(amt.amount);
        if (t.credit_debit_indicator !== 'CRDT' || (t.status && t.status !== 'BOOK') || (amt.currency || 'EUR') !== 'EUR' || !(value > 0)) continue;
        const date = t.booking_date || t.value_date || t.transaction_date || '';
        const from_ = String((t.debtor && t.debtor.name) || '').trim(), text = (t.remittance_information || []).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        // Identifiant stable d'une lecture à l'autre ; deux virements identiques le même jour restent distincts
        let base = t.entry_reference ? 'r|' + a.uid + '|' + t.entry_reference : ['c', a.last4, date, value, from_, text].join('|');
        const n = seen.get(base) || 0; seen.set(base, n + 1); if (n) base += '|' + n;
        out.push({ id: await digest(base), date, amount: value, from: from_, text });
      }
      next = j.continuation_key || '';
    } while (next && ++guard < 30);
  }
  return out.sort((x, y) => (x.date < y.date ? 1 : -1));
}
export async function disconnect(env, fs) {
  const s = await fs.get('bank/session');
  if (s && s.sessionId) await call(env, `/sessions/${encodeURIComponent(s.sessionId)}`, { method: 'DELETE' }).catch(() => { });
  await fs.set('bank/session', { sessionId: null });
}
