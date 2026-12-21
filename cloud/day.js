// Message du matin : nombre de passages du jour et heure de fin prévue.
// Même calcul que l'agenda de l'iPhone (L.schedule dans index.html) ; tests/unit/day.test.mjs vérifie que
// les deux donnent la même heure.
import { notify } from './push.js';

const DEFAULTS = { detour: 1.35, stopOverhead: 3, speedOff: 40, speedPeak: 22, peakMonths: [7, 8] }; // comme DEFAULTS dans index.html
const DEFAULT_START = '09:00';
export const DEFAULT_TIME = '07:30'; // heure d'envoi par défaut
const toMin = t => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export const hm = m => { m = Math.round(m); const r = m % 60; return `${Math.floor(m / 60)} h${r ? ' ' + String(r).padStart(2, '0') : ''}`; };
function km(a, b) { const r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(h)); }

/** Date et heure à Paris */
export function parisNow(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}

/** Journée prévue ; `leg(a, b, minute)` donne le trajet réel { min } ou null (estimation à vol d'oiseau) */
export async function planDay({ date, stops, pools, settings, leg }) {
  const st = { ...DEFAULTS, ...settings }, home = st.startGps || null;
  const list = stops.filter(s => s.date === date).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || 0) - (b.createdAt || 0));
  const speed = (st.peakMonths || []).map(Number).includes(+date.slice(5, 7)) ? +st.speedPeak : +st.speedOff;
  const drive = async (a, b, t) => { const live = leg ? await leg(a, b, t) : null; return live ? live.min : km(a, b) * (+st.detour || 1.3) / (speed || 30) * 60; };
  const start = toMin((st.dayStart || {})[date] || DEFAULT_START);
  let t = start, pos = home, unknown = 0;
  for (const s of list) {
    if (s.type === 'pause') { t += +s.duration || 30; continue; }
    const p = pools[s.poolId], gps = (p && p.gps) || null;
    if (pos && gps) t += await drive(pos, gps, t) + (+st.stopOverhead || 0);
    if (!gps) unknown++;
    t += +s.duration || +(p && p.duration) || 40;
    if (gps) pos = gps;
  }
  if (pos && home && list.length) t += await drive(pos, home, t);
  const visits = list.filter(s => s.type !== 'pause');
  const works = visits.filter(s => s.type === 'ponctuel').length;
  return { start, end: t, upkeep: visits.length - works, works, unknown, begun: visits.some(s => s.status === 'fait') };
}
export function dayMessage(d) {
  const n = (k, one) => (k ? `${k} ${one}${k > 1 ? 's' : ''}` : '');
  return {
    title: [n(d.upkeep, 'entretien'), n(d.works, 'intervention')].filter(Boolean).join(' et ') + ' aujourd’hui',
    body: `Départ ${hm(d.start)}, fin prévue vers ${hm(d.end)}${d.unknown ? ` (trajet non compté pour ${n(d.unknown, 'client')} sans GPS)` : ''}`,
    tag: 'day'
  };
}

async function load(fs, date, tomtom) {
  const [settings, stops, pools] = await Promise.all([fs.get('settings/main'), fs.list('stops'), fs.list('pools')]);
  const midnight = Date.parse(date + 'T12:00:00Z') - parisNow(new Date(date + 'T12:00:00Z')).min * 60e3; // minuit à Paris
  const leg = tomtom && (async (a, b, t) => { try { return await tomtom([+a.lat, +a.lng], [+b.lat, +b.lng], new Date(midnight + Math.round(t) * 60e3).toISOString()); } catch { return null; } });
  return planDay({ date, stops, pools: Object.fromEntries(pools.map(p => [p.id, p])), settings: settings || {}, leg });
}
/** Envoi à la demande (bouton de l'iPhone) */
export async function sendDayNow(env, fs, tomtom, now = new Date()) {
  const d = await load(fs, parisNow(now).date, tomtom);
  if (!d.upkeep && !d.works) return { sent: 0, empty: true };
  return { sent: await notify(env, fs, dayMessage(d)) };
}
/** Appelé tous les quarts d'heure le matin : un seul message par jour, à l'heure choisie */
export async function morning(env, fs, tomtom, now = new Date()) {
  const { date, min } = parisNow(now), st = (await fs.get('settings/main')) || {};
  if (st.dayMsg === 'off') return { skipped: 'off' };
  // Départ très matinal : prévenu une demi-heure avant
  const at = Math.min(toMin(st.dayMsg || DEFAULT_TIME), toMin((st.dayStart || {})[date] || DEFAULT_START) - 30);
  if (min < at || min >= at + 60) return { skipped: 'time' };
  if (((await fs.get('push/day')) || {}).date === date) return { skipped: 'sent' };
  const d = await load(fs, date, tomtom);
  if ((!d.upkeep && !d.works) || d.begun) return { skipped: d.begun ? 'begun' : 'empty' };
  const sent = await notify(env, fs, dayMessage(d));
  if (sent) await fs.set('push/day', { date });
  return { sent };
}
