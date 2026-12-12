// Liaison avec Tournée (iPhone) : même projet Firebase, même compte.
// Lecture seule : le Mac lit les fiches, les lignes de facturation et les marques « facturé »
// que le téléphone envoie dans le cloud. Il n'écrit rien dans les données du téléphone.

import { getApps, initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, initializeFirestore, onSnapshot, query, where, type Unsubscribe } from "firebase/firestore";

const CONFIG = {
  apiKey: "AIzaSyDvG1t3IAzbsNyVKGy9-XkX6-LEnmv6eJ8",
  authDomain: "tournee-10c61.firebaseapp.com",
  projectId: "tournee-10c61",
  storageBucket: "tournee-10c61.firebasestorage.app",
  messagingSenderId: "914485821967",
  appId: "1:914485821967:web:86607f53a1c8a79ee4197a",
};

const app = getApps()[0] || initializeApp(CONFIG);
const auth = getAuth(app);
const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });

export type CloudStatus = "loading" | "signedout" | "connecting" | "ready" | "error";
type Docs = Record<string, any>;
export type CloudState = {
  status: CloudStatus;
  email: string;
  error: string;
  pools: Docs;
  lines: Docs;
  invoiced: Docs;
  updatedAt: number | null;
};

let state: CloudState = { status: "loading", email: "", error: "", pools: {}, lines: {}, invoiced: {}, updatedAt: null };
const listeners = new Set<() => void>();
const emit = (patch: Partial<CloudState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};
export const subscribeCloud = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const getCloud = () => state;

// Le téléphone encode les tableaux de tableaux en { __a: "<json>" } (limite de Firestore)
const dec = (v: any): any =>
  Array.isArray(v)
    ? v.map(dec)
    : v && typeof v === "object"
      ? typeof v.__a === "string" && Object.keys(v).length === 1
        ? JSON.parse(v.__a)
        : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]))
      : v;

