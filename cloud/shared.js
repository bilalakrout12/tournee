// Règles partagées avec Tournée iPhone (index.html) et Tournée Mac (mac/src/utils/names.ts, quote.ts).
// Les tests (tests/unit/shared.test.mjs et tests/e2e) vérifient que les trois copies donnent le même résultat.

export const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
// Périodes des devis d’entretien : mois seuls, l’année est ignorée (le devis vaut chaque année).
// Stockées « AAAA-MM » (2000, ou 2001 pour une fin qui passe le 1er janvier) pour rester compatibles.
export const monthIdx = v => { const m = /^(?:\d{4}-)?(\d{1,2})$/.exec(String(v ?? '').trim().slice(0, 7)); if (!m) return null; const i = +m[1] - 1; return i >= 0 && i <= 11 ? i : null; };
export const makePeriod = (a, b = a) => { const mm = m => String(m + 1).padStart(2, '0'); return ['2000-' + mm(a), (b < a ? '2001-' : '2000-') + mm(b)]; };
export function quotePeriod(p) {
  const a = monthIdx(p && p[0]); if (a == null) return '';
  const b = monthIdx(p[1]) ?? a, an = MONTHS_FR[a], from = w => (/^[aeiouyéèêàâîôû]/i.test(w) ? `D'${w}` : `De ${w}`);
  return a === b ? an[0].toUpperCase() + an.slice(1) : `${from(an)} à ${MONTHS_FR[b]}`;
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
export function normClientName(rawName, rawCiv) {
  const c1 = civOf(rawName), c0 = civOf((rawCiv || '') + ' ');
  const civility = c1.civ || c0.civ || '';
  const rest = c1.rest.replace(/\s*,\s*/g, ' ').trim();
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
