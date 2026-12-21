import { useEffect, useRef, useState, type ReactNode } from "react";
import { Outlet, Link, useLocation, useNavigate } from "react-router";
import { Divider, Menu, Select, message } from "antd";
import { useAtomValue, useSetAtom } from "jotai";
import { PlusOutlined } from "@ant-design/icons";
import { Trans } from "@lingui/react/macro";
import isEmpty from "lodash/isEmpty";
import map from "lodash/map";

import { organizationsAtom, organizationIdAtom, organizationAtom } from "src/atoms/organization";
import BrandMark from "src/components/brand-mark";
import { APP_NAME } from "src/utils/brand";
import { getCloud, subscribeCloud } from "src/utils/cloud";
import { importRemoteQuotes, pushMirror } from "src/utils/remote";
import { syncShared } from "src/utils/sync";
import { syncLinks } from "src/utils/link";
import { setClientsAtom } from "src/atoms/client";
import { setInvoicesAtom } from "src/atoms/invoice";

const { Option } = Select;

// Icônes au trait, dessinées comme celles de la barre d'onglets de l'iPhone
const Ico = ({ children }: { children: ReactNode }) => (
  <svg className="t-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const I = {
  invoice: <Ico><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></Ico>,
  quote: <Ico><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h4" /></Ico>,
  payments: <Ico><path d="M3 9.5 12 4l9 5.5" /><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20.5h18" /></Ico>,
  revenue: <Ico><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Ico>,
  sales: <Ico><path d="M5 8h14l-1.2 11.2a1.5 1.5 0 0 1-1.5 1.3H7.7a1.5 1.5 0 0 1-1.5-1.3z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /><path d="M10 14l1.5 1.5L15 12" /></Ico>,
  clients: <Ico><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" /><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14c1.7.6 2.7 2.3 3 5" /></Ico>,
  products: <Ico><path d="M3 4h2.5l2.2 11h10.6l2-8H7" /><circle cx="9.5" cy="19.5" r="1.3" /><circle cx="17" cy="19.5" r="1.3" /></Ico>,
  projects: <Ico><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Ico>,
  settings: <Ico><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></Ico>,
};

const useCloudStatus = () => {
  const [s, setS] = useState(getCloud());
  useEffect(() => subscribeCloud(() => setS({ ...getCloud() })), []);
  return s;
};

