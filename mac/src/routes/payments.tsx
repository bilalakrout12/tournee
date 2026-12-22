import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { Alert, Button, Card, DatePicker, Empty, Input, Popconfirm, Select, Space, Spin, Table, Tag, Typography, message } from "antd";
import { BankOutlined, CheckOutlined, ReloadOutlined } from "@ant-design/icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useAtomValue, useSetAtom } from "jotai";
import { useLingui } from "@lingui/react";
import { invoke } from "@tauri-apps/api/core";
import dayjs from "dayjs";

import { clientsAtom, setClientsAtom } from "src/atoms/client";
import { organizationAtom, organizationIdAtom } from "src/atoms/organization";
import { candidates, isOpen, isUndated, matchCredits, payerOf, suggestClient, sumOf, unknownPayers, type Credit, type Payer, type Proposal, type Unknown } from "src/utils/bank";
import {
  bankConnect,
  bankCredits,
  bankDisconnect,
  bankList,
  bankStatus,
  deleteCloudDoc,
  fetchDocs,
  getCloud,
  newId,
  putCloudDoc,
  subscribeCloud,
  type BankStatus,
} from "src/utils/cloud";
import { getFormattedNumber } from "src/utils/currencies";
import { fullClientName } from "src/utils/names";
import { shortDate } from "src/utils/season";

const { Title, Text } = Typography;
// Virements lus pendant cette ouverture de l'appli : jamais enregistrés sur le disque
let memory: { credits: Credit[]; at: number } | null = null;
const FRESH = 6 * 3600e3; // les banques limitent le nombre de lectures par jour
const NOT_CLIENT = "__no__";

