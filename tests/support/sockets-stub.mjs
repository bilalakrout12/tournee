// Remplace `connect` de Cloudflare : TCP simple vers le faux serveur SMTP des tests (sans TLS).
import net from 'node:net';
import { Duplex } from 'node:stream';
export function connect({ hostname }) {
  const s = net.connect(Number(process.env.FAKE_SMTP_PORT), hostname);
  const { readable, writable } = Duplex.toWeb(s);
  return { readable, writable, close: async () => { s.end(); } };
}