export default function BaseLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [messageApi, contextHolder] = message.useMessage();
  const refreshInvoices = useSetAtom(setInvoicesAtom);
  const refreshClients = useSetAtom(setClientsAtom);
  // Toujours la dernière version, sans relancer la synchronisation à chaque rendu
  const ui = useRef({ messageApi, refreshInvoices, refreshClients });
  ui.current = { messageApi, refreshInvoices, refreshClients };

  const organizations = useAtomValue(organizationsAtom);
  const organizationId = useAtomValue(organizationIdAtom);
  const setOrganizationId = useSetAtom(organizationIdAtom);
  const organization = useAtomValue(organizationAtom);
  const cloud = useCloudStatus();
  const quotesKey = Object.values(cloud.quotes || {})
    .map((q: any) => `${q.id}:${q.macId || ""}`)
    .join(",");
  // Modifications venues d'ailleurs (connecteur Claude, iPhone) dans la base partagée
  const sharedKey = (["mac_clients", "mac_docs", "mac_services"] as const)
    .map((c) =>
      Object.values((cloud as any)[c] || {})
        .filter((d: any) => d && d.by !== "mac")
        .map((d: any) => `${d.id}:${d.updatedAt}`)
        .join(","),
    )
    .join("|");
  // Fiches de l'iPhone nouvelles, ou dont les coordonnées ont changé
  const poolsKey = Object.values(cloud.pools || {})
    .map((p: any) => [p.id, p.macId, p.name, p.phone, p.email, p.address, p.active].join("~"))
    .join("|");

  // Devis faits sur l'iPhone → base du Mac ; réglages du Mac → cloud (pour les devis suivants)
  useEffect(() => {
    if (cloud.status !== "ready" || !organizationId) return;
    let alive = true;
    const run = async () => {
      const { messageApi, refreshInvoices, refreshClients } = ui.current;
      try {
        const n = await importRemoteQuotes(organizationId);
        if (n > 0 && alive) {
          messageApi.success(n > 1 ? `${n} devis faits sur l'iPhone ajoutés` : "Devis fait sur l'iPhone ajouté");
          if (window.location.pathname.startsWith("/quotes")) refreshInvoices("quote");
        }
      } catch (error) {
        console.error("Reprise des devis de l'iPhone :", error);
        if (alive) messageApi.error(`Devis de l'iPhone non repris : ${String((error as any)?.message || error)}`);
      }
      // Copie des réglages toujours tentée, même si la reprise des devis a échoué
      await pushMirror(organizationId);
      // Base partagée : clients, factures, devis, prestations
      const rep = await syncShared(organizationId);
      // Une seule liste de clients : fiches de l'iPhone rattachées aux clients du Mac
      const links = await syncLinks(organizationId);
      if (alive && links.linked + links.created + links.updated > 0) {
        if (links.created > 0) messageApi.success(links.created > 1 ? `${links.created} clients ajoutés depuis l'iPhone` : "Client ajouté depuis l'iPhone");
        if (window.location.pathname.startsWith("/clients")) refreshClients();
      }
      if (rep.applied > 0 && alive) {
        messageApi.info(`${rep.applied} modification${rep.applied > 1 ? "s" : ""} reçue${rep.applied > 1 ? "s" : ""} (Claude ou iPhone)`);
        const path = window.location.pathname;
        if (path.startsWith("/clients")) refreshClients();
        if (path.startsWith("/quotes")) refreshInvoices("quote");
        if (path.startsWith("/invoices") || path === "/") refreshInvoices("invoice");
      }
    };
    run();
    const timer = window.setInterval(run, 60_000);
    window.addEventListener("focus", run);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", run);
    };
  }, [cloud.status, organizationId, quotesKey, sharedKey, poolsKey]);

  if (!organizationId) {
    navigate("/");
    return null;
  }
  if (organizationId && organization === null) {
    setOrganizationId(null);
    navigate("/");
    return null;
  }
  if (!organization) {
    return <div style={{ display: "grid", placeItems: "center", height: "100vh", color: "var(--muted)" }}>Chargement…</div>;
  }

  // Élément actif : « invoices », « settings.invoice »…
  const parts = location.pathname.split("/").filter(Boolean);
  const selected = parts[0] === "settings" ? `settings.${parts[1] || ""}` : parts[0] || "invoices";

  const sync =
    cloud.status === "ready"
      ? { cls: "ok", label: "iPhone connecté" }
      : cloud.status === "error"
        ? { cls: "bad", label: "Liaison interrompue" }
        : cloud.status === "signedout"
          ? { cls: "off", label: "iPhone non relié" }
          : { cls: "", label: "Connexion…" };

  const item = (key: string, to: string, icon: ReactNode | null, label: ReactNode) => ({
    key,
    icon,
    label: <Link to={to}>{label}</Link>,
  });

  return (
    <div className="t-shell">
      <aside className="t-side" data-tauri-drag-region>
        <Link to="/" className="t-brand" title="Changer d'entreprise">
          <BrandMark size={30} />
          <span>{APP_NAME}</span>
        </Link>
        <nav className="t-nav">
          <Menu
            mode="inline"
            selectedKeys={[selected]}
            defaultOpenKeys={parts[0] === "settings" ? ["settings"] : []}
            items={[
              {
                type: "group",
                key: "g-fact",
                label: "Facturation",
                children: [
                  item("invoices", "/invoices", I.invoice, <Trans>Invoices</Trans>),
                  item("quotes", "/quotes", I.quote, "Devis"),
                  item("payments", "/payments", I.payments, "Encaissements"),
                  item("revenue", "/revenue", I.revenue, "Chiffre d'affaires"),
                ],
              },
              {
                type: "group",
                key: "g-tour",
                label: "Tournée",
                children: [
                  item("clients", "/clients", I.clients, <Trans>Clients</Trans>),
                  item("products", "/products", I.products, "Produits"),
                  item("product-sales", "/product-sales", I.sales, "Produits vendus"),
                  item("projects", "/projects", I.projects, <Trans>Projects</Trans>),
                ],
              },
              {
                type: "group",
                key: "g-set",
                label: "Réglages",
                children: [
                  {
                    key: "settings",
                    icon: I.settings,
                    label: "Réglages",
                    children: [
                      item("settings.organization", "/settings/organization", null, "Entreprise"),
                      item("settings.invoice", "/settings/invoice", null, "Facture"),
                      item("settings.services", "/settings/services", null, "Prestations"),
                      item("settings.appearance", "/settings/appearance", null, "Apparence du PDF"),
                      item("settings.documents", "/settings/documents", null, "Textes des documents"),
                      item("settings.messages", "/settings/messages", null, "Messages d'envoi"),
                      item("settings.tax-rates", "/settings/tax-rates", null, "Taux de TVA"),
                      item("settings.backup", "/settings/backup", null, "Sauvegarde"),
                    ],
                  },
                ],
              },
            ]}
          />
        </nav>
        {!isEmpty(organizations) && (
          <div className="t-side-foot">
            <Select
              value={organization.id}
              popupMatchSelectWidth={false}
              onSelect={(value) => {
                setOrganizationId(value);
                window.location.reload();
              }}
              popupRender={(menu) => (
                <>
                  {menu}
                  <Divider style={{ margin: "6px 0" }} />
                  <Menu
                    selectable={false}
                    onClick={() => navigate("/organizations/new")}
                    items={[{ key: "new-org", icon: <PlusOutlined />, label: <Trans>New organization</Trans> }]}
                  />
                </>
              )}
            >
              {map(organizations, (o: any) => (
                <Option key={o.id} value={o.id}>
                  {o.name}
                </Option>
              ))}
            </Select>
          </div>
        )}
      </aside>
      <div className="t-main">
        <header className="t-top" data-tauri-drag-region>
          <span className={`t-sync ${sync.cls}`} title={cloud.email || undefined}>
            {sync.label}
          </span>
        </header>
        <main className="t-content">
          <Outlet />
        </main>
        <div id="footer" />
      </div>
      {contextHolder}
    </div>
  );
}
