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
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function quotePeriod(p) {
  if (!p || !p[0]) return '';
  const pm = v => { const m = /^(\d{4})-(\d{2})/.exec(v || ''); return m ? { y: +m[1], m: +m[2] - 1 } : null; };
  const a = pm(p[0]), b = pm(p[1]) || a; if (!a || !b) return '';
  const an = MONTHS_FR[a.m], bn = MONTHS_FR[b.m], from = w => (/^[aeiouyéèêàâîôû]/i.test(w) ? `D'${w}` : `De ${w}`);
  if (a.y === b.y && a.m === b.m) return an[0].toUpperCase() + an.slice(1) + ' ' + a.y;
  if (a.y === b.y) return `${from(an)} à ${bn} ${b.y}`;
  return `${from(an)} ${a.y} à ${bn} ${b.y}`;
}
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
  const vars = { '{civilite}': c.civility || '', '{nom}': c.name || '', '{numero}': q.number, '{montant}': moneyFr((q.details || {}).pricePerPassage, q.currency), '{echeance}': q.validUntil ? shortFr(q.validUntil) : '', '{prestation}': (q.details || {}).title || '', '{entreprise}': org.name || '', '{mois}': '' };
  const fill = s => Object.entries(vars).reduce((a, [k, v]) => a.split(k).join(v), String(s || '')).replace(/ {2,}/g, ' ').replace(/Bonjour ,/, 'Bonjour,');
  return { subject: fill(t.quoteSubject || 'Devis {numero} – {entreprise}'), body: fill(t.quoteBody || 'Bonjour {civilite} {nom},\n\nVoici votre devis n° {numero}.\n\nBonne journée,\n{entreprise}') };
}


// Noms de clients au format « M. NOM Prénom » (civilité à part si le support la gère)
const NAME_CIV = [
  [/^(?:m(?:onsieur)?|mr)\.?\s*(?:et|&|and|\+)\s*(?:mme|madame|mrs|ms)\.?(?:\s+|$)/i, 'M. et Mme'],
  [/^(?:mme|madame|mrs|ms)\.?(?:\s+|$)/i, 'Mme'],
  [/^(?:mlle|mademoiselle|miss)\.?(?:\s+|$)/i, 'Mlle'],
  [/^(?:monsieur|mr|m)\.?(?:\s+|$)/i, 'M.'],
];
const NAME_ORG = /\b(sas|sasu|sarl|sci|sa|eurl|snc|scp|ltd|gmbh|bv|inc|succession|indivision|soci[ée]t[ée]|syndic|copropri[ée]t[ée]|r[ée]sidence|h[ôo]tel|camping|association|mairie|domaine|villa|mas|bastide|ch[âa]teau|golf|club|agence|conciergerie|test)\b/i;
function civOf(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  for (const [re, c] of NAME_CIV) { const m = t.match(re); if (m && (m[0].length === t.length || /\s$/.test(m[0]))) return { civ: c, rest: t.slice(m[0].length).trim() }; }
  return { civ: '', rest: t };
}
const capWord = w => /^(&|et|and|\+)$/i.test(w) ? (w.toLowerCase() === 'and' ? '&' : w.toLowerCase()) : w.split(/([-'’])/).map(p => /^[-'’]$/.test(p) || !p ? p : p.charAt(0).toLocaleUpperCase('fr-FR') + p.slice(1).toLocaleLowerCase('fr-FR')).join('');
const isUpperWord = w => /\p{L}{2,}/u.test(w) && w === w.toLocaleUpperCase('fr-FR');
/** → { civility, name, full, ambiguous, org } ; civility existante utilisée si le nom n'en contient pas */
function normClientName(rawName, rawCiv) {
  const c1 = civOf(rawName), c0 = civOf((rawCiv || '') + ' ');
  const civility = c1.civ || c0.civ || '';
  let rest = c1.rest.replace(/\s*,\s*/g, ' ').trim();
  if (!rest) return { civility, name: '', full: civility, ambiguous: true, org: false };
  if (NAME_ORG.test(rest)) { const name = rest; return { civility: '', name, full: name, ambiguous: false, org: true }; }
  const words = rest.split(' ');
  let fam = [], first = [], ambiguous = false;
  const up = words.map(isUpperWord);
  if (up.some(Boolean)) {
    // Mots en capitales = nom de famille (où qu'ils soient), le reste = prénom(s)
    words.forEach((w, i) => (up[i] && !/^(&|ET)$/.test(w) ? fam : first).push(w));
    if (!fam.length) { fam = [words[0]]; first = words.slice(1); }
  } else if (words.length === 1) {
    fam = words;
  } else {
    // Rien en capitales : on suppose « Prénom Nom » (à vérifier)
    fam = [words[words.length - 1]]; first = words.slice(0, -1); ambiguous = true;
  }
  const name = [fam.map(w => w.toLocaleUpperCase('fr-FR')).join(' '), first.map(capWord).join(' ')].filter(Boolean).join(' ');
  return { civility, name, full: [civility, name].filter(Boolean).join(' '), ambiguous, org: false };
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
const dec = v => Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? (typeof v.__a === 'string' && Object.keys(v).length === 1 ? JSON.parse(v.__a) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]))) : v;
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
          items: { type: 'object', properties: { debut: { type: 'string', description: 'Mois AAAA-MM' }, fin: { type: 'string', description: 'Mois AAAA-MM' }, frequence: { type: 'string', enum: FREQ_ENUM, description: 'weekly = 1 fois par semaine, biweekly = toutes les 2 semaines, monthly = 1 fois par mois, custom = texte libre' }, frequence_texte: { type: 'string' } } }
        },
        intitule: { type: 'string', description: 'Facultatif, ex. « Entretien de piscine – saison 2027 »' },
        date: { type: 'string', description: 'AAAA-MM-JJ, défaut : aujourd’hui' },
        validite_jours: { type: 'integer', description: 'Défaut : 30' },
        notes: { type: 'string', description: 'Imprimées sous le planning' }
      }
    }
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
    const mac = ((cl && cl.list) || []).map(c => ({ source: 'Tournée Mac', id_mac: c.id, nom: c.name, civilite: c.civility || '', adresse: c.address || '', email: c.email || '', telephone: c.phone || '' }));
    const fiches = pools.filter(p => !p.demo && p.name).map(p => { const nn = normClientName(p.name); return { source: 'fiche iPhone', id_mac: p.ardoiseId || null, nom: nn.name || p.name, civilite: nn.civility, adresse: p.address || '', email: p.email || '', telephone: p.phone || '' }; });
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
      const ok = m => /^\d{4}-\d{2}$/.test(m || '');
      return { ...(ok(r.debut) ? { period: [r.debut, ok(r.fin) ? r.fin : r.debut] } : {}), frequency: fr, ...(fr === 'custom' ? { custom: String(r.frequence_texte || '').trim() } : {}) };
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