const Payments = () => {
  const { i18n } = useLingui();
  const cloud = useSyncExternalStore(subscribeCloud, getCloud);
  const organizationId = useAtomValue(organizationIdAtom);
  const organization: any = useAtomValue(organizationAtom);
  const clients = useAtomValue(clientsAtom);
  const loadClients = useSetAtom(setClientsAtom);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [status, setStatus] = useState<BankStatus | null>(null);
  const [banks, setBanks] = useState<string[] | null>(null);
  const [bank, setBank] = useState<string>();
  const [credits, setCredits] = useState<Credit[]>(memory?.credits || []);
  const [readAt, setReadAt] = useState(memory?.at || 0);
  const [used, setUsed] = useState<Set<string>>(new Set());
  const [payers, setPayers] = useState<Payer[]>([]);
  const [draft, setDraft] = useState<Record<string, { words?: string; clientId?: string }>>({});
  const [picks, setPicks] = useState<Record<string, string[]>>({}); // factures choisies à la main, par virement
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const reading = useRef(false);
  const ready = cloud.status === "ready";

  const refreshInvoices = useCallback(async () => {
    if (!organizationId) return;
    setInvoices((await invoke<any[]>("get_invoices", { organizationId, kind: "invoice" })) || []);
  }, [organizationId]);

  const read = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    setBusy("read");
    setError("");
    try {
      const list = await bankCredits();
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
      const [s, done, rules] = await Promise.all([bankStatus(), fetchDocs("bank_matches"), fetchDocs("bank_payers")]);
      setStatus(s);
      setUsed(new Set(Object.keys(done)));
      setPayers(Object.entries(rules).map(([id, r]) => ({ ...r, id })));
      if (s.connected && (!memory || Date.now() - memory.at > FRESH)) await read();
    } catch (e: any) {
      setError(e.message);
    }
  }, [read]);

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
  const clientName = (id: string | null) => {
    const c = clients.find((x: any) => x.id === id);
    return c ? fullClientName(c) : "Client supprimé";
  };
  // Un client supprimé ne reconnaît plus personne : ses payeurs sont à attribuer de nouveau
  const rules = useMemo(() => payers.filter((p) => p.ignore || clients.some((c: any) => c.id === p.clientId)), [payers, clients]);
  const open = useMemo(() => invoices.filter(isOpen), [invoices]);
  const connected = !!status?.connected;
  const matched = useMemo(() => (connected ? matchCredits(credits, invoices, used, rules) : []), [connected, credits, invoices, used, rules]);
  const proposals = useMemo(
    () =>
      matched.map((p): Proposal => {
        const pick = picks[p.credit.id];
        if (!pick) return p;
        const list = candidates(p.credit, p.clientId, invoices).filter((i) => pick.includes(i.id));
        return { ...p, invoices: list, level: sumOf(list) === p.credit.amount ? "exact" : "differs" };
      }),
    [matched, picks, invoices],
  );
  const unknown = useMemo(() => (connected && clients.length ? unknownPayers(credits, rules) : []), [connected, credits, rules, clients]);
  const paid = useMemo(
    () => invoices.filter((i) => i.state === "paid").sort((a, b) => (a.paidAt ? 1 : 0) - (b.paidAt ? 1 : 0) || (b.paidAt || b.date) - (a.paidAt || a.date)),
    [invoices],
  );
  const undated = paid.filter((i) => !i.paidAt).length;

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
  const markUsed = async (p: Proposal, ids: string[]) => {
    await putCloudDoc("bank_matches", p.credit.id, { date: p.credit.date, amount: p.credit.amount, invoices: ids, at: new Date().toISOString() });
    setUsed((u) => new Set(u).add(p.credit.id));
  };
  const accept = (p: Proposal) =>
    act(p.credit.id, async () => {
      const paidAt = dayjs(`${p.credit.date}T12:00:00`).valueOf();
      for (const i of p.invoices) await invoke("update_invoice_state", { invoiceId: i.id, state: "paid", paidAt });
      await markUsed(p, p.invoices.map((i) => i.id));
      await refreshInvoices();
      if (p.invoices.every(isUndated)) message.success(`Payée le ${shortDate(p.credit.date)} : date enregistrée`);
      else message.success(p.invoices.length > 1 ? `${p.invoices.length} factures payées` : `Facture ${p.invoices[0].number} payée`);
    });
  const ignore = (p: Proposal) => act(p.credit.id, () => markUsed(p, []));
  const setPaidAt = (invoice: any, paidAt: number) =>
    act(`d${invoice.id}`, async () => {
      await invoke("update_invoice_state", { invoiceId: invoice.id, state: "paid", paidAt });
      await refreshInvoices();
    });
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

  const keyOf = (u: Unknown) => u.credits[0].id;
  const choice = (u: Unknown) => {
    const d = draft[keyOf(u)] || {};
    return { words: d.words ?? u.words, clientId: d.clientId ?? suggestClient(u.credits[0], clients, open) ?? undefined };
  };
  const change = (u: Unknown, patch: { words?: string; clientId?: string }) => setDraft((all) => ({ ...all, [keyOf(u)]: { ...all[keyOf(u)], ...patch } }));
  const assign = (u: Unknown) =>
    act(keyOf(u), async () => {
      const { words, clientId } = choice(u);
      const no = clientId === NOT_CLIENT;
      const rule: Payer = { id: newId(), words: words.trim(), clientId: no ? null : clientId!, clientName: no ? "" : clientName(clientId!), ignore: no };
      if (!u.credits.some((c) => payerOf(c, [rule]))) throw new Error("Ces mots ne figurent pas dans le virement.");
      const { id, ...data } = rule;
      await putCloudDoc("bank_payers", id, { ...data, at: new Date().toISOString() });
      setPayers((list) => [...list, rule]);
    });
  const forget = (p: Payer) =>
    act(p.id, async () => {
      await deleteCloudDoc("bank_payers", p.id);
      setPayers((list) => list.filter((x) => x.id !== p.id));
    });

  const label = (c: Credit) => c.from || c.text || "Sans libellé";

  return (
    <>
      <Title level={3} style={{ marginTop: 0 }}>
        Encaissements
      </Title>
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        {error && <Alert type="error" showIcon closable message={error} onClose={() => setError("")} />}
        {!ready ? (
          <Alert type="info" showIcon message="Connecte d'abord le compte Tournée (encart Tournée, page Factures) pour relier ta banque." />
        ) : (
          <Card
            title="Virements reçus"
            extra={
              connected && (
                <Space>
                  <Text type="secondary">
                    {status?.bank}
                    {readAt ? ` · lu à ${dayjs(readAt).format("HH:mm")}` : ""}
                  </Text>
                  <Button icon={<ReloadOutlined />} loading={busy === "read"} onClick={read}>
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
            ) : !connected ? (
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
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={busy === "read" ? "Lecture en cours…" : "Aucun virement de client à rapprocher d'une facture."} />
            ) : (
              <Table
                rowKey={(p) => p.credit.id}
                dataSource={proposals}
                pagination={false}
                columns={[
                  { title: "Date", width: 110, render: (_, p) => shortDate(p.credit.date) },
                  { title: "Client", render: (_, p) => clientName(p.clientId) },
                  { title: "Reçu", align: "right", width: 120, render: (_, p) => <Text strong>{money(p.credit.amount)}</Text> },
                  {
                    title: "Facture",
                    render: (_, p) => {
                      const list = candidates(p.credit, p.clientId, invoices);
                      if (list.length > 1)
                        return (
                          <Select
                            mode="multiple"
                            aria-label="Facture réglée"
                            style={{ width: "100%", minWidth: 210 }}
                            placeholder="Choisir la facture"
                            optionFilterProp="label"
                            value={p.invoices.map((i) => i.id)}
                            onChange={(ids) => setPicks((all) => ({ ...all, [p.credit.id]: ids }))}
                            options={list.map((i) => ({ value: i.id, label: `${i.number} · ${money(i.total)} · ${dayjs(i.date).format("DD/MM")}${isUndated(i) ? " · payée" : ""}` }))}
                          />
                        );
                      return p.invoices.map((i) => (
                        <div key={i.id}>
                          <Link to={`/invoices/${i.id}`}>{i.number}</Link>
                          {p.level === "differs" && ` · ${money(i.total)}`}
                        </div>
                      ));
                    },
                  },
                  { title: "", width: 160, render: (_, p) => (p.level === "differs" ? <Tag color="red">Montant différent</Tag> : p.invoices.every(isUndated) ? <Tag color="blue">Déjà payée, sans date</Tag> : <Tag color="green">Montant exact</Tag>) },
                  {
                    title: "",
                    align: "right",
                    render: (_, p) => (
                      <Space>
                        {p.level === "exact" && (
                          <Button type="primary" icon={<CheckOutlined />} loading={busy === p.credit.id} onClick={() => accept(p)}>
                            {p.invoices.every(isUndated) ? "Enregistrer la date" : "Payée"}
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
        )}

        {connected && unknown.length > 0 && (
          <Card title={`Payeurs à attribuer (${unknown.length})`}>
            <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
              Choisis la fiche client : les prochains virements contenant ces mots seront reconnus, ici et dans les notifications de l'iPhone. « Pas un client » masque ce payeur partout.
            </Text>
            <Table
              rowKey={keyOf}
              dataSource={unknown}
              pagination={unknown.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
              columns={[
                {
                  title: "Virement",
                  render: (_, u) => (
                    <>
                      <Text ellipsis={{ tooltip: u.credits[0].text }} style={{ maxWidth: 230, display: "block" }}>
                        {label(u.credits[0])}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {money(u.credits[0].amount)} le {shortDate(u.credits[0].date)}
                        {u.credits.length > 1 ? ` · ${u.credits.length} virements` : ""}
                      </Text>
                    </>
                  ),
                },
                { title: "Mots à reconnaître", width: 210, render: (_, u) => <Input aria-label="Mots à reconnaître" value={choice(u).words} onChange={(e) => change(u, { words: e.target.value })} /> },
                {
                  title: "Fiche client",
                  width: 270,
                  render: (_, u) => (
                    <Select
                      showSearch
                      optionFilterProp="label"
                      style={{ width: "100%" }}
                      placeholder="À qui est ce virement ?"
                      value={choice(u).clientId}
                      onChange={(clientId) => change(u, { clientId })}
                      options={[{ value: NOT_CLIENT, label: "Pas un client" }, ...clients.map((c: any) => ({ value: c.id, label: fullClientName(c) }))]}
                    />
                  ),
                },
                {
                  title: "",
                  align: "right",
                  render: (_, u) => (
                    <Button type="primary" disabled={!choice(u).clientId || !choice(u).words.trim()} loading={busy === keyOf(u)} onClick={() => assign(u)}>
                      Attribuer
                    </Button>
                  ),
                },
              ]}
            />
          </Card>
        )}

        {payers.length > 0 && (
          <Card title="Payeurs reconnus">
            <Space wrap>
              {payers.map((p) => (
                <Popconfirm key={p.id} title="Oublier ce payeur ?" description="Ses virements seront de nouveau à attribuer." okText="Oublier" cancelText="Annuler" onConfirm={() => forget(p)}>
                  <Tag style={{ cursor: "pointer" }}>
                    {p.words} → {p.ignore ? "pas un client" : clientName(p.clientId)} ✕
                  </Tag>
                </Popconfirm>
              ))}
            </Space>
          </Card>
        )}

        <Card title="Dates de paiement">
          {undated > 0 && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message={`${undated} facture${undated > 1 ? "s payées" : " payée"} sans date de paiement`}
              description="Elles comptent dans le chiffre d'affaires au mois de la facture tant que la date n'est pas renseignée."
            />
          )}
          <Table
            rowKey="id"
            size="small"
            dataSource={paid}
            pagination={paid.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
            locale={{ emptyText: "Aucune facture payée." }}
            columns={[
              { title: "Facture", render: (_, i) => <Link to={`/invoices/${i.id}`}>{i.number}</Link> },
              { title: "Client", dataIndex: "clientName" },
              { title: "Du", render: (_, i) => dayjs(i.date).format("DD/MM/YYYY") },
              { title: "Montant", align: "right", render: (_, i) => money(i.total) },
              {
                title: "Payée le",
                width: 180,
                render: (_, i) => (
                  <DatePicker
                    format="DD/MM/YYYY"
                    allowClear={false}
                    placeholder="À renseigner"
                    status={i.paidAt ? undefined : "warning"}
                    value={i.paidAt ? dayjs(i.paidAt) : null}
                    maxDate={dayjs()}
                    onChange={(d) => d && setPaidAt(i, d.hour(12).minute(0).second(0).valueOf())}
                  />
                ),
              },
            ]}
          />
        </Card>
      </Space>
    </>
  );
};

export default Payments;
