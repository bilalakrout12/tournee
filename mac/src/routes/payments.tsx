import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { Alert, Button, Card, Empty, Popconfirm, Select, Space, Spin, Table, Tag, Typography, message } from "antd";
import { BankOutlined, CheckOutlined, ReloadOutlined, SendOutlined } from "@ant-design/icons";
import { pdf } from "@react-pdf/renderer";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useAtomValue, useSetAtom } from "jotai";
import { useLingui } from "@lingui/react";
import { invoke } from "@tauri-apps/api/core";

import { clientsAtom, setClientsAtom } from "src/atoms/client";
import { loadInvoice } from "src/atoms/invoice";
import { organizationAtom, organizationIdAtom } from "src/atoms/organization";
import InvoicePDF from "src/components/invoices/pdf";
import SendModal from "src/components/invoices/send-modal";
import { REMINDER_TEXTS, isOpen, lateInvoices, matchCredits, type Credit, type Late, type OpenInvoice, type Proposal, type Reminder } from "src/utils/bank";
import { bankConnect, bankCredits, bankDisconnect, bankList, bankStatus, fetchDocs, getCloud, putCloudDoc, subscribeCloud, type BankStatus } from "src/utils/cloud";
import { getFormattedNumber } from "src/utils/currencies";
import { shortDate } from "src/utils/season";

const { Title, Text } = Typography;
// Virements lus pendant cette ouverture de l'appli : jamais enregistrés sur le disque
let memory: { credits: Credit[]; at: number } | null = null;
const FRESH = 6 * 3600e3; // les banques limitent le nombre de lectures par jour
const isoDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const LEVELS: Record<Proposal["level"], { color: string; label: string }> = {
  sure: { color: "green", label: "Montant et client" },
  maybe: { color: "gold", label: "Montant seul : vérifie" },
  differs: { color: "red", label: "Montant différent" },
};

