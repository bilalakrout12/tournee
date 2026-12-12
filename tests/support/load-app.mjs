// Charge les scripts de l'appli iPhone (index.html) hors navigateur, pour les tests unitaires.
import { readFileSync } from 'node:fs';

export const INDEX = new URL('../../index.html', import.meta.url);
export const html = () => readFileSync(INDEX, 'utf8');

/** Le module de calcul `L` (balise <script id="logic">), sans DOM */
export function loadLogic() {
  const m = /<script id="logic">([\s\S]*?)<\/script>/.exec(html());
  if (!m) throw new Error('Balise <script id="logic"> introuvable dans index.html');
  // Même contexte JS que les tests (sinon les tableaux et objets n'ont pas le même prototype)
  const win = {};
  new Function('window', `${m[1]}\n//# sourceURL=index.html#logic`)(win);
  return win.L;
}

/** Tous les scripts en ligne, dans l'ordre (pour le lint) */
export const inlineScripts = () => [...html().matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]);
