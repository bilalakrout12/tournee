// `cloudflare:sockets` n'existe que sur Cloudflare : en test, on le remplace par une connexion TCP locale.
import { register } from 'node:module';
register('./sockets-loader.mjs', import.meta.url);