// ---------- Protocole MCP (HTTP « streamable », réponses JSON) ----------
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...extra } });
async function handleRpc(msg, env, origin) {
  const { id, method, params } = msg || {};
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!method) return err(-32600, 'Requête invalide');
  if (id === undefined || id === null || String(method).startsWith('notifications/')) return null; // notification : pas de réponse
  if (method === 'initialize') return ok({ protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'tournee', title: 'Tournée', version: '1.0.0' }, instructions: 'Tournée (piscinier) : chercher_clients et lister_prestations pour préparer, creer_devis pour créer un devis numéroté. Ne jamais envoyer un devis au client sans l’accord explicite de l’utilisateur.' });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: TOOLS });
  if (method === 'tools/call') {
    try {
      const out = await runTool(params && params.name, (params && params.arguments) || {}, env, origin);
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

export default {
  async fetch(req, env0) {
    // Jeton nettoyé : un copier-coller peut ajouter un retour à la ligne ou des espaces
    const env = { ...env0, MCP_TOKEN: String(env0.MCP_TOKEN || '').trim() };
    const url = new URL(req.url), origin = url.origin;
    if (!env.MCP_TOKEN || env.MCP_TOKEN.length < 24 || !env.FIREBASE_SA || !env.USER_UID) return new Response('Connecteur Tournée : configuration incomplète (MCP_TOKEN, FIREBASE_SA, USER_UID).', { status: 500 });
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
    if (parts[0] === 'mcp' && (await safeEq(decodeURIComponent(parts[1] || '').trim(), env.MCP_TOKEN))) {
      if (req.method === 'GET') return new Response('Méthode non prise en charge', { status: 405, headers: { Allow: 'POST' } });
      if (req.method === 'DELETE') return new Response(null, { status: 204 });
      if (req.method !== 'POST') return new Response('Méthode non prise en charge', { status: 405 });
      let body; try { body = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } }, 400); }
      if (Array.isArray(body)) { const out = (await Promise.all(body.map(m => handleRpc(m, env, origin)))).filter(Boolean); return out.length ? json(out) : new Response(null, { status: 202 }); }
      const out = await handleRpc(body, env, origin);
      return out ? json(out) : new Response(null, { status: 202 });
    }
    if (url.pathname === '/') return new Response('Connecteur Tournée en ligne.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    return new Response('Introuvable', { status: 404 });
  }
};
