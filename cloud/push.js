// Notifications sur l'iPhone (Web Push : RFC 8291 pour le chiffrement, RFC 8292 pour la signature VAPID).
// Le contenu est chiffré pour l'appareil : ni Apple ni personne d'autre ne peut le lire en route.
// La paire de clés VAPID est créée au premier usage et gardée dans users/<uid>/push/vapid.
const te = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; a.forEach(x => { o.set(x, i); i += x.length; }); return o; };

/** Services de notification connus : on n'envoie jamais ailleurs */
const HOSTS = [/^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
export const endpointOk = (env, ep) => { try { const u = new URL(ep); return (env.PUSH_TEST_ORIGIN && u.origin === env.PUSH_TEST_ORIGIN) || (u.protocol === 'https:' && HOSTS.some(h => h.test(u.hostname))); } catch { return false; } };

async function vapid(fs) {
  const d = await fs.get('push/vapid');
  if (d && d.jwk) return { pub: d.pub, jwk: JSON.parse(d.jwk) };
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = b64u(await crypto.subtle.exportKey('raw', k.publicKey)), jwk = await crypto.subtle.exportKey('jwk', k.privateKey);
  await fs.set('push/vapid', { pub, jwk: JSON.stringify(jwk) });
  return { pub, jwk };
}
export const publicKey = async fs => (await vapid(fs)).pub;

const hkdf = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
export async function encrypt(sub, text) {
  const ua = unb64u(sub.p256dh), auth = unb64u(sub.auth), salt = crypto.getRandomValues(new Uint8Array(16));
  const me = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey));
  const peer = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, me.privateKey, 256));
  const ikm = await hkdf(auth, shared, join(te.encode('WebPush: info\0'), ua, pub), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(te.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), pub, data);
}

const idOf = async ep => b64u(await crypto.subtle.digest('SHA-256', te.encode(ep))).slice(0, 24);
export async function subscribe(env, fs, s) {
  if (!s || !endpointOk(env, s.endpoint) || !s.p256dh || !s.auth || unb64u(s.p256dh).length !== 65) throw new Error('Abonnement invalide.');
  await fs.set(`push_subs/${await idOf(s.endpoint)}`, { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, at: new Date().toISOString() });
}
export const unsubscribe = async (fs, endpoint) => fs.del(`push_subs/${await idOf(String(endpoint || ''))}`);

/** Envoie à tous les appareils inscrits ; oublie ceux qui n'existent plus. Renvoie le nombre d'envois réussis. */
export async function notify(env, fs, { title, body, tag }) {
  const subs = (await fs.list('push_subs')).filter(s => endpointOk(env, s.endpoint));
  if (!subs.length) return 0;
  const v = await vapid(fs), key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  let sent = 0;
  for (const s of subs) {
    try {
      const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), claims = b64u(te.encode(JSON.stringify({ aud: new URL(s.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:' + (env.SMTP_FROM || 'contact@aquaprestigesttropez.com') })));
      const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head + '.' + claims)));
      const r = await fetch(s.endpoint, { method: 'POST', headers: { Authorization: `vapid t=${head}.${claims}.${sig}, k=${v.pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' }, body: await encrypt(s, JSON.stringify({ title, body, tag })) });
      if (r.ok) sent++;
      else if (r.status === 404 || r.status === 410) await fs.del(`push_subs/${s.id}`);
      else console.log('Notification refusée', r.status, await r.text().catch(() => ''));
    } catch (e) { console.log('Notification non envoyée', String(e && e.message || e)); }
  }
  return sent;
}
