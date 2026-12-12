// Permet d'importer le code TypeScript de Tournée Mac dans les tests Node :
// alias « src/… » → mac/src/…, et faux modules pour Tauri, le cloud et nanoid.
const MAC = new URL('../../mac/src/', import.meta.url);
const MOCKS = { '@tauri-apps/api/core': 'tauri.mjs', 'src/utils/cloud': 'cloud.mjs', nanoid: 'nanoid.mjs', '@react-pdf/renderer': 'react-pdf.mjs' };
export async function resolve(spec, ctx, next) {
  if (MOCKS[spec]) return { url: new URL(`./mac-mocks/${MOCKS[spec]}`, import.meta.url).href, shortCircuit: true };
  if (spec.startsWith('src/')) return { url: new URL(spec.slice(4) + '.ts', MAC).href, shortCircuit: true };
  // Imports relatifs sans extension entre fichiers TypeScript du Mac
  if (/^\.\.?\//.test(spec) && ctx.parentURL && ctx.parentURL.startsWith(MAC.href) && !/\.[cm]?[jt]sx?$/.test(spec)) {
    return { url: new URL(spec + '.ts', ctx.parentURL).href, shortCircuit: true };
  }
  return next(spec, ctx);
}
