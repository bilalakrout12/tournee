// Liaison avec Tournée (iPhone) : même projet Firebase, même compte.
// Le Mac lit les fiches, lignes, produits, marques « facturé » et devis faits sur l'iPhone ;
// il écrit les produits, les marques « facturé » et une copie de ses réglages (users/<uid>/mac/*).

import { getApps, initializeApp } from "firebase/app";
import { billable, dueByClient } from "src/utils/billing";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, deleteDoc, doc, getDoc, getDocs, initializeFirestore, onSnapshot, query, setDoc, where, type Unsubscribe } from "firebase/firestore";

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
  products: Docs;
  quotes: Docs;
  mac_clients: Docs;
  mac_docs: Docs;
  mac_services: Docs;
  updatedAt: number | null;
};

let state: CloudState = { status: "loading", email: "", error: "", pools: {}, lines: {}, invoiced: {}, products: {}, quotes: {}, mac_clients: {}, mac_docs: {}, mac_services: {}, updatedAt: null };
let currentUid: string | null = null;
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
const parseArray = (json: string) => {
  try {
    return JSON.parse(json);
  } catch {
    return []; // document abîmé : on ne bloque pas la lecture des autres
  }
};
const dec = (v: any): any =>
  Array.isArray(v)
    ? v.map(dec)
    : v && typeof v === "object"
      ? typeof v.__a === "string" && Object.keys(v).length === 1
        ? parseArray(v.__a)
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
  const sub = (name: "pools" | "lines" | "invoiced" | "products" | "quotes" | "mac_clients" | "mac_docs" | "mac_services", ref: any) =>
    onSnapshot(
      ref,
      (snap: any) => {
        const map: Docs = {};
        snap.forEach((d: any) => {
          map[d.id] = { id: d.id, ...dec(d.data()) };
        });
        ready.add(name);
        emit({ [name]: map, updatedAt: Date.now(), error: "", status: ready.size === 8 ? "ready" : "connecting" } as Partial<CloudState>);
      },
      (err: any) => emit({ status: "error", error: frError(err) }),
    );
  const from = shiftMonth(currentMonth(), -12);
  unsubs = [
    sub("pools", collection(db, "users", uid, "pools")),
    sub("lines", query(collection(db, "users", uid, "lines"), where("month", ">=", from))),
    sub("invoiced", collection(db, "users", uid, "invoiced")),
    sub("products", collection(db, "users", uid, "products")),
    sub("quotes", collection(db, "users", uid, "quotes")),
    sub("mac_clients", collection(db, "users", uid, "mac_clients")),
    sub("mac_docs", collection(db, "users", uid, "mac_docs")),
    sub("mac_services", collection(db, "users", uid, "mac_services")),
  ];
};