const Payments = () => {
  const { i18n } = useLingui();
  const cloud = useSyncExternalStore(subscribeCloud, getCloud);
  const organizationId = useAtomValue(organizationIdAtom);
  const organization: any = useAtomValue(organizationAtom);
  const clients = useAtomValue(clientsAtom);
  const loadClients = useSetAtom(setClientsAtom);
  const [invoices, setInvoices] = useState<OpenInvoice[]>([]);
  const [status, setStatus] = useState<BankStatus | null>(null);
  const [banks, setBanks] = useState<string[] | null>(null);
  const [bank, setBank] = useState<string>();
  const [credits, setCredits] = useState<Credit[]>(memory?.credits || []);
  const [readAt, setReadAt] = useState(memory?.at || 0);
  const [used, setUsed] = useState<Set<string>>(new Set());
  const [reminders, setReminders] = useState<Record<string, Reminder[]>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [sending, setSending] = useState<{ late: Late; invoice: any } | null>(null);
  const reading = useRef(false);
  const ready = cloud.status === "ready";

  const refreshInvoices = useCallback(async () => {
    if (!organizationId) return [];
    const list = ((await invoke<any[]>("get_invoices", { organizationId, kind: "invoice" })) || []).filter(isOpen) as OpenInvoice[];
    setInvoices(list);
    return list;
  }, [organizationId]);

  const read = useCallback(async (open: OpenInvoice[]) => {
    if (reading.current) return;
    reading.current = true;
    setBusy("read");
    setError("");
    try {
      // Pas plus loin que la plus ancienne facture en attente
      const since = open.length ? isoDay(Math.min(...open.map((i) => Number(i.date))) - 7 * 864e5) : isoDay(Date.now() - 30 * 864e5);
      const list = await bankCredits(since);
      memory = { credits: list, at: Date.now() };
      setCredits(list);
      setReadAt(memory.at);
    } catch (e: any) {
      setError(e.message);
      if (e.code === "expired" || e.code === "disconnected") setStatus((s) => (s ? { ...s, connected: false, expired: e.code === "expired" } : s));
    } finally {
      reading.current = false;
      setBusy("");
    }
  }, []);

  const start = useCallback(async () => {
    try {
      const [open, s, done, rem] = await Promise.all([refreshInvoices(), bankStatus(), fetchDocs("bank_matches"), fetchDocs("reminders")]);
      setStatus(s);
      setUsed(new Set(Object.keys(done)));
      setReminders(Object.fromEntries(Object.entries(rem).map(([id, r]) => [id, r.sent || []])));
      if (s.connected && (!memory || Date.now() - memory.at > FRESH)) await read(open);
    } catch (e: any) {
      setError(e.message);
    }
  }, [refreshInvoices, read]);

  useEffect(() => {
    loadClients();
    refreshInvoices();
  }, [loadClients, refreshInvoices]);
  useEffect(() => {
    if (ready) start();
  }, [ready, start]);
  // Retour du navigateur après l'autorisation de la banque
  const waiting = !!status?.configured && !status.connected;
  useEffect(() => {
    if (!ready || !waiting) return;
    window.addEventListener("focus", start);
    return () => window.removeEventListener("focus", start);
  }, [ready, waiting, start]);
  useEffect(() => {
    if (!waiting || banks) return;
    bankList()
      .then(setBanks)
      .catch((e) => setError(e.message));
  }, [waiting, banks]);

  const money = (cents: number) => getFormattedNumber(cents / 100, organization?.currency || "EUR", i18n.locale, organization);
  const proposals = useMemo(() => (status?.connected ? matchCredits(credits, invoices, used) : []), [credits, invoices, used, status]);
  const inBank = new Set(proposals.flatMap((p) => p.invoices.map((i) => i.id)));
  const late = lateInvoices(invoices, reminders);

  const act = async (key: string, job: () => Promise<void>) => {
    setBusy(key);
    try {
      await job();
    } catch (e: any) {
      message.error(String(e?.message || e));
    } finally {
      setBusy("");
    }
  };
  const markUsed = async (p: Proposal, list: OpenInvoice[]) => {
    await putCloudDoc("bank_matches", p.credit.id, {
      date: p.credit.date,
      amount: p.credit.amount,
      invoices: list.map((i) => i.id),
      at: new Date().toISOString(),
    });
    setUsed((u) => new Set(u).add(p.credit.id));
  };
  const accept = (p: Proposal) =>
    act(p.credit.id, async () => {
      for (const i of p.invoices) await invoke("update_invoice_state", { invoiceId: i.id, state: "paid" });
      await markUsed(p, p.invoices);
      await refreshInvoices();
      message.success(p.invoices.length > 1 ? `${p.invoices.length} factures payées` : `Facture ${p.invoices[0].number} payée`);
    });
  const ignore = (p: Proposal) => act(p.credit.id, () => markUsed(p, []));
  const connect = () =>
    act("connect", async () => {
      if (bank) await openUrl(await bankConnect(bank));
    });
  const disconnect = () =>
    act("disconnect", async () => {
      await bankDisconnect();
      memory = null;
      setCredits([]);
      setReadAt(0);
      setStatus(await bankStatus());
    });
  const remind = (x: Late) =>
    act(x.invoice.id, async () => {
      const invoice = await loadInvoice(x.invoice.id);
      if (!invoice) throw new Error("Facture introuvable");
      setSending({ late: x, invoice });
    });
  const reminded = async () => {
    if (!sending) return;
    const { invoice, sent, next } = sending.late;
    const list = [...sent, { at: new Date().toISOString(), level: next }];
    setReminders((r) => ({ ...r, [invoice.id]: list }));
    await putCloudDoc("reminders", invoice.id, { number: invoice.number, sent: list }).catch((e) => message.error(`Relance non notée : ${e.message}`));
  };
  const sendClient = sending ? clients.find((c: any) => c.id === sending.invoice.clientId) : null;

  return (
    <>
      <Title level={3} style={{ marginTop: 0 }}>
        Encaissements
      </Title>
      {!ready ? (
        <Alert type="info" showIcon message="Connecte d'abord le compte Tournée (encart Tournée, page Factures)." />
      ) : (
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          {error && <Alert type="error" showIcon closable message={error} onClose={() => setError("")} />}

          <Card
            title="Virements reçus"
            extra={
              status?.connected && (
                <Space>
                  <Text type="secondary">
                    {status.bank}
                    {readAt ? ` · lu à ${new Date(readAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : ""}
                  </Text>
                  <Button icon={<ReloadOutlined />} loading={busy === "read"} onClick={() => read(invoices)}>
                    Actualiser
                  </Button>
                  <Popconfirm title="Déconnecter la banque ?" okText="Déconnecter" cancelText="Annuler" onConfirm={disconnect}>
                    <Button type="text">Déconnecter</Button>
                  </Popconfirm>
                </Space>
              )
            }
          >
            {!status ? (
              !error && <Spin />
            ) : !status.configured ? (
              <Text type="secondary">La liaison bancaire n'est pas encore activée sur le serveur (clé Enable Banking manquante).</Text>
            ) : !status.connected ? (
              <Space direction="vertical">
                <Text>
                  {status.expired ? "L'autorisation de ta banque a expiré : reconnecte-la." : "Relie ton compte en lecture seule : seuls les virements reçus sont lus, aucun paiement n'est possible."}
                </Text>
                <Space wrap>
                  <Select showSearch style={{ width: 340 }} placeholder="Ta banque" loading={!banks} value={bank} onChange={setBank} options={(banks || []).map((b) => ({ value: b, label: b }))} />
                  <Button type="primary" icon={<BankOutlined />} disabled={!bank} loading={busy === "connect"} onClick={connect}>
                    Connecter
                  </Button>
                </Space>
              </Space>
            ) : proposals.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={busy === "read" ? "Lecture en cours…" : "Aucun virement ne correspond à une facture en attente."} />
            ) : (
              <Table
                rowKey={(p) => p.credit.id}
                dataSource={proposals}
                pagination={false}
                columns={[
                  { title: "Date", width: 110, render: (_, p) => shortDate(p.credit.date) },
                  { title: "Virement", render: (_, p) => <Text ellipsis={{ tooltip: p.credit.text }} style={{ maxWidth: 260 }}>{p.credit.from || p.credit.text || "Sans libellé"}</Text> },
                  { title: "Reçu", align: "right", width: 110, render: (_, p) => <Text strong>{money(p.credit.amount)}</Text> },
                  {
                    title: "Facture",
                    render: (_, p) =>
                      p.invoices.map((i) => (
                        <div key={i.id}>
                          <Link to={`/invoices/${i.id}`}>{i.number}</Link> {i.clientName}
                          {(p.level === "differs" || p.invoices.length > 1) && ` · ${money(i.total)}`}
                        </div>
                      )),
                  },
                  { title: "", width: 180, render: (_, p) => <Tag color={LEVELS[p.level].color}>{LEVELS[p.level].label}</Tag> },
                  {
                    title: "",
                    align: "right",
                    render: (_, p) => (
                      <Space>
                        {p.level !== "differs" && (
                          <Button type="primary" icon={<CheckOutlined />} loading={busy === p.credit.id} onClick={() => accept(p)}>
                            Payée
                          </Button>
                        )}
                        <Button type="text" onClick={() => ignore(p)}>
                          Ignorer
                        </Button>
                      </Space>
                    ),
                  },
                ]}
              />
            )}
          </Card>

          <Card title={late.length ? `En retard (${late.length})` : "En retard"}>
            {late.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Aucune facture en retard." />
            ) : (
              <Table
                rowKey={(x) => x.invoice.id}
                dataSource={late}
                pagination={false}
                columns={[
                  { title: "Facture", render: (_, x) => <Link to={`/invoices/${x.invoice.id}`}>{x.invoice.number}</Link> },
                  { title: "Client", render: (_, x) => x.invoice.clientName },
                  { title: "Montant", align: "right", render: (_, x) => <Text strong>{money(x.invoice.total)}</Text> },
                  { title: "Retard", render: (_, x) => `${x.days} jour${x.days > 1 ? "s" : ""}` },
                  {
                    title: "Relances",
                    render: (_, x) =>
                      inBank.has(x.invoice.id) ? (
                        <Tag color="gold">Virement à vérifier ci-dessus</Tag>
                      ) : x.sent.length ? (
                        `${x.sent.length} · dernière le ${shortDate(x.sent[x.sent.length - 1].at.slice(0, 10))}`
                      ) : (
                        <Text type="secondary">aucune</Text>
                      ),
                  },
                  {
                    title: "",
                    align: "right",
                    render: (_, x) => (
                      <Button type={x.ready && !inBank.has(x.invoice.id) ? "primary" : "default"} icon={<SendOutlined />} loading={busy === x.invoice.id} onClick={() => remind(x)}>
                        {REMINDER_TEXTS[x.next].label}
                      </Button>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        </Space>
      )}
      {sending && (
        <SendModal
          open
          onClose={() => setSending(null)}
          invoice={sending.invoice}
          client={sendClient}
          organization={organization}
          locale={i18n.locale}
          preset={{ title: `${REMINDER_TEXTS[sending.late.next].label} · ${sending.invoice.number}`, ...REMINDER_TEXTS[sending.late.next] }}
          createPdfBlob={async () => (sendClient ? pdf(<InvoicePDF invoice={sending.invoice} client={sendClient} organization={organization} taxRates={[]} i18n={i18n} />).toBlob() : null)}
          onSent={reminded}
        />
      )}
    </>
  );
};

export default Payments;
