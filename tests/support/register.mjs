// Chargeurs pour les tests : `cloudflare:sockets` (connecteur) et alias du code Mac.
import { register } from 'node:module';
register('./sockets-loader.mjs', import.meta.url);
register('./mac-loader.mjs', import.meta.url);
