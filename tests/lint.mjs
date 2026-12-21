// Lint de l'appli iPhone (scripts dans index.html), du service worker et du connecteur.
// Règles orientées bugs (variables non déclarées, clés en double, code mort), pas le style.
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import { inlineScripts } from './support/load-app.mjs';

const BROWSER = ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'IDBKeyRange', 'location', 'history', 'console',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'queueMicrotask', 'fetch', 'URL',
  'URLSearchParams', 'Blob', 'File', 'FileReader', 'Image', 'Intl', 'TextEncoder', 'TextDecoder', 'btoa', 'atob', 'crypto', 'structuredClone',
  'matchMedia', 'getComputedStyle', 'Event', 'CustomEvent', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'performance',
  'AbortController', 'caches', 'self', 'HTMLElement', 'Node', 'DOMParser', 'OffscreenCanvas', 'createImageBitmap', 'ImageData', 'Headers',
  'Request', 'Response', 'CompressionStream', 'DecompressionStream', 'escape', 'unescape', 'globalThis', 'screen', 'innerWidth', 'innerHeight',
  'devicePixelRatio', 'scrollTo', 'addEventListener', 'DataView', 'alert', 'confirm', 'prompt', 'clients', 'firebase', 'L', 'Notification'];
const globals = Object.fromEntries(BROWSER.map(g => [g, 'readonly']));
const rules = {
  'no-undef': 'error', 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }], 'no-redeclare': 'error',
  'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-self-assign': 'error', 'no-dupe-else-if': 'error', 'no-duplicate-case': 'error',
  'no-unsafe-finally': 'error', 'no-cond-assign': ['error', 'except-parens'], 'no-loss-of-precision': 'error', 'no-unsafe-optional-chaining': 'error',
  'no-unsafe-negation': 'error', 'use-isnan': 'error', 'valid-typeof': 'error', 'no-global-assign': 'error', 'no-func-assign': 'error',
  'no-sparse-arrays': 'error', 'no-self-compare': 'error', 'no-async-promise-executor': 'error', 'no-const-assign': 'error', 'no-dupe-args': 'error',
  'no-empty-pattern': 'error', 'no-invalid-regexp': 'error', 'no-obj-calls': 'error', 'no-unexpected-multiline': 'error', 'getter-return': 'error',
  'no-setter-return': 'error', 'no-compare-neg-zero': 'error', 'no-unused-labels': 'error', 'prefer-const': ['error', { destructuring: 'all' }], 'no-var': 'error',
};
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    { languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals }, rules },
    { files: ['cloud/**'], languageOptions: { sourceType: 'module' } },
  ],
});

const root = new URL('../', import.meta.url);
const sources = [
  ...inlineScripts().map((code, i) => ({ name: `index.html (script ${i + 1})`, code })),
  { name: 'sw.js', code: readFileSync(new URL('sw.js', root), 'utf8') },
  { name: 'cloud/worker.js', code: readFileSync(new URL('cloud/worker.js', root), 'utf8'), filePath: 'cloud/worker.js' },
  { name: 'cloud/bank.js', code: readFileSync(new URL('cloud/bank.js', root), 'utf8'), filePath: 'cloud/bank.js' },
  { name: 'cloud/push.js', code: readFileSync(new URL('cloud/push.js', root), 'utf8'), filePath: 'cloud/push.js' },
  { name: 'cloud/day.js', code: readFileSync(new URL('cloud/day.js', root), 'utf8'), filePath: 'cloud/day.js' },
];
let problems = 0;
for (const s of sources) {
  const [res] = await eslint.lintText(s.code, { filePath: s.filePath });
  for (const m of res.messages) {
    problems++;
    console.log(`${s.name}:${m.line}:${m.column}  ${m.message}  (${m.ruleId || 'syntaxe'})`);
  }
}
// Le service worker doit exister pour de bon et porter la même version que l'appli (sinon plus d'appli hors ligne)
const appV = (readFileSync(new URL('index.html', root), 'utf8').match(/APP_VERSION = '([\d.]+)'/) || [])[1];
const swV = (sources.find(s => s.name === 'sw.js').code.match(/VERSION = 'tournee-v([\d.]+)'/) || [])[1];
if (!appV || appV !== swV) { problems++; console.log(`sw.js : version « ${swV || 'absente'} » au lieu de « ${appV} »`); }
console.log(problems ? `\n${problems} problème(s)` : 'Lint : aucun problème');
process.exit(problems ? 1 : 0);
