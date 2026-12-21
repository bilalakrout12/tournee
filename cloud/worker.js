import { connect } from 'cloudflare:sockets';
import { MONTHS_FR, monthIdx, makePeriod, quotePeriod, normClientName } from './shared.js';
import { gmailHtml, gmailText } from './signature.js';
import { bankReady, bankStatus, checkPayments, disconnect, finishAuth, listBanks, listCredits, startAuth } from './bank.js';
import { morning, sendDayNow } from './day.js';
import { notify, publicKey, subscribe, unsubscribe } from './push.js';
// Tournée — connecteur pour Claude (serveur MCP sur Cloudflare Workers)
// Permet de créer un devis en une phrase, Mac éteint : lit les réglages copiés par Tournée Mac
// (users/<uid>/mac/*), crée le devis dans users/<uid>/quotes (repris ensuite par le Mac, même
// numéro) et fournit son PDF, identique à celui de l'iPhone.
//
// Secrets (Cloudflare › Worker › Settings › Variables, ou GitHub Actions) :
//   FIREBASE_SA : contenu du fichier JSON « clé privée » du compte de service Firebase
//   MCP_TOKEN   : longue chaîne aléatoire ; l'adresse du connecteur est https://…/mcp/<MCP_TOKEN>
// Variables : USER_UID (compte Tournée), PROJECT_ID (projet Firebase)

