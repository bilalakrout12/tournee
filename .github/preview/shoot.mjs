// Aperçu visuel de Tournée Mac : l'interface web est servie sans Tauri, les commandes Rust sont simulées.
import { chromium } from "playwright-core";
const BASE = "http://localhost:4173";
const now = new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const day = (n) => iso(new Date(now.getTime() + n * 864e5));
const LOGO = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><text x="60" y="58" font-size="26" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif">AQUA</text><text x="60" y="84" font-size="15" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif">PRESTIGE</text></svg>').toString("base64");
const ORG = { id: "o1", logo: [...Buffer.from(LOGO)], name: "Aqua Prestige Saint-Tropez", email: "contact@aquaprestigesttropez.com", address: "Golfe de Saint-Tropez", currency: "EUR", country: "FR", document_texts: null, pdf_appearance: null, minimum_fraction_digits: 2, invoice_prefix: "F" };
const INV = [
  ["F-2026-041", "Villa Les Pins", -3, 46500, "sent"], ["F-2026-040", "M. Gregory", -8, 31000, "paid"],
  ["F-2026-039", "Résidence Azur", -15, 128000, "overdue"], ["F-2026-038", "Mme Laurent", -20, 21500, "draft"],
  ["F-2026-037", "Domaine du Cap — Société Civile Immobilière des Pins Parasols", -32, 89000, "paid"],
].map(([number, clientName, d, total, state], i) => ({ id: "i" + i, number, clientName, date: now.getTime() + d * 864e5, dueDate: now.getTime() + (d + 30) * 864e5, total, subTotal: total, taxTotal: 0, state, clientId: "c" + i, currency: "EUR", kind: "invoice", organizationId: "o1" }));
const CLIENTS = ["Villa Les Pins", "M. Gregory", "Résidence Azur", "Mme Laurent", "Domaine du Cap"].map((name, i) => ({ id: "c" + i, name, email: "client" + i + "@exemple.fr", phone: "06 12 34 56 7" + i, address: "Gassin", vatNumber: "", website: "", emails: JSON.stringify(["contact" + i + "@exemple.fr"]) }));
const init = `(() => {
  const D = { get_organizations: [${JSON.stringify(ORG)}], get_organization: ${JSON.stringify(ORG)}, get_invoices: ${JSON.stringify(INV)}, get_clients: ${JSON.stringify(CLIENTS)}, get_tax_rates: [], get_services: [], get_projects: [], get_tags: [], get_time_entries: [] };
  let n = 1;
  window.__TAURI_INTERNALS__ = {
    invoke: async (cmd, args) => { if (cmd in D) return JSON.parse(JSON.stringify(D[cmd])); if (cmd === 'plugin:app|version') return '2.0.0'; if (cmd.startsWith('get_')) return cmd.endsWith('s') ? [] : null; return null; },
    transformCallback: () => n++, unregisterCallback: () => {}, convertFileSrc: (p) => p,
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
  };
  try { localStorage.setItem('organizationId', JSON.stringify('o1')); localStorage.setItem('locale', JSON.stringify('fr')); } catch {}
})();`;
const PAGES = [["entreprise-tax", "/settings/tax-rates"], ["prestations", "/settings/services"], ["apparence", "/settings/appearance"], ["textes", "/settings/documents"], ["messages", "/settings/messages"], ["sauvegarde", "/settings/backup"], ["projets", "/projects"], ["start", "/"], ["factures", "/invoices"], ["devis", "/quotes"], ["clients", "/clients"], ["produits", "/products"], ["ca", "/revenue"], ["reglages-entreprise", "/settings/organization"], ["reglages-facture", "/settings/invoice"], ["nouvelle-facture", "/invoices/new"]];
const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome" });
for (const scheme of ["light", "dark"]) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1, colorScheme: scheme });
  await ctx.addInitScript(init);
  const pg = await ctx.newPage();
  const errs = [];
  pg.on("pageerror", (e) => errs.push(pg.url() + " " + String(e.stack || e).slice(0, 600)));
  pg.on("console", (m) => { if (m.type() === "error") errs.push("console " + pg.url() + " " + m.text().slice(0, 300)); });
  for (const [name, path] of PAGES) {
    if (scheme === "dark" && !["start", "factures", "ca", "nouvelle-facture"].includes(name)) continue;
    await pg.goto(BASE + path, { waitUntil: "networkidle" }).catch(() => {});
    await pg.waitForTimeout(1800);
    await pg.screenshot({ path: `shots/${scheme}-${name}.png`, fullPage: name === "ca" });
  }
  console.log(scheme, "erreurs JS :", errs.length ? errs.join("\n") : "aucune");
  await ctx.close();
}
await b.close();