export const pad = (n: number) => String(n).padStart(2, "0");
export const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
export const shiftMonth = (month: string, delta: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

let unsubs: Unsubscribe[] = [];
const stop = () => {
  unsubs.forEach((u) => u());
  unsubs = [];
};

const watch = (uid: string) => {
  stop();
  const ready = new Set<string>();
  const sub = (name: "pools" | "lines" | "invoiced", ref: any) =>
    onSnapshot(
      ref,
      (snap: any) => {
        const map: Docs = {};
        snap.forEach((d: any) => {
          map[d.id] = { id: d.id, ...dec(d.data()) };
        });
        ready.add(name);
        emit({ [name]: map, updatedAt: Date.now(), error: "", status: ready.size === 3 ? "ready" : "connecting" } as Partial<CloudState>);
      },
      (err: any) => emit({ status: "error", error: frError(err) }),
    );
  const from = shiftMonth(currentMonth(), -12);
  unsubs = [
    sub("pools", collection(db, "users", uid, "pools")),
    sub("lines", query(collection(db, "users", uid, "lines"), where("month", ">=", from))),
    sub("invoiced", collection(db, "users", uid, "invoiced")),
  ];
};

onAuthStateChanged(auth, (user) => {
  if (user && !user.isAnonymous) {
    emit({ status: "connecting", email: user.email || "", error: "" });
    watch(user.uid);
  } else {
    stop();
    emit({ status: "signedout", email: "", pools: {}, lines: {}, invoiced: {}, updatedAt: null });
  }
});

export const frError = (e: any): string => {
  const code = (e && e.code) || "";
  const map: Record<string, string> = {
    "auth/invalid-credential": "E-mail ou mot de passe incorrect.",
    "auth/invalid-email": "Adresse e-mail invalide.",
    "auth/missing-password": "Mot de passe manquant.",
    "auth/too-many-requests": "Trop d'essais : réessaie dans quelques minutes.",
    "auth/network-request-failed": "Pas de connexion internet.",
    "permission-denied": "Ce compte n'a pas accès aux données de Tournée.",
    unavailable: "Firebase injoignable : vérifie la connexion internet.",
  };
  return map[code] || (e && e.message) || String(e);
};

export const cloudSignIn = (email: string, password: string) => signInWithEmailAndPassword(auth, email.trim(), password);
export const cloudSignOut = () => signOut(auth);

// ---------- Facturation du mois : même calcul que l'export « Ardoise » du téléphone ----------

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const normName = (s: string) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const guestKey = (name: string) => "g:" + normName(name).replace(/ /g, "-");
export const lineKey = (l: any): string => l.poolId || (l.guest && l.guest.name ? guestKey(l.guest.name) : "x");
const cents = (v: any) => Math.round((Number(v) || 0) * 100);
const dayMonth = (iso: string) => {
  const [y, m, d] = String(iso).split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const n = date.getDate();
  return `${n === 1 ? "1er" : n} ${MONTHS[date.getMonth()]}`;
};

export const monthLines = (s: CloudState, month: string) => Object.values(s.lines).filter((l: any) => l.month === month);

export const clientName = (s: CloudState, key: string, lines: any[] = []) => {
  const pool = s.pools[key];
  if (pool) return pool.name || "Client";
  const guest = lines.find((l) => l.guest);
  return guest ? guest.guest.name : "Client archivé";
};

/** Document au format « tournee-ardoise » v1, identique à l'export du téléphone */
export const buildMonth = (s: CloudState, month: string) => {
  const byClient: Record<string, any[]> = {};
  monthLines(s, month).forEach((l: any) => {
    (byClient[lineKey(l)] = byClient[lineKey(l)] || []).push(l);
  });
  const [y, mo] = month.split("-").map(Number);
  const last = `${month}-${pad(new Date(y, mo, 0).getDate())}`;
  const invoices = Object.keys(byClient)
    .sort((a, b) => clientName(s, a, byClient[a]).localeCompare(clientName(s, b, byClient[b]), "fr"))
    .map((key) => {
      const ls = byClient[key].slice().sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
      const gl = ls.find((l) => l.guest);
      const p = s.pools[key] || (gl ? { name: gl.guest.name, address: gl.guest.address, phone: gl.guest.phone } : {});
      const out: any[] = [];
      const pass: Record<string, any[]> = {};
      ls.filter((l) => l.kind === "passage").forEach((l) => {
        (pass[cents(l.unitPrice)] = pass[cents(l.unitPrice)] || []).push(l);
      });
      Object.entries(pass).forEach(([pu, arr]) =>
        out.push({
          kind: "entretien",
          description: ["ENTRETIEN COMPLET", ...arr.map((l) => dayMonth(l.date))].join("\n"),
          quantity: arr.reduce((a, l) => a + (Number(l.qty) || 0), 0),
          unitPrice: Number(pu),
          dates: arr.map((l) => l.date),
        }),
      );
      ls.filter((l) => l.kind !== "passage").forEach((l) =>
        out.push({
          kind: l.kind === "ponctuel" ? "ponctuel" : l.kind === "produit" ? "produit" : "autre",
          description:
            l.kind === "ponctuel"
              ? `${String(l.label || "").toUpperCase()}\n${dayMonth(l.date)}`
              : l.unit
                ? `${l.label} – ${l.unit}`
                : l.label,
          quantity: Number(l.qty) || 0,
          unitPrice: cents(l.unitPrice),
          dates: [l.date],
        }),
      );
      return {
        client: {
          ardoiseId: p.ardoiseRef || null,
          name: p.name || "Client archivé",
          address: p.address || "",
          email: p.email || "",
          phone: p.phone || "",
          withoutFile: key.startsWith("g:"),
        },
        date: last,
        month,
        alreadyInvoiced: !!s.invoiced[`${key}_${month}`],
        lines: out,
        total: out.reduce((a, l) => a + Math.round(l.quantity * l.unitPrice), 0),
      };
    });
  return {
    format: "tournee-ardoise",
    version: 1,
    source: "Tournée (synchronisé)",
    month,
    exportedAt: new Date().toISOString(),
    currency: "EUR",
    amounts: "cents",
    vat: "none",
    invoices,
  };
};

/** Chiffres du mois pour l'encart Tournée */
export const monthSummary = (s: CloudState, month: string) => {
  const ls = monthLines(s, month) as any[];
  const passages = ls.filter((l) => l.kind === "passage").reduce((a, l) => a + (Number(l.qty) || 0), 0);
  const clients = new Set(ls.map(lineKey)).size;
  const total = ls.reduce((a, l) => a + cents(l.unitPrice) * (Number(l.qty) || 0), 0) / 100;
  const recent = ls
    .slice()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.id).localeCompare(String(a.id)))
    .slice(0, 6)
    .map((l) => ({ id: l.id, date: l.date as string, client: clientName(s, lineKey(l), [l]), label: String(l.label || (l.kind === "passage" ? "Entretien" : "")) }));
  return { passages, clients, total, recent, lines: ls.length };
};

export const monthName = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${y}` : month;
};
export const shortDay = (iso: string) => (iso ? dayMonth(iso) : "");