const HW = {"R":[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],"B":[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556]};
const PdfDoc = (() => {
  const W = 595.28, H = 841.89;
  const UP = { 0x20ac: 128, 0x201a: 130, 0x192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x2c6: 136, 0x2030: 137, 0x160: 138, 0x2039: 139, 0x152: 140, 0x17d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x2dc: 152, 0x2122: 153, 0x161: 154, 0x203a: 155, 0x153: 156, 0x17e: 158, 0x178: 159, 0x202f: 160, 0x2009: 32, 0x2002: 32, 0x2003: 32 };
  const code = ch => { const c = ch.codePointAt(0); if (c >= 32 && c < 127) return c; if (c >= 160 && c <= 255) return c; return UP[c] != null ? UP[c] : 63; };
  const width = (s, bold, size) => { const t = HW[bold ? 'B' : 'R']; let w = 0; for (const ch of String(s)) { const c = code(ch); w += t[c - 32] || 556; } return w / 1000 * size; };
  const esc8 = s => { let o = ''; for (const ch of String(s)) { const c = code(ch); if (c === 40 || c === 41 || c === 92) o += '\\' + String.fromCharCode(c); else o += String.fromCharCode(c); } return o; };
  const rgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const n = m ? parseInt(m[1], 16) : 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map(x => +x.toFixed(3)).join(' '); };
  function create() {
    const pages = [[]]; const images = [];
    let cur = pages[0];
    const d = {
      W, H,
      width,
      newPage() { cur = []; pages.push(cur); },
      text(s, x, y, { size = 10, bold = false, color = '#000000', align = 'left' } = {}) {
        s = String(s); if (!s) return;
        let xx = x; if (align === 'right') xx = x - width(s, bold, size); else if (align === 'center') xx = x - width(s, bold, size) / 2;
        cur.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${xx.toFixed(2)} ${(H - y - size * 0.8).toFixed(2)} Td (${esc8(s)}) Tj ET`);
      },
      line(x1, y1, x2, y2, { w = 0.5, color = '#868686' } = {}) { cur.push(`${rgb(color)} RG ${w} w ${x1.toFixed(2)} ${(H - y1).toFixed(2)} m ${x2.toFixed(2)} ${(H - y2).toFixed(2)} l S`); },
      rect(x, y, w, h, { fill = null, stroke = null, lw = 0.5 } = {}) {
        if (fill) cur.push(`${rgb(fill)} rg ${x.toFixed(2)} ${(H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
        if (stroke) cur.push(`${rgb(stroke)} RG ${lw} w ${x.toFixed(2)} ${(H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
      },
      image(jpeg, pw, ph, x, y, w, h) { images.push({ jpeg, pw, ph }); const n = images.length; cur.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(H - y - h).toFixed(2)} cm /Im${n} Do Q`); },
      wrap(s, maxW, bold, size) {
        const out = [];
        String(s || '').split('\n').forEach(par => {
          const words = par.split(/ +/); let line = '';
          words.forEach(wd => { const t = line ? line + ' ' + wd : wd; if (width(t, bold, size) <= maxW || !line) line = t; else { out.push(line); line = wd; } });
          out.push(line);
        });
        return out;
      },
      blob(title) {
        const chunks = []; let len = 0; const offs = [];
        const add = s => { const b = typeof s === 'string' ? Uint8Array.from(s, c => c.charCodeAt(0) & 255) : s; chunks.push(b); len += b.length; };
        const obj = (n, body) => { offs[n] = len; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
        add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
        const nP = pages.length, nI = images.length;
        // 1 catalogue, 2 pages, 3-4 polices, 5 infos, puis images, puis (page, contenu) par page
        const imgBase = 6, pageBase = imgBase + nI;
        const kids = pages.map((_, i) => `${pageBase + i * 2} 0 R`).join(' ');
        obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
        obj(2, [`<< /Type /Pages /Kids [${kids}] /Count ${nP} >>`]);
        obj(3, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
        obj(4, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']);
        obj(5, [`<< /Title (${esc8(title || '')}) /Producer (Tournée) >>`]);
        const xo = images.map((_, i) => `/Im${i + 1} ${imgBase + i} 0 R`).join(' ');
        images.forEach((im, i) => obj(imgBase + i, [`<< /Type /XObject /Subtype /Image /Width ${im.pw} /Height ${im.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`, im.jpeg, '\nendstream']));
        pages.forEach((ops, i) => {
          const content = ops.join('\n');
          obj(pageBase + i * 2, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xo} >> >> /Contents ${pageBase + i * 2 + 1} 0 R >>`]);
          const bytes = Uint8Array.from(content, c => c.charCodeAt(0) & 255);
          obj(pageBase + i * 2 + 1, [`<< /Length ${bytes.length} >>\nstream\n`, bytes, '\nendstream']);
        });
        const total = pageBase + nP * 2;
        const xref = len;
        let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
        for (let n = 1; n < total; n++) x += String(offs[n]).padStart(10, '0') + ' 00000 n \n';
        add(x + `trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
        return new Blob(chunks, { type: 'application/pdf' });
      }
    };
    return d;
  }
  return { create };
})();

const QUOTE_FREQ = { weekly: '1 fois par semaine', biweekly: '1 fois toutes les 2 semaines', monthly: '1 fois par mois', custom: 'Autre (texte libre)…' };
const quoteFreq = r => r.frequency === 'custom' ? (r.custom || '').trim() : (QUOTE_FREQ[r.frequency] || '');
const quoteItems = t => String(t || '').split('\n').map(s => s.replace(/^\s*[-•·*–]\s*/, '').trim()).filter(Boolean);
const DAYS_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const longFr = iso => { const d = new Date(iso + 'T12:00:00Z'); return isNaN(d) ? '' : `${DAYS_FR[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS_FR[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const shortFr = iso => { const d = new Date(iso + 'T12:00:00Z'); return isNaN(d) ? '' : `${d.getUTCDate()} ${MONTHS_FR[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const moneyFr = (n, cur) => { const v = Math.round((+n || 0) * 100) / 100, neg = v < 0, [i, dd] = Math.abs(v).toFixed(2).split('.'); return `${neg ? '-' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dd} ${(cur || 'EUR') === 'EUR' ? '€' : cur}`; };
function quoteNumberFor(org, dateIso, pendingCount) {
  const counter = (+org.quoteNumberCounter || 0) + 1 + pendingCount;
  const d = new Date(dateIso + 'T12:00:00Z');
  const f = org.quoteNumberFormat || 'DEV-{year}-{number}';
  const num = f.replace('{number}', String(counter)).replace('{year}', String(d.getUTCFullYear())).replace('{y}', String(d.getUTCFullYear() % 100).padStart(2, '0'))
    .replace('{month}', String(d.getUTCMonth() + 1).padStart(2, '0')).replace('{m}', ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]).replace('{day}', String(d.getUTCDate()).padStart(2, '0')).replace('{clientCode}', '');
  return { counter, number: num };
}




// Même mise en page que le PDF de devis du Mac (police standard Helvetica)
async function quotePdf(q, org) {
  const ap = org.appearance || {}, tx = org.texts || {};
  const sc = (+ap.fontSize || 10) / 10, z = n => Math.round(n * sc * 10) / 10;
  const textC = ap.textColor || '#000000', titleC = ap.titleColor || '#000000', acc = ap.accentColor || '#868686', filled = !!ap.tableHeaderFilled;
  const d = PdfDoc.create(), L0 = 50, R0 = d.W - 50, CW = R0 - L0, BOTTOM = d.H - 80;
  let y = 50;
  const need = h => { if (y + h > BOTTOM) { d.newPage(); y = 50; } };
  const lines = (arr, x, size, opt = {}) => { arr.forEach(t => { d.text(t, x, y, { size, color: opt.color || textC, bold: opt.bold, align: opt.align }); y += size * (opt.lh || 1.35) + (opt.gap || 2); }); };
  // Titre + logo
  const title = `Devis ${q.number}`;
  d.text(title, L0, y, { size: z(24), bold: true, color: titleC });
  let yl = y + z(24) * 1.2;
  if (q.subject) { d.text(q.subject, L0, yl + 6, { size: z(11), color: titleC }); yl += 6 + z(11) * 1.3; }
  let logoH = 0;
  const lg = logoFromMirror(org);
  if (lg) { const k = Math.min(120 / lg.w, 90 / lg.h); const w = lg.w * k, h = lg.h * k; d.image(lg.jpeg, lg.w, lg.h, R0 - w, y, w, h); logoH = h; }
  y = Math.max(yl, y + logoH) + 32;
  // Client à gauche, entreprise à droite
  const c = q.client || {}, top = y, half = CW / 2;
  d.text([c.civility, c.name].filter(Boolean).join(' '), L0, y, { size: z(12), color: titleC }); y += z(12) * 1.25 + 4;
  const cl = []; String(c.address || '').split('\n').filter(Boolean).forEach(s => cl.push(...d.wrap(s, half - 10, false, z(8)))); if (c.email) cl.push(c.email); if (c.phone) cl.push(c.phone);
  lines(cl, L0, z(8));
  const yLeft = y; y = top;
  d.text(org.name || '', R0, y, { size: z(12), color: titleC, align: 'right' }); y += z(12) * 1.25 + 4;
  if (tx.activity) { d.text(tx.activity, R0, y, { size: z(9), bold: true, color: textC, align: 'right' }); y += z(9) * 1.3 + 6; }
  const ol = []; String(org.address || '').split('\n').filter(Boolean).forEach(s => ol.push(s));
  if (org.registrationNumber) ol.push(`SIRET : ${org.registrationNumber}`); if (org.phone) ol.push(`Tél : ${org.phone}`); if (org.email) ol.push(org.email); if (org.website) ol.push(org.website);
  lines(ol, R0, z(8), { align: 'right' });
  y = Math.max(y, yLeft) + 30;
  // Dates
  const lx = L0, vx = L0 + CW * 0.22;
  d.text('Date', lx, y, { size: z(8), color: titleC }); d.text(longFr(q.date), vx, y, { size: z(8), color: textC }); y += z(8) * 1.35 + 8;
  if (q.validUntil) { d.text('Valable jusqu’au', lx, y, { size: z(8), color: titleC }); d.text(longFr(q.validUntil), vx, y, { size: z(8), color: textC }); y += z(8) * 1.35 + 8; }
  y += 24;
  // Tableau Prestation / Prix par passage
  const det = q.details || {}, pad = 8;
  const head = (cols, widths) => {
    const hh = z(8) * 1.2 + pad * 2; need(hh + 40);
    if (filled) d.rect(L0, y, CW, hh, { fill: titleC });
    let x = L0;
    cols.forEach((t, i) => { const w = CW * widths[i], right = i === cols.length - 1 && cols.length === 2 && widths[0] > 0.6; const px = filled ? pad : (i === 0 ? 0 : pad); d.text(t, right ? x + w - (filled ? pad : 0) : x + px, y + pad, { size: z(8), bold: true, color: filled ? '#FFFFFF' : titleC, align: right ? 'right' : 'left' }); x += w; });
    y += hh; if (!filled) d.line(L0, y, R0, y, { w: 2, color: acc });
  };
  head(['Prestation', 'Prix par passage'], [0.72, 0.28]);
  const inc = quoteItems(det.included), colW = CW * 0.72 - pad * 2;
  const incLines = []; inc.forEach(t => { const w = d.wrap(t, colW - 10, false, z(8)); incLines.push('-  ' + w[0], ...w.slice(1).map(s => '    ' + s)); });
  const rowH = pad * 2 + z(10) * 1.3 + 4 + incLines.length * (z(8) * 1.35 + 2);
  need(rowH);
  const ry = y, tx0 = filled ? L0 + pad : L0;
  y += pad; d.text(det.title || '', tx0, y, { size: z(10), bold: true, color: textC }); y += z(10) * 1.3 + 4;
  lines(incLines, tx0, z(8));
  d.text(moneyFr(det.pricePerPassage, q.currency), filled ? R0 - pad : R0, ry + rowH / 2 - z(10) / 2, { size: z(10), bold: true, color: textC, align: 'right' });
  y = ry + rowH; d.line(L0, y, R0, y, { w: filled ? 0.5 : 2, color: acc });
  // Mentions légales
  y += 4;
  if (tx.legalMentions) { const lm = d.wrap(tx.legalMentions, CW, false, z(8)); need(lm.length * z(8) * 1.35 + 16); lm.forEach(t => { d.text(t, L0 + CW / 2, y, { size: z(8), color: textC, align: 'center' }); y += z(8) * 1.35; }); y += 16; } else y += 16;
  // Planning
  const sch = (det.schedule || []).filter(r => r && (r.period || quoteFreq(r)));
  if (sch.length) {
    head(['Période', 'Fréquence de passage'], [0.5, 0.5]);
    sch.forEach((r, i) => {
      const hh = z(8) * 1.35 + pad * 2; need(hh);
      d.text(quotePeriod(r.period), filled ? L0 + pad : L0, y + pad, { size: z(8), color: textC });
      d.text(quoteFreq(r), L0 + CW / 2 + pad, y + pad, { size: z(8), color: textC });
      y += hh; d.line(L0, y, R0, y, { w: i === sch.length - 1 && !filled ? 2 : 0.5, color: acc });
    });
    y += 20;
  }
  const para = (t, gapAfter) => { if (!t) return; const ls = d.wrap(t, CW, false, z(8)); need(ls.length * z(8) * 1.45 + gapAfter); ls.forEach(s => { d.text(s, L0, y, { size: z(8), color: textC }); y += z(8) * 1.45; }); y += gapAfter; };
  para(q.notes, 16);
  para(tx.quoteTerms, 10);
  // Bon pour accord
  const acc1 = tx.quoteAcceptance ? d.wrap(tx.quoteAcceptance, CW, false, z(8)) : [];
  need(acc1.length * z(8) * 1.45 + 100);
  acc1.forEach(s => { d.text(s, L0, y, { size: z(8), color: textC }); y += z(8) * 1.45; }); if (acc1.length) y += 10;
  y += 6; d.rect(L0, y, CW / 2, 80, { stroke: acc, lw: 0.5 });
  d.text('Date :', L0 + 8, y + 8, { size: z(8), color: textC }); d.text('Signature :', L0 + 8, y + 8 + z(8) * 1.35 + 18, { size: z(8), color: textC });
  // Pied de page (sur la dernière page, comme le Mac l'affiche en bas)
  const foot = [[org.bankName, org.iban].filter(Boolean).join(' '), org.registrationNumber ? `SIRET ${org.registrationNumber}` : '', org.vatin ? `TVA ${org.vatin}` : ''].filter(Boolean);
  if (foot.length) {
    const fy = d.H - 30 - z(8) * 1.35 - 8; d.line(L0, fy, R0, fy, { w: 0.5, color: acc });
    foot.forEach((t, i) => { const al = foot.length === 1 ? 'center' : i === 0 ? 'left' : i === foot.length - 1 ? 'right' : 'center'; d.text(t, al === 'left' ? L0 : al === 'right' ? R0 : L0 + CW / 2, fy + 8, { size: z(8), color: textC, align: al }); });
  }
  return d.blob(title);
}

function quoteMessage(q, org) {
  const t = org.messages || {}, c = q.client || {};
  const civ = String(c.civility || '').trim(), nm = String(c.name || '').trim().replace(/^(M\.\s+et\s+Mme|Mme|Mlle|M\.)\s+/, m => (civ ? '' : m));
  const vars = { '{civilite}': civ, '{nom}': nm, '{numero}': q.number, '{montant}': moneyFr((q.details || {}).pricePerPassage, q.currency), '{echeance}': q.validUntil ? shortFr(q.validUntil) : '', '{prestation}': (q.details || {}).title || '', '{entreprise}': org.name || '', '{mois}': '' };
  const fill = s => Object.entries(vars).reduce((a, [k, v]) => a.split(k).join(v), String(s || '')).replace(/ {2,}/g, ' ').replace(/Bonjour ,/, 'Bonjour,');
  return { subject: fill(t.quoteSubject || 'Devis {numero} – {entreprise}'), body: fill(t.quoteBody || 'Bonjour {civilite} {nom},\n\nVoici votre devis n° {numero}.\n\nBonne journée,\n{entreprise}') };
}



// ---------- Logo : JPEG préparé par le Mac (mac/org.logoJpeg) ----------
const b64bytes = b64 => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; };
function logoFromMirror(org) {
  const lj = org && org.logoJpeg;
  if (!lj || !lj.b64) return null;
  try { return { jpeg: b64bytes(lj.b64), w: +lj.w || 1, h: +lj.h || 1 }; } catch { return null; }
}

// ---------- Firestore (REST, compte de service) ----------
let tokenCache = { token: null, exp: 0 };
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlStr = s => b64url(new TextEncoder().encode(s));
async function googleToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.token && tokenCache.exp - 60 > now) return tokenCache.token;
  const sa = JSON.parse(env.FIREBASE_SA);
  const head = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64urlStr(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: sa.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', b64bytes(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${head}.${claim}.${b64url(sig)}` });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('Connexion à Firebase refusée : ' + (j.error_description || j.error || r.status));
  tokenCache = { token: j.access_token, exp: now + (+j.expires_in || 3600) };
  return j.access_token;
}
const toFs = v => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } };
};
const fromFs = f => {
  if (!f) return null;
  if ('nullValue' in f) return null;
  if ('booleanValue' in f) return f.booleanValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return f.doubleValue;
  if ('stringValue' in f) return f.stringValue;
  if ('timestampValue' in f) return f.timestampValue;
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(fromFs);
  if ('mapValue' in f) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)]));
  return null;
};
// Le téléphone encode les tableaux de tableaux en { __a: "<json>" }
const parseArr = j => { try { return JSON.parse(j); } catch { return []; } };
const dec = v => Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? (typeof v.__a === 'string' && Object.keys(v).length === 1 ? parseArr(v.__a) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]))) : v;
function fsApi(env) {
  const base = `${env.FIRESTORE_URL || 'https://firestore.googleapis.com/v1'}/projects/${env.PROJECT_ID || 'tournee-10c61'}/databases/(default)/documents/users/${env.USER_UID}`;
  const call = async (path, init = {}) => {
    const r = await fetch(base + path, { ...init, headers: { Authorization: `Bearer ${await googleToken(env)}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
    if (r.status === 404) return null;
    const j = await r.json();
    if (!r.ok) throw new Error('Firebase : ' + ((j.error && j.error.message) || r.status));
    return j;
  };
  const docOf = j => ({ id: j.name.split('/').pop(), ...dec(fromFs({ mapValue: { fields: j.fields || {} } })) });
  return {
    async get(path) { const j = await call('/' + path); return j ? docOf(j) : null; },
    async list(col) {
      const out = []; let page = '';
      do { const j = await call(`/${col}?pageSize=300${page ? '&pageToken=' + encodeURIComponent(page) : ''}`); if (!j) break; (j.documents || []).forEach(d => out.push(docOf(d))); page = j.nextPageToken || ''; } while (page);
      return out;
    },
    async set(path, data) { await call('/' + path, { method: 'PATCH', body: JSON.stringify({ fields: toFs(data).mapValue.fields }) }); },
    async del(path) { await call('/' + path, { method: 'DELETE' }); },
    async merge(path, data) { const mask = Object.keys(data).map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&'); await call(`/${path}?${mask}`, { method: 'PATCH', body: JSON.stringify({ fields: toFs(data).mapValue.fields }) }); }
  };
}

// ---------- Outils du connecteur ----------
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9@.]+/g, ' ').trim();
const todayParis = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
async function hmac(env, s) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MCP_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(s)));
  return [...sig.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function pdfUrl(env, origin, id) { return `${origin}/pdf/${encodeURIComponent(id)}?sig=${await hmac(env, 'pdf:' + id)}`; }
async function loadOrg(fs) {
  const org = await fs.get('mac/org');
  if (!org || !org.name) throw new Error('Tournée Mac n’a pas encore copié ses réglages (entreprise, prestations, clients). Ouvre la dernière version de Tournée Mac, connectée à Tournée, puis réessaie.');
  return org;
}

const FREQ_ENUM = ['weekly', 'biweekly', 'monthly', 'custom'];
const TOOLS = [
  {
    name: 'chercher_clients',
    description: 'Cherche un client de Tournée (clients du Mac et fiches piscines de l’iPhone) par nom, adresse, e-mail ou téléphone. À utiliser avant creer_devis pour retrouver le client et son identifiant Mac.',
    inputSchema: { type: 'object', properties: { recherche: { type: 'string', description: 'Nom, ville, e-mail… Vide = tous les clients' } } }
  },
  {
    name: 'lister_prestations',
    description: 'Liste les prestations du catalogue de Tournée Mac (nom, description : 1re ligne = titre, lignes suivantes = ce qui est inclus, prix par passage en euros).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'creer_devis',
    description: 'Crée un devis d’entretien de piscine dans Tournée, numéroté à la suite de Tournée Mac (il y sera ajouté à sa prochaine ouverture). Renvoie le numéro, le lien du PDF et le message d’envoi prérempli. Le devis n’est PAS envoyé au client : montre-le d’abord à l’utilisateur et n’envoie qu’avec son accord.',
    inputSchema: {
      type: 'object',
      required: ['client', 'prestation', 'prix_par_passage'],
      properties: {
        client: {
          type: 'object', description: 'Client existant (id_mac renvoyé par chercher_clients) ou nouveau client (nom obligatoire).',
          properties: { id_mac: { type: 'string' }, nom: { type: 'string', description: 'Format « NOM Prénom » (nom de famille en capitales), sans civilité' }, civilite: { type: 'string', description: 'M., Mme, M. et Mme…' }, adresse: { type: 'string', description: 'Sur plusieurs lignes si besoin' }, email: { type: 'string' }, telephone: { type: 'string' } }
        },
        id_prestation: { type: 'string', description: 'Prestation du catalogue (lister_prestations), facultatif' },
        prestation: { type: 'string', description: 'Titre de la prestation, ex. « Entretien complet »' },
        inclus: { type: 'array', items: { type: 'string' }, description: 'Ce qui est inclus, un élément par ligne' },
        prix_par_passage: { type: 'number', description: 'Prix par passage en euros' },
        planning: {
          type: 'array', description: 'Périodes et fréquences de passage',
          items: { type: 'object', properties: { debut: { type: 'string', description: 'Mois de début, 1 à 12 (l’année est ignorée : le devis vaut chaque année)' }, fin: { type: 'string', description: 'Mois de fin, 1 à 12 ; avant le début = passe par janvier (ex. 10 → 3)' }, frequence: { type: 'string', enum: FREQ_ENUM, description: 'weekly = 1 fois par semaine, biweekly = toutes les 2 semaines, monthly = 1 fois par mois, custom = texte libre' }, frequence_texte: { type: 'string' } } }
        },
        intitule: { type: 'string', description: 'Facultatif, ex. « Entretien de piscine – saison 2027 »' },
        date: { type: 'string', description: 'AAAA-MM-JJ, défaut : aujourd’hui' },
        validite_jours: { type: 'integer', description: 'Défaut : 30' },
        notes: { type: 'string', description: 'Imprimées sous le planning' }
      }
    }
  },
  {
    name: 'envoyer_devis_email',
    description: 'Envoie par e-mail (Gmail de l’entreprise, adresse contact@, signature et logo) un devis de « devis_tournee » avec son PDF en pièce jointe, puis le marque envoyé. À n’utiliser qu’après l’accord explicite de l’utilisateur sur le destinataire et le message.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, a: { type: 'array', items: { type: 'string' }, description: 'Destinataires (défaut : e-mail du client)' }, objet: { type: 'string', description: 'Défaut : modèle de Tournée Mac' }, message: { type: 'string', description: 'Défaut : modèle de Tournée Mac' } } }
  },
  {
    name: 'lister_devis',
    description: 'Derniers devis créés depuis l’iPhone ou ce connecteur : numéro, client, prix, envoyé ou non, repris ou non par Tournée Mac, lien du PDF.',
    inputSchema: { type: 'object', properties: { nombre: { type: 'integer', description: 'Défaut : 10' } } }
  },
  {
    name: 'marquer_devis_envoye',
    description: 'Indique qu’un devis a été envoyé au client (il apparaîtra « Envoyé » dans Tournée Mac). Uniquement après un envoi réel.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string', description: 'Identifiant renvoyé par creer_devis ou lister_devis' } } }
  }
];

async function runTool(name, a, env, origin) {
  const fs = fsApi(env);
  if (name === 'chercher_clients') {
    const [cl, pools] = await Promise.all([fs.get('mac/clients'), fs.list('pools')]);
    // Une seule entrée par client : la fiche piscine rattachée (macId) est indiquée sur le client du Mac
    const macIds = new Set(((cl && cl.list) || []).map(c => c.id));
    const linked = pools.filter(p => !p.demo && p.active !== false && p.macId && macIds.has(p.macId));
    const mac = ((cl && cl.list) || []).map(c => ({ source: 'Tournée Mac', id_mac: c.id, fiches_iphone: linked.filter(p => p.macId === c.id).map(p => p.id), nom: c.name, civilite: c.civility || '', adresse: c.address || '', email: c.email || '', telephone: c.phone || '' }));
    const fiches = pools.filter(p => !p.demo && p.name && !linked.includes(p)).map(p => { const nn = normClientName(p.name); return { source: 'fiche iPhone', id_mac: null, fiches_iphone: [p.id], nom: nn.name || p.name, civilite: nn.civility, adresse: p.address || '', email: p.email || '', telephone: p.phone || '' }; });
    const q = norm(a && a.recherche);
    const all = [...mac, ...fiches].filter(c => !q || q.split(' ').every(w => norm([c.nom, c.adresse, c.email, c.telephone].join(' ')).includes(w)));
    return { nombre: all.length, clients: all.slice(0, 60) };
  }
  if (name === 'lister_prestations') {
    const s = await fs.get('mac/services');
    return { prestations: ((s && s.list) || []).map(x => ({ id: x.id, nom: x.name, description: x.description, prix_par_passage: x.price, unite: x.unit })) };
  }
  if (name === 'creer_devis') {
    const org = await loadOrg(fs);
    const c = a.client || {};
    let client = null;
    if (c.id_mac) { const cl = await fs.get('mac/clients'); const m = ((cl && cl.list) || []).find(x => x.id === c.id_mac); if (m) client = { macId: m.id, name: m.name, civility: m.civility || '', address: m.address || '', email: m.email || '', phone: m.phone || '' }; }
    if (!client) {
      if (!c.nom) throw new Error('Il faut le nom du client (ou son id_mac).');
      const nn = normClientName(c.nom, c.civilite);
      client = { macId: null, name: nn.name || c.nom, civility: nn.civility, address: c.adresse || '', email: c.email || '', phone: c.telephone || '' };
    } else {
      // Compléments fournis dans la demande (ex. e-mail manquant sur la fiche)
      if (c.email && !client.email) client.email = c.email;
      if (c.telephone && !client.phone) client.phone = c.telephone;
      if (c.adresse && !client.address) client.address = c.adresse;
    }
    const price = Number(a.prix_par_passage);
    if (!Number.isFinite(price) || price < 0) throw new Error('Prix par passage invalide.');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : todayParis();
    const quotes = await fs.list('quotes');
    const pending = quotes.filter(x => !x.macId && x.organizationId === org.organizationId).length;
    const n = quoteNumberFor(org, date, pending);
    const schedule = (a.planning || []).map(r => {
      const fr = FREQ_ENUM.includes(r.frequence) ? r.frequence : (r.frequence_texte ? 'custom' : 'weekly');
      const d = monthIdx(r.debut), e = monthIdx(r.fin);
      return { ...(d != null ? { period: makePeriod(d, e ?? d) } : {}), frequency: fr, ...(fr === 'custom' ? { custom: String(r.frequence_texte || '').trim() } : {}) };
    });
    const q = {
      organizationId: org.organizationId, number: n.number, counter: n.counter, date, validUntil: addDays(date, Number.isInteger(a.validite_jours) ? a.validite_jours : 30),
      subject: a.intitule || null, currency: org.currency || 'EUR', client,
      details: { serviceId: a.id_prestation || null, title: String(a.prestation || '').trim(), included: (a.inclus || []).map(s => String(s).trim()).filter(Boolean).join('\n'), pricePerPassage: price, schedule: schedule.length ? schedule : [{ frequency: 'weekly' }] },
      notes: a.notes || null, createdAt: new Date().toISOString(), sentAt: null, macId: null, from: 'claude'
    };
    const id = newId();
    await fs.set(`quotes/${id}`, q);
    const msg = quoteMessage(q, org);
    return { id, numero: q.number, client: client.name, email_client: client.email || null, prix_par_passage: price, valable_jusqu_au: q.validUntil, lien_pdf: await pdfUrl(env, origin, id), objet_mail: msg.subject, message: msg.body, rappel: 'Devis créé mais pas envoyé. Montre-le à l’utilisateur avant tout envoi.' };
  }
  if (name === 'envoyer_devis_email') {
    const [q, org] = await Promise.all([fs.get(`quotes/${a.id}`), loadOrg(fs)]);
    if (!q) throw new Error('Devis introuvable.');
    const msg = quoteMessage(q, org), to = a.a && a.a.length ? a.a : [(q.client || {}).email].filter(Boolean);
    if (!to.length) throw new Error('Pas d’e-mail pour ce client : donne le destinataire.');
    const blob = await quotePdf(q, org), bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const r = await sendMail(env, { to, subject: a.objet || msg.subject, text: a.message || msg.body, attachments: [{ filename: `Devis ${q.number}.pdf`.replace(/[/\\:]/g, '-'), contentType: 'application/pdf', b64: btoa(bin) }] });
    await fs.merge(`quotes/${a.id}`, { sentAt: new Date().toISOString() });
    return { envoye: true, numero: q.number, a: r.to, depuis: r.from };
  }
  if (name === 'lister_devis') {
    const list = (await fs.list('quotes')).sort((x, y) => String(y.createdAt || '').localeCompare(String(x.createdAt || ''))).slice(0, Math.min(50, (a && a.nombre) || 10));
    return { devis: await Promise.all(list.map(async q => ({ id: q.id, numero: q.number, date: q.date, client: (q.client || {}).name, prix_par_passage: (q.details || {}).pricePerPassage, envoye: !!q.sentAt, dans_tournee_mac: !!q.macId, lien_pdf: await pdfUrl(env, origin, q.id) }))) };
  }
  if (name === 'marquer_devis_envoye') {
    const q = await fs.get(`quotes/${a.id}`); if (!q) throw new Error('Devis introuvable.');
    await fs.merge(`quotes/${a.id}`, { sentAt: new Date().toISOString() });
    return { id: a.id, numero: q.number, envoye: true };
  }
  throw new Error('Outil inconnu : ' + name);
}


// ---------- Contrôle complet : données de l'iPhone et base partagée du Mac ----------
// Collections proposées à Claude → collections Firestore
const COLLS = {
  fiches: { col: 'pools', side: 'iphone', label: 'Fiches piscines (clients de la tournée)' },
  planning: { col: 'stops', side: 'iphone', label: 'Passages prévus dans l’agenda' },
  passages: { col: 'visits', side: 'iphone', label: 'Passages effectués (relevés, produits, compte-rendu)' },
  besoins: { col: 'needs', side: 'iphone', label: 'Produits ou matériel à acheter / apporter' },
  produits: { col: 'products', side: 'iphone', label: 'Catalogue de produits (marques et prix)' },
  lignes: { col: 'lines', side: 'iphone', label: 'Lignes à facturer (passages, produits, interventions) par mois' },
  devis_tournee: { col: 'quotes', side: 'iphone', label: 'Devis faits sur l’iPhone ou par ce connecteur' },
  clients: { col: 'mac_clients', side: 'mac', label: 'Clients de Tournée Mac (facturation)' },
  factures_devis: { col: 'mac_docs', side: 'mac', label: 'Factures et devis de Tournée Mac (montants en centimes)' },
  prestations: { col: 'mac_services', side: 'mac', label: 'Prestations du catalogue Tournée Mac (prix en centimes)' },
};
const COLL_ENUM = Object.keys(COLLS);
const SCHEMA_TEXT = `Champs utiles par collection (dates « AAAA-MM-JJ » sauf mention ; écrire seulement les champs à changer) :
- fiches : name (« M. NOM Prénom »), macId (id du client Mac rattaché, posé automatiquement), address, phone, email, price (€ par passage), volume (m³), treatment, filtration, coverage, freqByMonth (12 nombres : passages par semaine de janvier à décembre, 1 = hebdo, 0.5 = toutes les 2 semaines, 0.25 = mensuel, 0 = aucun), prefDays (0 = lundi … 6 = dimanche), duration (min), notes, active (false = fiche archivée).
- planning : poolId, date, order, done…
- passages : poolId, date, notes, readings (relevés), products…
- besoins : poolId, productId, name, qty, unit, status (« todo », « bought », « done »).
- produits : name, pack, packSize, packUnit, kind, variants [{ id, name, price }] (prix de vente par marque/magasin).
- lignes : poolId, month (« AAAA-MM »), date, kind (« passage », « produit », « intervention », « autre »), label, qty, unit, unitPrice (€), source.
- devis_tournee : voir creer_devis ; champs archived, acceptedAt, sentAt.
- clients : name (« NOM Prénom »), civility (« M. », « Mme », « M. et Mme »), address, emails [..], phone, website, registrationNumber, vatin, code.
- factures_devis : kind (« invoice » / « quote »), clientId (id d’un client de « clients »), date et dueDate (millisecondes), state (draft, sent, paid, overdue, void, accepted, declined), paidAt (date du paiement en millisecondes, avec state « paid »), subject, customerNotes, lineItems [{ description, quantity, unitPrice (centimes), unit }]. Le numéro est attribué par le Mac. Une facture émise (état ≠ draft) ne change plus de contenu : seul son état peut changer (ex. paid) ; sinon, faire un avoir.
- prestations : name, description (1re ligne = titre, puis ce qui est inclus), unit, unitPrice (centimes).
Les modifications des collections du Mac sont appliquées par Tournée Mac à sa prochaine ouverture (champ syncError en cas de refus).`;

const HEAVY = new Set(['b64', 'logo', 'logoJpeg', 'photo', 'photoData']);
const slim = d => JSON.parse(JSON.stringify(d, (k, v) => (HEAVY.has(k) ? '[omis]' : v)));
const encPhone = v => Array.isArray(v) ? (v.some(Array.isArray) ? { __a: JSON.stringify(v) } : v.map(encPhone)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encPhone(x)])) : v;
const toMs = s => { if (s == null || s === '') return null; if (typeof s === 'number') return s; const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00Z' : s); return isNaN(d) ? null : d.getTime(); };
const docDate = d => typeof d.date === 'number' ? new Date(d.date).toISOString().slice(0, 10) : (d.date || d.month || '');
const collOf = name => { const c = COLLS[name]; if (!c) throw new Error('Collection inconnue : ' + name + ' (choix : ' + COLL_ENUM.join(', ') + ')'); return c; };
const FORBIDDEN_IPHONE = new Set(['id']);

async function orgId(fs) { const o = await fs.get('mac/org'); return o && o.organizationId || null; }
function macPrepare(name, data) {
  const out = { ...data };
  if (name === 'clients' && (out.name !== undefined || out.civility !== undefined)) {
    const n = normClientName(out.name || '', out.civility);
    if (out.name !== undefined) out.name = n.name || out.name;
    out.civility = n.civility || out.civility || '';
  }
  if (name === 'factures_devis') {
    if (out.date !== undefined) out.date = toMs(out.date);
    if (out.dueDate !== undefined) out.dueDate = toMs(out.dueDate);
    delete out.number; delete out.total; delete out.subTotal; delete out.taxTotal;
  }
  return out;
}

const GENERIC_TOOLS = [
  { name: 'decrire_donnees', description: 'Explique les collections de Tournée et leurs champs (à lire avant creer ou modifier).', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'lister', description: 'Liste les éléments d’une collection de Tournée (iPhone et Mac), du plus récent au plus ancien, avec recherche texte et filtre de dates.',
    inputSchema: { type: 'object', required: ['collection'], properties: { collection: { type: 'string', enum: COLL_ENUM }, recherche: { type: 'string' }, depuis: { type: 'string', description: 'AAAA-MM-JJ' }, jusqu_a: { type: 'string', description: 'AAAA-MM-JJ' }, limite: { type: 'integer', description: 'Défaut 50, max 300' }, inclure_archives: { type: 'boolean' } } }
  },
  { name: 'lire', description: 'Lit un élément complet par son identifiant.', inputSchema: { type: 'object', required: ['collection', 'id'], properties: { collection: { type: 'string', enum: COLL_ENUM }, id: { type: 'string' } } } },
  {
    name: 'creer', description: 'Crée un élément (fiche, ligne à facturer, besoin, produit, client Mac, facture ou devis Mac en brouillon, prestation…). Voir decrire_donnees pour les champs.',
    inputSchema: { type: 'object', required: ['collection', 'donnees'], properties: { collection: { type: 'string', enum: COLL_ENUM }, donnees: { type: 'object' } } }
  },
  {
    name: 'modifier', description: 'Modifie des champs d’un élément existant (seuls les champs donnés changent). Demande l’accord de l’utilisateur avant toute modification importante (prix, facture, suppression de données).',
    inputSchema: { type: 'object', required: ['collection', 'id', 'champs'], properties: { collection: { type: 'string', enum: COLL_ENUM }, id: { type: 'string' }, champs: { type: 'object' } } }
  },
  {
    name: 'supprimer', description: 'Supprime un élément. Fiches : archivées (active = false) plutôt que supprimées. Factures émises : refusé (faire un avoir). Toujours avec l’accord explicite de l’utilisateur.',
    inputSchema: { type: 'object', required: ['collection', 'id'], properties: { collection: { type: 'string', enum: COLL_ENUM }, id: { type: 'string' } } }
  },
];

async function runGeneric(name, a, env) {
  const fs = fsApi(env);
  if (name === 'decrire_donnees') return { collections: Object.fromEntries(Object.entries(COLLS).map(([k, v]) => [k, v.label])), champs: SCHEMA_TEXT };
  const c = collOf(a.collection);
  if (name === 'lister') {
    let list = await fs.list(c.col);
    const org = c.side === 'mac' ? await orgId(fs) : null;
    list = list.filter(d => !d.deleted && (!org || !d.organizationId || d.organizationId === org));
    if (!a.inclure_archives) list = list.filter(d => d.active !== false && !d.archived && !d.demo);
    const q = norm(a.recherche);
    if (q) list = list.filter(d => q.split(' ').every(w => norm(JSON.stringify(slim(d))).includes(w)));
    if (a.depuis) list = list.filter(d => !docDate(d) || docDate(d) >= a.depuis.slice(0, docDate(d).length));
    if (a.jusqu_a) list = list.filter(d => !docDate(d) || docDate(d) <= a.jusqu_a.slice(0, docDate(d).length));
    list.sort((x, y) => String(docDate(y) || y.updatedAt || y.createdAt || '').localeCompare(String(docDate(x) || x.updatedAt || x.createdAt || '')));
    const lim = Math.min(300, Math.max(1, a.limite || 50));
    return { collection: a.collection, nombre: list.length, elements: list.slice(0, lim).map(slim) };
  }
  if (!a.id && name !== 'creer') throw new Error('Identifiant manquant.');
  const path = id => `${c.col}/${id}`;
  if (name === 'lire') { const d = await fs.get(path(a.id)); if (!d) throw new Error('Introuvable.'); return slim(d); }
  if (name === 'creer') {
    const id = newId(), data = a.donnees || {};
    if (c.side === 'iphone') {
      const doc = { ...data };
      FORBIDDEN_IPHONE.forEach(k => delete doc[k]);
      if (a.collection === 'fiches') Object.assign(doc, { active: doc.active !== false, name: normClientName(doc.name || '').full || doc.name || 'Client', freqByMonth: Array.isArray(doc.freqByMonth) && doc.freqByMonth.length === 12 ? doc.freqByMonth : Array(12).fill(0), prefDays: doc.prefDays || [], duration: doc.duration || 45, dims: doc.dims || {}, access: doc.access || {}, equipment: doc.equipment || [], createdAt: Date.now(), incomplete: doc.volume ? false : true });
      if (a.collection === 'lignes' && doc.date && !doc.month) doc.month = String(doc.date).slice(0, 7);
      if (!doc.createdAt) doc.createdAt = Date.now();
      doc.from = 'claude';
      await fs.set(path(id), encPhone(doc));
      return { id, collection: a.collection, cree: slim(doc) };
    }
    const org = await orgId(fs);
    if (!org) throw new Error('Tournée Mac n’a pas encore copié ses réglages.');
    const doc = { ...macPrepare(a.collection, data), organizationId: org, by: 'claude', updatedAt: new Date().toISOString() };
    if (a.collection === 'factures_devis') { doc.kind = doc.kind === 'quote' ? 'quote' : 'invoice'; doc.state = 'draft'; if (!doc.clientId) throw new Error('clientId obligatoire (client de la collection « clients »).'); if (!doc.date) doc.date = Date.now(); }
    await fs.set(path(id), doc);
    return { id, collection: a.collection, cree: slim(doc), note: 'Sera ajouté à Tournée Mac à sa prochaine ouverture' + (a.collection === 'factures_devis' && doc.kind === 'invoice' ? ' (numéro attribué par le Mac).' : '.') };
  }
  const cur = await fs.get(path(a.id));
  if (!cur || cur.deleted) throw new Error('Introuvable.');
  if (name === 'modifier') {
    const ch = { ...(a.champs || {}) };
    delete ch.id;
    if (c.side === 'iphone') {
      if (a.collection === 'fiches' && ch.name) ch.name = normClientName(ch.name).full || ch.name;
      const enc = encPhone(ch);
      await fs.merge(path(a.id), enc);
      return { id: a.id, collection: a.collection, modifie: Object.keys(ch) };
    }
    if (a.collection === 'factures_devis' && cur.kind === 'invoice' && cur.state && cur.state !== 'draft') {
      const keys = Object.keys(ch).filter(k => k !== 'state');
      if (keys.length) throw new Error('Facture émise (' + cur.number + ') : seul l’état peut changer (ex. « paid »). Pour corriger, faire un avoir.');
    }
    const { id: _i, syncError: _e, syncErrorAt: _t, appliedFrom: _f, ...base } = cur;
    const doc = { ...base, ...macPrepare(a.collection, ch), by: 'claude', updatedAt: new Date().toISOString() };
    await fs.set(path(a.id), doc);
    return { id: a.id, collection: a.collection, modifie: Object.keys(ch), note: 'Appliqué par Tournée Mac à sa prochaine ouverture.' };
  }
  if (name === 'supprimer') {
    if (c.side === 'iphone') {
      if (a.collection === 'fiches') { await fs.merge(path(a.id), { active: false }); return { id: a.id, archive: true, note: 'Fiche archivée (active = false), pas supprimée.' }; }
      await fs.del(path(a.id));
      return { id: a.id, supprime: true };
    }
    if (a.collection === 'factures_devis' && cur.kind === 'invoice' && cur.state && cur.state !== 'draft') throw new Error('Facture émise : suppression interdite. Faire un avoir.');
    await fs.set(path(a.id), { organizationId: cur.organizationId || null, deleted: true, by: 'claude', updatedAt: new Date().toISOString() });
    return { id: a.id, supprime: true, note: 'Supprimé dans Tournée Mac à sa prochaine ouverture (refusé si le client a des factures).' };
  }
  throw new Error('Outil inconnu : ' + name);
}

// ---------- Protocole MCP (HTTP « streamable », réponses JSON) ----------
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...extra } });
async function handleRpc(msg, env, origin) {
  const { id, method, params } = msg || {};
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!method) return err(-32600, 'Requête invalide');
  if (id === undefined || id === null || String(method).startsWith('notifications/')) return null; // notification : pas de réponse
  if (method === 'initialize') return ok({ protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'tournee', title: 'Tournée', version: '1.0.0' }, instructions: 'Tournée (pisciniste) : contrôle complet des données de l’appli iPhone (fiches, agenda, passages, besoins, produits, lignes à facturer, devis) et de la base partagée de Tournée Mac (clients, factures, devis, prestations). Lire decrire_donnees avant creer/modifier. Noms des clients : « M. NOM Prénom ». Demander l’accord de l’utilisateur avant toute modification importante ou suppression, et avant tout envoi à un client. Une facture émise ne se modifie pas (avoir).' });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: [...TOOLS, ...GENERIC_TOOLS] });
  if (method === 'tools/call') {
    try {
      const nm = params && params.name, args = (params && params.arguments) || {};
      const out = GENERIC_TOOLS.some(t => t.name === nm) ? await runGeneric(nm, args, env) : await runTool(nm, args, env, origin);
      return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: out });
    } catch (e) {
      return ok({ content: [{ type: 'text', text: 'Erreur : ' + (e && e.message || e) }], isError: true });
    }
  }
  if (method === 'resources/list') return ok({ resources: [] });
  if (method === 'prompts/list') return ok({ prompts: [] });
  return err(-32601, 'Méthode inconnue : ' + method);
}

async function safeEq(a, b) {
  const enc = new TextEncoder(), x = enc.encode(a || ''), y = enc.encode(b || '');
  if (x.length !== y.length) return false;
  let r = 0; for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}


// ---------- Temps de trajet réels (TomTom, trafic en direct et prévu) pour l'appli iPhone ----------
// POST /route  Authorization: Bearer <jeton Firebase de l'utilisateur>  { legs: [{ a: [lat, lng], b: [lat, lng], at: ISO | null }] }
const APP_ORIGINS = ['https://bilalakrout12.github.io', 'tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];
const cors = req => { const o = req.headers.get('origin') || ''; return APP_ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? { 'Access-Control-Allow-Origin': o, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '86400' } : {}; };
const idCache = new Map(), legCache = new Map();
async function appUser(env, idToken) {
  if (!idToken) return null;
  const c = idCache.get(idToken); if (c && c.exp > Date.now()) return c.uid;
  const r = await fetch(`${env.IDT_URL || 'https://identitytoolkit.googleapis.com'}/v1/accounts:lookup?key=${API_KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) });
  const j = await r.json().catch(() => ({}));
  const uid = j.users && j.users[0] && j.users[0].localId;
  if (!uid) return null;
  // Propriétaire ou membre invité seulement (les inscriptions sont ouvertes)
  let ok = uid === env.USER_UID;
  if (!ok) {
    const base = `${env.FIRESTORE_URL || 'https://firestore.googleapis.com/v1'}/projects/${env.PROJECT_ID || 'tournee-10c61'}/databases/(default)/documents/members/${uid}`;
    const m = await fetch(base, { headers: { Authorization: `Bearer ${await googleToken(env)}` } });
    ok = m.ok;
  }
  if (!ok) return null;
  if (idCache.size > 200) idCache.clear();
  idCache.set(idToken, { uid, exp: Date.now() + 10 * 60e3 });
  return uid;
}
async function tomtomLeg(env, a, b, at) {
  const future = at && Date.parse(at) > Date.now() + 5 * 60e3;
  const slot = future ? new Date(Math.floor(Date.parse(at) / 900e3) * 900e3).toISOString() : 'now';
  const key = `${a[0].toFixed(5)},${a[1].toFixed(5)}:${b[0].toFixed(5)},${b[1].toFixed(5)}@${slot}`;
  const c = legCache.get(key); if (c && c.exp > Date.now()) return c.v;
  const u = `${env.TOMTOM_URL || 'https://api.tomtom.com'}/routing/1/calculateRoute/${a[0]},${a[1]}:${b[0]},${b[1]}/json?key=${encodeURIComponent(env.TOMTOM_KEY)}&traffic=true&travelMode=car&routeType=fastest&computeTravelTimeFor=all&departAt=${future ? encodeURIComponent(slot) : 'now'}`;
  const r = await fetch(u);
  if (!r.ok) throw new Error('TomTom ' + r.status);
  const j = await r.json();
  const sm = j.routes && j.routes[0] && j.routes[0].summary;
  if (!sm) throw new Error('TomTom : pas d’itinéraire');
  const v = { min: sm.travelTimeInSeconds / 60, km: sm.lengthInMeters / 1000, delay: (sm.trafficDelayInSeconds || 0) / 60, free: (sm.noTrafficTravelTimeInSeconds || sm.travelTimeInSeconds) / 60, slot };
  if (legCache.size > 2000) legCache.clear();
  legCache.set(key, { v, exp: Date.now() + (future ? 60 : 4) * 60e3 });
  return v;
}
async function routeApi(req, env) {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return new Response('POST attendu', { status: 405, headers: h });
  if (!env.TOMTOM_KEY) return json({ error: 'no_key', message: 'Clé TomTom absente' }, 501, h);
  const uid = await appUser(env, (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!uid) return json({ error: 'unauthorized' }, 401, h);
  let b = {}; try { b = await req.json(); } catch { }
  const legs = (Array.isArray(b.legs) ? b.legs : []).slice(0, 40);
  const ok = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
  const out = [];
  for (let i = 0; i < legs.length; i += 4) {
    const part = await Promise.all(legs.slice(i, i + 4).map(async l => {
      if (!ok(l.a) || !ok(l.b)) return { error: 'coordonnées invalides' };
      try { return await tomtomLeg(env, l.a, l.b, l.at || null); } catch (e) { return { error: String(e.message || e) }; }
    }));
    out.push(...part);
  }
  return json({ legs: out, source: 'tomtom' }, 200, { ...h, 'Cache-Control': 'no-store' });
}


// ---------- Envoi d'e-mails (SMTP avec TLS direct, port 465) ----------
// Serveur SMTP2GO, celui que Gmail utilise déjà pour contact@.
// Secrets : SMTP_USER, SMTP_PASS. Variables : SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_NAME, SMTP_BCC (copie).
const b64 = s => btoa(unescape(encodeURIComponent(s)));
const hdr = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;
const wrap76 = s => s.replace(/.{1,76}/g, m => m + '\r\n');
const addrOk = a => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i.test(String(a || '').trim());
function buildMime({ fromName, from, to, cc, subject, text, html, attachments, inline }) {
  const id = () => 'b' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  const mixed = id(), rel = id(), alt = id();
  const head = [
    `From: ${hdr(fromName)} <${from}>`, `To: ${to.join(', ')}`, ...(cc && cc.length ? [`Cc: ${cc.join(', ')}`] : []),
    `Subject: ${hdr(subject)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id()}@${from.split('@')[1]}>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${mixed}"`
  ].join('\r\n');
  let body = `--${mixed}\r\nContent-Type: multipart/related; boundary="${rel}"\r\n\r\n--${rel}\r\nContent-Type: multipart/alternative; boundary="${alt}"\r\n\r\n`;
  body += `--${alt}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(text))}`;
  body += `--${alt}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(html))}--${alt}--\r\n`;
  (inline || []).forEach(a => { body += `--${rel}\r\nContent-Type: ${a.contentType}\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <${a.cid}>\r\nContent-Disposition: inline; filename="${a.filename}"\r\n\r\n${wrap76(a.b64)}`; });
  body += `--${rel}--\r\n`;
  (attachments || []).forEach(a => { body += `--${mixed}\r\nContent-Type: ${a.contentType || 'application/pdf'}; name="${hdr(a.filename)}"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${hdr(a.filename)}"\r\n\r\n${wrap76(String(a.b64).replace(/\s+/g, ''))}`; });
  body += `--${mixed}--\r\n`;
  return head + '\r\n\r\n' + body;
}
async function smtpSend(env, { rcpt, data }) {
  const sock = connect({ hostname: env.SMTP_HOST || 'mail-eu.smtp2go.com', port: +(env.SMTP_PORT || 465) }, { secureTransport: 'on', allowHalfOpen: false });
  const w = sock.writable.getWriter(), r = sock.readable.getReader(), dec = new TextDecoder();
  let buf = '';
  const read = async () => {
    for (;;) {
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) if (/^\d{3} /.test(lines[i])) { const resp = lines.slice(0, i + 1).join('\n'); buf = lines.slice(i + 1).join('\r\n'); return { code: +lines[i].slice(0, 3), text: resp }; }
      const { value, done } = await r.read(); if (done) throw new Error('Connexion SMTP fermée');
      buf += dec.decode(value, { stream: true });
    }
  };
  const cmd = async (line, ok) => { if (line != null) await w.write(new TextEncoder().encode(line + '\r\n')); const res = await read(); if (!ok.includes(res.code)) throw new Error(`SMTP ${res.code} : ${res.text.slice(0, 200)}`); return res; };
  try {
    await cmd(null, [220]);
    await cmd('EHLO tournee.app', [250]);
    await cmd('AUTH PLAIN ' + b64(`\0${env.SMTP_USER.trim()}\0${env.SMTP_PASS.trim()}`), [235]);
    await cmd(`MAIL FROM:<${env.SMTP_FROM || env.SMTP_USER}>`, [250]);
    for (const a of rcpt) await cmd(`RCPT TO:<${a}>`, [250, 251]);
    await cmd('DATA', [354]);
    const stuffed = data.replace(/\r\n\./g, '\r\n..');
    await w.write(new TextEncoder().encode(stuffed + '\r\n.\r\n'));
    await cmd(null, [250]);
    await cmd('QUIT', [221]).catch(() => { });
  } finally { try { await sock.close(); } catch { } }
}
/** Envoie un e-mail signé (signature et logo de Tournée Mac) ; journal dans users/<uid>/mail_log */
async function sendMail(env, { to, cc, subject, text, attachments, from }) {
  if (!env.SMTP_PASS || !env.SMTP_USER) throw new Error('Envoi d’e-mails non activé (identifiants SMTP2GO absents sur le serveur).');
  to = (to || []).map(x => String(x).trim()).filter(Boolean); cc = (cc || []).map(x => String(x).trim()).filter(Boolean);
  if (!to.length || ![...to, ...cc].every(addrOk)) throw new Error('Adresse e-mail invalide.');
  if (!subject || !text) throw new Error('Objet et message obligatoires.');
  const fs = fsApi(env); const org = (await fs.get('mac/org')) || {};
  // Même mise en forme et même signature que les e-mails écrits dans Gmail
  const fullText = gmailText(text), html = gmailHtml(text);
  const fromAddr = from || env.SMTP_FROM || env.SMTP_USER, fromName = env.SMTP_NAME || org.name || fromAddr;
  const bcc = (env.SMTP_BCC || '').split(',').map(x => x.trim()).filter(addrOk);
  const data = buildMime({ fromName, from: fromAddr, to, cc, subject, text: fullText, html, attachments, inline: [] });
  if (data.length > 18e6) throw new Error('Pièces jointes trop lourdes (max ~13 Mo).');
  const logId = newId();
  try {
    await smtpSend(env, { rcpt: [...new Set([...to, ...cc, ...bcc])], data });
    await fs.set(`mail_log/${logId}`, { to, cc, subject, at: new Date().toISOString(), ok: true, files: (attachments || []).map(a => a.filename) }).catch(() => { });
    return { ok: true, to, cc, from: fromAddr };
  } catch (e) {
    await fs.set(`mail_log/${logId}`, { to, cc, subject, at: new Date().toISOString(), ok: false, error: String(e.message || e) }).catch(() => { });
    throw e;
  }
}
async function sendApi(req, env) {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return new Response('POST attendu', { status: 405, headers: h });
  const uid = await appUser(env, (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!uid || uid !== env.USER_UID) return json({ error: 'unauthorized', message: 'Envoi réservé au compte de l’entreprise.' }, 401, h);
  let b = {}; try { b = await req.json(); } catch { }
  try { return json(await sendMail(env, b), 200, h); }
  catch (e) { return json({ error: 'send_failed', message: String(e.message || e) }, 502, h); }
}

// ---------- Notifications iPhone (voir push.js) ----------
const tomtomOf = env => env.TOMTOM_KEY ? (a, b, at) => tomtomLeg(env, a, b, at) : null;
async function pushApi(req, env) {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return new Response('POST attendu', { status: 405, headers: h });
  const uid = await appUser(env, (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!uid || uid !== env.USER_UID) return json({ error: 'unauthorized', message: 'Réservé au compte de l’entreprise.' }, 401, h);
  let b = {}; try { b = await req.json(); } catch { }
  const fs = fsApi(env);
  try {
    if (b.action === 'key') return json({ key: await publicKey(fs) }, 200, h);
    if (b.action === 'subscribe') { await subscribe(env, fs, b.subscription); return json({ ok: true }, 200, h); }
    if (b.action === 'unsubscribe') { await unsubscribe(fs, b.endpoint); return json({ ok: true }, 200, h); }
    if (b.action === 'day') return json(await sendDayNow(env, fs, tomtomOf(env)), 200, h);
    if (b.action === 'test') return json({ sent: await notify(env, fs, { title: '210,00 € reçus', body: 'Test : voilà à quoi ressemblera un paiement client.', tag: 'test' }) }, 200, h);
    return json({ error: 'bad_action', message: 'Action inconnue.' }, 400, h);
  } catch (e) { return json({ error: 'push', message: String(e.message || e) }, 502, h); }
}

// ---------- Banque (lecture seule, voir bank.js) ----------
/** Adresse et navigateur de l'utilisateur présent, transmis à la banque (DSP2) */
const psuOf = req => { const ip = req.headers.get('cf-connecting-ip'), ua = req.headers.get('user-agent'); return ip && ua ? { 'psu-ip-address': ip, 'psu-user-agent': ua } : undefined; };
async function bankApi(req, env, origin) {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return new Response('POST attendu', { status: 405, headers: h });
  const uid = await appUser(env, (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!uid || uid !== env.USER_UID) return json({ error: 'unauthorized', message: 'Réservé au compte de l’entreprise.' }, 401, h);
  let b = {}; try { b = await req.json(); } catch { }
  const fs = fsApi(env);
  try {
    if (b.action === 'status') return json(await bankStatus(env, fs), 200, h);
    if (!bankReady(env)) return json({ error: 'not_configured', message: 'Liaison bancaire pas encore activée sur le serveur.' }, 501, h);
    if (b.action === 'banks') return json({ banks: await listBanks(env) }, 200, h);
    if (b.action === 'connect') return json({ url: await startAuth(env, { bank: b.bank, redirect: origin + '/bank/callback', state: await sign(env, { k: 'bank', u: uid, exp: nowS() + 1800 }) }) }, 200, h);
    if (b.action === 'credits') return json({ credits: await listCredits(env, fs, b.since, psuOf(req)) }, 200, h);
    if (b.action === 'disconnect') { await disconnect(env, fs); return json({ ok: true }, 200, h); }
    return json({ error: 'bad_action', message: 'Action inconnue.' }, 400, h);
  } catch (e) { return json({ error: e.code || 'bank', message: String(e.message || e) }, 502, h); }
}
const bankPage = (title, text, status = 200) => new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tournée</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.45 -apple-system,system-ui,sans-serif;padding:24px}main{max-width:400px}h1{font-size:26px;letter-spacing:-.02em;margin:0 0 10px}p{margin:0}</style></head><body><main><h1>${htmlEsc(title)}</h1><p>${htmlEsc(text)}</p></main></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
async function bankCallback(url, env) {
  const st = await unsign(env, url.searchParams.get('state'));
  if (!st || st.k !== 'bank' || st.u !== env.USER_UID) return bankPage('Lien expiré', 'Relance la connexion de la banque depuis Tournée Mac.', 400);
  if (url.searchParams.get('error')) return bankPage('Connexion annulée', 'Ta banque n’a pas été reliée. Tu peux recommencer depuis Tournée Mac.', 400);
  try { await finishAuth(env, fsApi(env), url.searchParams.get('code') || ''); return bankPage('Banque reliée', 'Tu peux fermer cette page et revenir dans Tournée Mac.'); }
  catch (e) { return bankPage('Connexion impossible', String(e.message || e), 502); }
}

// ---------- Connexion OAuth (Claude) ----------
// Sans base de données : identifiants clients, codes et jetons sont signés (HMAC, clé dérivée de MCP_TOKEN).
const API_KEY = 'AIzaSyDvG1t3IAzbsNyVKGy9-XkX6-LEnmv6eJ8'; // clé web publique de Firebase (déjà dans l'appli iPhone)
const enc8 = s => new TextEncoder().encode(s);
async function sign(env, obj) {
  const body = b64urlStr(JSON.stringify(obj));
  const key = await crypto.subtle.importKey('raw', enc8('oauth:' + env.MCP_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return body + '.' + b64url(await crypto.subtle.sign('HMAC', key, enc8(body)));
}
async function unsign(env, tok) {
  const [body, sig] = String(tok || '').split('.');
  if (!body || !sig) return null;
  const key = await crypto.subtle.importKey('raw', enc8('oauth:' + env.MCP_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const good = b64url(await crypto.subtle.sign('HMAC', key, enc8(body)));
  if (!(await safeEq(good, sig))) return null;
  try {
    const o = JSON.parse(new TextDecoder().decode(b64bytes(body.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((body.length + 3) % 4))));
    if (o.exp && o.exp < Math.floor(Date.now() / 1000)) return null;
    return o;
  } catch { return null; }
}
const nowS = () => Math.floor(Date.now() / 1000);
const htmlEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loginPage = (params, error) => new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tournée · Autoriser Claude</title>
<style>:root{color-scheme:light dark;--bg:#fff;--fg:#17191C;--muted:#62666D;--surface:#F4F5F7;--line:#DDE0E4;--bad:#C62828}@media (prefers-color-scheme:dark){:root{--bg:#000;--fg:#F2F3F5;--muted:#9DA1A8;--surface:#141517;--line:#2C2F33;--bad:#FF6B6B}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.45 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;padding:24px max(16px,env(safe-area-inset-left))}
main{width:100%;max-width:380px;display:grid;gap:18px}h1{font-size:28px;letter-spacing:-.025em;margin:0}p{margin:0;color:var(--muted)}
form{display:grid;gap:12px}label{display:grid;gap:6px;font-size:14px;color:var(--muted)}input{font:inherit;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--fg)}
button{font:inherit;font-weight:600;padding:13px;border-radius:999px;border:0;background:var(--fg);color:var(--bg);cursor:pointer}.err{color:var(--bad);background:var(--surface);padding:10px 12px;border-radius:12px}</style></head>
<body><main><h1>Tournée</h1><p>Claude demande l’accès complet à tes données Tournée (fiches, agenda, facturation, devis). Connecte-toi avec ton compte Tournée pour l’autoriser.</p>
${error ? `<p class="err">${htmlEsc(error)}</p>` : ''}
<form method="post" action="/authorize">${Object.entries(params).map(([k, v]) => `<input type="hidden" name="${htmlEsc(k)}" value="${htmlEsc(v)}">`).join('')}
<label>E-mail<input name="email" type="email" autocomplete="username" required></label>
<label>Mot de passe<input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit">Autoriser Claude</button></form></main></body></html>`, { status: error ? 401 : 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } });
const AUTH_KEYS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];

async function oauth(req, env, url) {
  const origin = url.origin, p = url.pathname;
  if (p.startsWith('/.well-known/oauth-protected-resource')) return json({ resource: origin + '/mcp', authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'Tournée' });
  if (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/openid-configuration') return json({ issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token', registration_endpoint: origin + '/register', response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['tournee'] });
  if (p === '/register' && req.method === 'POST') {
    let b = {}; try { b = await req.json(); } catch { }
    const uris = (Array.isArray(b.redirect_uris) ? b.redirect_uris : []).filter(u => /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u));
    if (!uris.length) return json({ error: 'invalid_redirect_uri' }, 400);
    const client_id = await sign(env, { k: 'client', r: uris, n: String(b.client_name || '').slice(0, 80) });
    return json({ client_id, client_name: b.client_name || 'Claude', redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_id_issued_at: nowS() }, 201);
  }
  if (p === '/authorize') {
    const src = req.method === 'POST' ? new URLSearchParams(await req.text()) : url.searchParams;
    const params = Object.fromEntries(AUTH_KEYS.map(k => [k, src.get(k) || '']).filter(([, v]) => v));
    const client = await unsign(env, params.client_id);
    if (!client || client.k !== 'client' || !client.r.includes(params.redirect_uri)) return new Response('Application non reconnue (client_id ou redirect_uri).', { status: 400 });
    if (params.response_type !== 'code' || params.code_challenge_method !== 'S256' || !params.code_challenge) return new Response('Requête OAuth invalide (PKCE S256 requis).', { status: 400 });
    if (req.method !== 'POST') return loginPage(params);
    const email = src.get('email') || '', password = src.get('password') || '';
    const r = await fetch(`${env.IDT_URL || 'https://identitytoolkit.googleapis.com'}/v1/accounts:signInWithPassword?key=${API_KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: false }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.localId) return loginPage(params, 'E-mail ou mot de passe incorrect.');
    if (j.localId !== env.USER_UID) return loginPage(params, 'Ce compte n’a pas accès à ce connecteur.');
    const code = await sign(env, { k: 'code', c: params.client_id, r: params.redirect_uri, cc: params.code_challenge, u: j.localId, exp: nowS() + 300 });
    const to = new URL(params.redirect_uri); to.searchParams.set('code', code); if (params.state) to.searchParams.set('state', params.state);
    return Response.redirect(to.toString(), 302);
  }
  if (p === '/token' && req.method === 'POST') {
    const ct = req.headers.get('content-type') || '';
    const f = ct.includes('json') ? new URLSearchParams(Object.entries(await req.json().catch(() => ({})))) : new URLSearchParams(await req.text());
    const issue = async (u, c) => json({ access_token: await sign(env, { k: 'access', u, exp: nowS() + 86400 }), token_type: 'Bearer', expires_in: 86400, refresh_token: await sign(env, { k: 'refresh', u, c, exp: nowS() + 90 * 86400 }), scope: 'tournee' }, 200, { 'Cache-Control': 'no-store' });
    if (f.get('grant_type') === 'authorization_code') {
      const code = await unsign(env, f.get('code'));
      if (!code || code.k !== 'code' || code.r !== f.get('redirect_uri') || (f.get('client_id') && code.c !== f.get('client_id'))) return json({ error: 'invalid_grant' }, 400);
      const ver = f.get('code_verifier') || '';
      const dig = b64url(await crypto.subtle.digest('SHA-256', enc8(ver)));
      if (!(await safeEq(dig, code.cc))) return json({ error: 'invalid_grant', error_description: 'PKCE' }, 400);
      return issue(code.u, code.c);
    }
    if (f.get('grant_type') === 'refresh_token') {
      const rt = await unsign(env, f.get('refresh_token'));
      if (!rt || rt.k !== 'refresh' || rt.u !== env.USER_UID) return json({ error: 'invalid_grant' }, 400);
      return issue(rt.u, rt.c);
    }
    return json({ error: 'unsupported_grant_type' }, 400);
  }
  return null;
}

export default {
  /** Tâches automatiques (voir [triggers] dans wrangler.toml) : message du matin, lecture du compte bancaire */
  async scheduled(event, env, ctx) {
    const day = String(event.cron || '').startsWith('*/15'), name = day ? 'Matin' : 'Banque', fs = fsApi(env);
    const job = day ? morning(env, fs, tomtomOf(env), new Date(event.scheduledTime || Date.now())) : checkPayments(env, fs);
    ctx.waitUntil(job.then(r => console.log(name, JSON.stringify(r)), e => console.log(name, String(e && e.message || e))));
  },
  async fetch(req, env0) {
    // Jeton nettoyé : un copier-coller peut ajouter un retour à la ligne ou des espaces
    const env = { ...env0, MCP_TOKEN: String(env0.MCP_TOKEN || '').trim() };
    const url = new URL(req.url), origin = url.origin;
    if (!env.MCP_TOKEN || env.MCP_TOKEN.length < 24 || !env.FIREBASE_SA || !env.USER_UID) return new Response('Connecteur Tournée : configuration incomplète (MCP_TOKEN, FIREBASE_SA, USER_UID).', { status: 500 });
    if (req.method === 'OPTIONS' && url.pathname !== '/route' && url.pathname !== '/send' && url.pathname !== '/bank' && url.pathname !== '/push') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'pdf' && parts[1] && req.method === 'GET') {
      const id = decodeURIComponent(parts[1]);
      if (!(await safeEq(url.searchParams.get('sig'), await hmac(env, 'pdf:' + id)))) return new Response('Lien invalide', { status: 403 });
      try {
        const fs = fsApi(env);
        const [q, org] = await Promise.all([fs.get(`quotes/${id}`), loadOrg(fs)]);
        if (!q) return new Response('Devis introuvable', { status: 404 });
        const blob = await quotePdf(q, org);
        const name = `Devis ${q.number}.pdf`.replace(/[/\\:"]/g, '-');
        return new Response(blob, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store' } });
      } catch (e) { return new Response('Erreur : ' + (e && e.message || e), { status: 500 }); }
    }
    if (url.pathname === '/route') return routeApi(req, env);
    if (url.pathname === '/send') return sendApi(req, env);
    if (url.pathname === '/push') return pushApi(req, env);
    if (url.pathname === '/bank') return bankApi(req, env, origin);
    if (url.pathname === '/bank/callback' && req.method === 'GET') return bankCallback(url, env);
    const o = await oauth(req, env, url);
    if (o) return o;
    if (url.pathname === '/mcp') {
      const auth = req.headers.get('authorization') || '';
      const tok = await unsign(env, auth.replace(/^Bearer\s+/i, ''));
      if (!tok || tok.k !== 'access' || tok.u !== env.USER_UID) return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401, headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` } });
      if (req.method === 'GET') return new Response('Méthode non prise en charge', { status: 405, headers: { Allow: 'POST' } });
      if (req.method === 'DELETE') return new Response(null, { status: 204 });
      if (req.method !== 'POST') return new Response('Méthode non prise en charge', { status: 405 });
      let body; try { body = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } }, 400); }
      if (Array.isArray(body)) { const out = (await Promise.all(body.map(m => handleRpc(m, env, origin)))).filter(Boolean); return out.length ? json(out) : new Response(null, { status: 202 }); }
      const out = await handleRpc(body, env, origin);
      return out ? json(out) : new Response(null, { status: 202 });
    }
    if (parts[0] === 'mcp') return new Response('Adresse remplacée : utilise https://' + url.host + '/mcp (connexion par compte Tournée).', { status: 410 });
    if (url.pathname === '/') return new Response('Connecteur Tournée en ligne.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    return new Response('Introuvable', { status: 404 });
  }
};