onAuthStateChanged(auth, (user) => {
  currentUid = user && !user.isAnonymous ? user.uid : null;
  if (user && !user.isAnonymous) {
    emit({ status: "connecting", email: user.email || "", error: "" });
    watch(user.uid);
  } else {
    stop();
    emit({ status: "signedout", email: "", pools: {}, lines: {}, invoiced: {}, products: {}, quotes: {}, mac_clients: {}, mac_docs: {}, mac_services: {}, updatedAt: null });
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
/** Jeton du compte Tournée, pour les appels au serveur (envoi d'e-mails) */
export const cloudIdToken = async (): Promise<string | null> =>
  auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.getIdToken() : null;

const SERVER = "https://tournee-connecteur.bilalakrout12.workers.dev";
const toB64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
/** Envoi direct par le Gmail de l'entreprise (expéditeur contact@, signature + logo ajoutés par le serveur) */
export const sendDirectEmail = async (opts: { to: string[]; subject: string; text: string; pdf: Blob; fileName: string }) => {
  const token = await cloudIdToken();
  if (!token) throw new Error("Connecte-toi d'abord au compte Tournée (Réglages › Tournée).");
  let res: Response;
  try {
    res = await fetch(`${SERVER}/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        to: opts.to,
        subject: opts.subject,
        text: opts.text,
        attachments: [{ filename: opts.fileName, contentType: "application/pdf", b64: await toB64(opts.pdf) }],
      }),
    });
  } catch {
    throw new Error("Pas de connexion internet : l'e-mail n'est pas parti.");
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.message || `Envoi refusé (${res.status})`);
  return out as { ok: true; to: string[]; from: string };
};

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

export const monthLines = (s: CloudState, month: string) => Object.values(s.lines).filter((l: any) => l.month === month && billable(l));

export const clientName = (s: CloudState, key: string, lines: any[] = []) => {
  const pool = s.pools[key];
  if (pool) return pool.name || "Client";
  const guest = lines.find((l) => l.guest);
  return guest ? guest.guest.name : "Client archivé";
};

/** Document au format « tournee-ardoise » v1, identique à l'export du téléphone */
export const buildMonth = (s: CloudState, month: string) => {
  const due = dueByClient(s.pools, Object.values(s.lines), month, lineKey);
  const byClient: Record<string, any[]> = {};
  Object.entries(due).forEach(([key, d]) => {
    byClient[key] = d.lines;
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
          macId: p.macId || null,
          ardoiseId: p.ardoiseRef || null,
          name: p.name || "Client archivé",
          address: p.address || "",
          email: p.email || "",
          phone: p.phone || "",
          withoutFile: key.startsWith("g:"),
          tourneeKey: key,
        },
        date: last,
        month,
        alreadyInvoiced: !!s.invoiced[due[key].invKey],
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

// ---------- Écritures partagées avec l'iPhone ----------
// Le téléphone écoute le cloud en direct : ce qui est écrit ici apparaît sur l'iPhone.

const userDoc = (col: string, id: string) => {
  if (!currentUid) throw new Error("Connecte-toi à Tournée d'abord (encart Tournée, page Factures).");
  return doc(db, "users", currentUid, col, id);
};
const clean = (v: any): any => JSON.parse(JSON.stringify(v, (_k, x) => (x === undefined ? null : x)));
export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export type ProductVariant = { id: string; name: string; price: number | null };
export type Product = {
  id?: string;
  name: string;
  pack: string;
  packSize: number | null;
  packUnit: string;
  price: number | null;
  kind: string;
  variants: ProductVariant[];
  [key: string]: any;
};

/** Crée ou modifie un produit ; les réglages de dosage faits sur l'iPhone sont conservés */
export const saveProduct = async (id: string | null, data: Product) => {
  const pid = id || newId();
  const existing = id ? state.products[id] || {} : { calc: "none", dose: null, doseUnit: "g", step: null };
  const { id: _omit, ...rest } = { ...existing, ...data } as any;
  await setDoc(userDoc("products", pid), clean(rest));
  return pid;
};
export const deleteProduct = (id: string) => deleteDoc(userDoc("products", id));

/** Marque « facturé » pour un client et un mois (visible sur l'iPhone, onglet Facturation) */
export const setInvoiced = (clientKey: string, month: string, on = true) =>
  on ? setDoc(userDoc("invoiced", `${clientKey}_${month}`), { at: new Date().toISOString(), from: "mac" }) : deleteDoc(userDoc("invoiced", `${clientKey}_${month}`));

// ---------- Copie des réglages du Mac pour l'iPhone (devis faits sans le Mac) ----------
/** Écrit un document de users/<uid>/mac/<id> ; renvoie false si non connecté */
export const putMac = async (id: string, data: Record<string, unknown>) => {
  if (!currentUid) return false;
  await setDoc(doc(db, "users", currentUid, "mac", id), clean({ ...data, updatedAt: new Date().toISOString() }));
  return true;
};
/** Devis fait sur l'iPhone : indique qu'il est maintenant dans la base du Mac */
export const markQuoteImported = (id: string, macId: string) =>
  setDoc(userDoc("quotes", id), { macId, importedAt: new Date().toISOString() }, { merge: true });
/** Devis accepté sur l'iPhone : état « Accepté » reporté dans la base du Mac */
export const markQuoteAcceptedOnMac = (id: string) =>
  setDoc(userDoc("quotes", id), { macAccepted: true }, { merge: true });
/** Toutes les lignes « produit » de Tournée, toutes années (lecture ponctuelle, pour les résumés annuels) */
export const fetchProductLines = async () => {
  if (!currentUid) throw new Error("Connecte-toi à Tournée d'abord (encart Tournée, page Factures).");
  const snap = await getDocs(query(collection(db, "users", currentUid, "lines"), where("kind", "==", "produit")));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
};
/** Tous les passages d'une ou plusieurs fiches (lecture ponctuelle, pour le bilan de saison) */
export const fetchVisits = async (poolIds: string[]) => {
  if (!currentUid) throw new Error("Connecte-toi à Tournée d'abord (encart Tournée, page Factures).");
  const uid = currentUid;
  const snaps = await Promise.all(
    poolIds.map((id) => getDocs(query(collection(db, "users", uid, "visits"), where("poolId", "==", id)))),
  );
  return snaps.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...dec(d.data()) })));
};
/** Photo d'un passage (copie réduite faite par l'iPhone), en data URL ; null si elle n'est pas dans le cloud */
export const fetchPhoto = async (id: string): Promise<string | null> => {
  const snap = await getDoc(userDoc("photos", id));
  const x = snap.data() as any;
  return x?.b64 ? `data:${x.type || "image/jpeg"};base64,${x.b64}` : null;
};
/** Zones idéales réglées sur l'iPhone (pH, chlore…) */
export const fetchThresholds = async (): Promise<Record<string, { min: number; max: number }>> => {
  const snap = await getDoc(userDoc("settings", "main"));
  return (snap.data() as any)?.th || {};
};
// ---------- Banque (lecture seule, par le serveur) ----------
export type BankStatus = { configured: boolean; connected: boolean; expired?: boolean; bank?: string; validUntil?: string | null; accounts?: { name: string; last4: string }[] };
const bankCall = async <T,>(body: Record<string, unknown>): Promise<T> => {
  const token = await cloudIdToken();
  if (!token) throw new Error("Connecte-toi d'abord au compte Tournée (encart Tournée, page Factures).");
  let res: Response;
  try {
    res = await fetch(`${SERVER}/bank`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Pas de connexion internet.");
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.message || `Erreur du serveur (${res.status})`), { code: out.error });
  return out as T;
};
export const bankStatus = () => bankCall<BankStatus>({ action: "status" });
export const bankList = () => bankCall<{ banks: string[] }>({ action: "banks" }).then((r) => r.banks);
export const bankConnect = (bank: string) => bankCall<{ url: string }>({ action: "connect", bank }).then((r) => r.url);
export const bankCredits = (since?: string) =>
  bankCall<{ credits: { id: string; date: string; amount: number; from: string; text: string }[] }>({ action: "credits", since }).then((r) => r.credits);
export const bankDisconnect = () => bankCall({ action: "disconnect" });
/** Lecture ponctuelle d'une collection du compte (virements déjà traités, payeurs attribués) */
export const fetchDocs = async (col: string): Promise<Record<string, any>> => {
  if (!currentUid) throw new Error("Connecte-toi à Tournée d'abord (encart Tournée, page Factures).");
  const snap = await getDocs(collection(db, "users", currentUid, col));
  return Object.fromEntries(snap.docs.map((d) => [d.id, dec(d.data())]));
};
export const isCloudReady = () => state.status === "ready" && !!currentUid;

/** Écrit un document complet de users/<uid>/<col>/<id> (base partagée du Mac) */
export const putCloudDoc = async (col: string, id: string, data: Record<string, unknown>) => {
  if (!currentUid) throw new Error("Non connecté à Tournée");
  await setDoc(userDoc(col, id), clean(data));
};
export const deleteCloudDoc = (col: string, id: string) => deleteDoc(userDoc(col, id));
/** Fusionne des champs dans un document existant */
export const mergeCloudDoc = async (col: string, id: string, data: Record<string, unknown>) => {
  if (!currentUid) throw new Error("Non connecté à Tournée");
  await setDoc(userDoc(col, id), clean(data), { merge: true });
};
