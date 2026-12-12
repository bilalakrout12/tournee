# Tests de Tournée

Lancés automatiquement à chaque modification par l'action GitHub « Qualité » (`.github/workflows/qualite.yml`).

| Dossier | Ce qui est testé |
| --- | --- |
| `unit/logic.test.mjs` | Calculs de l'appli iPhone (module `L` de `index.html`) : dates, semaines ISO, trajets, journée, ordre de tournée, doses, planification de la semaine, matériel |
| `unit/shared.test.mjs` | Règles en double (noms « M. NOM Prénom », périodes des devis sans année) : Mac = connecteur |
| `unit/mac-sync.test.mjs` | Base partagée de Tournée Mac (`mac/src/utils/sync.ts`) : envoi, modifications venues de Claude ou de l'iPhone, refus (facture émise, client lié), suppressions |
| `unit/mac-import.test.mjs` | Reprise sur le Mac des devis faits sur l'iPhone (`mac/src/utils/remote.ts`) |
| `cloud/worker.test.mjs` | Connecteur (`cloud/worker.js`) : OAuth, outils MCP, PDF signés, trajets TomTom, envoi d'e-mails, garde-fous |
| `e2e/app.test.mjs` | Appli iPhone dans Chromium (taille iPhone) avec un faux Firebase : connexion, onglets, fiches, heure de départ, devis, e-mail direct, synchronisation, règles identiques à celles du connecteur |
| `lint.mjs` | Lint orienté bugs des scripts de `index.html`, de `sw.js` et du connecteur |

Côté Mac, l'action vérifie aussi le TypeScript, le lint (oxlint) et le code Rust (clippy).

## Lancer en local

```sh
cd tests
npm install
npx playwright install chromium
npm test            # tout
npm run test:unit   # une partie seulement : lint, test:unit, test:cloud, test:e2e
```

Aucun test n'utilise le réseau : Google, Firestore, TomTom et le serveur d'e-mails sont simulés (`support/`).
L'appli iPhone expose ses internes aux tests seulement si la page de test définit `window.__tourneeTest` avant le chargement ; en production, rien n'est exposé.
