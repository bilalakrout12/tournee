// Noms de clients uniformisés : civilité à part (M., Mme, M. et Mme, Mlle) et nom « NOM Prénom ».
// Même règle que Tournée iPhone et le connecteur Claude.

const NAME_CIV: [RegExp, string][] = [
  [/^(?:m(?:onsieur)?|mr)\.?\s*(?:et|&|and|\+)\s*(?:mme|madame|mrs|ms)\.?(?:\s+|$)/i, "M. et Mme"],
  [/^(?:mme|madame|mrs|ms)\.?(?:\s+|$)/i, "Mme"],
  [/^(?:mlle|mademoiselle|miss)\.?(?:\s+|$)/i, "Mlle"],
  [/^(?:monsieur|mr|m)\.?(?:\s+|$)/i, "M."],
];
const NAME_ORG =
  /\b(sas|sasu|sarl|sci|sa|eurl|snc|scp|ltd|gmbh|bv|inc|succession|indivision|soci[ée]t[ée]|syndic|copropri[ée]t[ée]|r[ée]sidence|h[ôo]tel|camping|association|mairie|domaine|villa|mas|bastide|ch[âa]teau|golf|club|agence|conciergerie|test)\b/i;

const civOf = (s: string) => {
  const t = String(s || "").trim().replace(/\s+/g, " ");
  for (const [re, c] of NAME_CIV) {
    const m = t.match(re);
    if (m && (m[0].length === t.length || /\s$/.test(m[0]))) return { civ: c, rest: t.slice(m[0].length).trim() };
  }
  return { civ: "", rest: t };
};
const capWord = (w: string) =>
  /^(&|et|and|\+)$/i.test(w)
    ? w.toLowerCase() === "and"
      ? "&"
      : w.toLowerCase()
    : w
        .split(/([-'’])/)
        .map((p) =>
          /^[-'’]$/.test(p) || !p ? p : p.charAt(0).toLocaleUpperCase("fr-FR") + p.slice(1).toLocaleLowerCase("fr-FR"),
        )
        .join("");
const isUpperWord = (w: string) => /\p{L}{2,}/u.test(w) && w === w.toLocaleUpperCase("fr-FR");

export type NormalizedName = { civility: string; name: string; full: string; ambiguous: boolean; org: boolean };

/** Civilité tirée du nom (sinon de la civilité existante), nom au format « NOM Prénom » */
export const normClientName = (rawName: string, rawCiv?: string | null): NormalizedName => {
  const c1 = civOf(rawName);
  const c0 = civOf(`${rawCiv || ""} `);
  const civility = c1.civ || c0.civ || "";
  const rest = c1.rest.replace(/\s*,\s*/g, " ").trim();
  if (!rest) return { civility, name: "", full: civility, ambiguous: true, org: false };
  if (NAME_ORG.test(rest)) return { civility: "", name: rest, full: rest, ambiguous: false, org: true };
  const words = rest.split(" ");
  let fam: string[] = [];
  let first: string[] = [];
  let ambiguous = false;
  const up = words.map(isUpperWord);
  if (up.some(Boolean)) {
    words.forEach((w, i) => (up[i] && !/^(&|ET)$/.test(w) ? fam : first).push(w));
    if (!fam.length) {
      fam = [words[0]];
      first = words.slice(1);
    }
  } else if (words.length === 1) {
    fam = words;
  } else {
    fam = [words[words.length - 1]];
    first = words.slice(0, -1);
    ambiguous = true;
  }
  const name = [fam.map((w) => w.toLocaleUpperCase("fr-FR")).join(" "), first.map(capWord).join(" ")]
    .filter(Boolean)
    .join(" ");
  return { civility, name, full: [civility, name].filter(Boolean).join(" "), ambiguous, org: false };
};

export const fullClientName = (c: { civility?: string | null; name?: string | null }) =>
  [c.civility, c.name].filter(Boolean).join(" ");
