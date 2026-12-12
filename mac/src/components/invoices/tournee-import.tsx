import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Modal,
  Result,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
} from "antd";
import { InboxOutlined } from "@ant-design/icons";
import { useAtomValue, useSetAtom } from "jotai";
import { useLingui } from "@lingui/react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router";

import { clientsAtom, setClientsAtom } from "src/atoms/client";
import { organizationAtom, organizationIdAtom } from "src/atoms/organization";
import { servicesAtom, setServicesAtom } from "src/atoms/service";
import { importTourneeAtom, NEW_CLIENT, type ImportResult } from "src/atoms/tournee";
import { getFormattedNumber } from "src/utils/currencies";
import {
  invoiceLines,
  matchClient,
  monthLabel,
  parseTourneeFile,
  TourneeFileError,
  type TourneeInvoice,
} from "src/utils/tournee";
import { buildMonth, getCloud, monthName, setInvoiced } from "src/utils/cloud";

const { Text, Paragraph } = Typography;

type Row = {
  key: string;
  invoice: TourneeInvoice;
  clientId: string;
  include: boolean;
  alreadyImported: string | null; // numéro de la facture déjà créée pour ce mois
};

/**
 * Import d'un fichier Tournée : une facture en brouillon par client et par mois.
 * Les clients absents d'Ardoise sont créés (nom, adresse, téléphone, e-mail).
 */
const TourneeImport = ({
  open,
  onClose,
  cloudMonth = null,
}: {
  open: boolean;
  onClose: () => void;
  cloudMonth?: string | null;
}) => {
  const { i18n } = useLingui();
  const navigate = useNavigate();
  const organization = useAtomValue(organizationAtom);
  const organizationId = useAtomValue(organizationIdAtom);
  const clients = useAtomValue(clientsAtom);
  const setClients = useSetAtom(setClientsAtom);
  const services = useAtomValue(servicesAtom);
  const setServices = useSetAtom(setServicesAtom);
  const importTournee = useSetAtom(importTourneeAtom);

  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [results, setResults] = useState<ImportResult[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setClients();
    setServices();
    setRows([]);
    setFileName("");
    setError(null);
    setResults(null);
    setImportError(null);
  }, [open, setClients, setServices]);

  // Prestation d'entretien du catalogue (celle qui utilise le calendrier) : les passages
  // importés y sont rattachés, pour pouvoir rouvrir leur calendrier dans la facture
  const maintenanceId = useMemo(
    () => services.find((service) => service.usesCalendar)?.id || null,
    [services],
  );

  const money = (amount: number) =>
    getFormattedNumber(amount, organization?.currency || "EUR", i18n.locale, organization);

  const loadContent = async (content: string, label: string, emptyMessage?: string) => {
    setError(null);
    setResults(null);
    try {
      let parsed;
      try {
        parsed = parseTourneeFile(content);
      } catch (err) {
        if (emptyMessage && err instanceof TourneeFileError) throw new TourneeFileError(emptyMessage);
        throw err;
      }
      const existing = await invoke<any[]>("get_invoices", { organizationId, kind: "invoice" });
      const imported = new Map<string, string>(
        existing
          .filter((invoice) => invoice.importKey)
          .map((invoice): [string, string] => [invoice.importKey, invoice.number]),
      );
      setRows(
        parsed.invoices.map((invoice) => {
          const match = matchClient(invoice.client, clients);
          const already = imported.get(invoice.key) || null;
          return {
            key: invoice.key,
            invoice,
            clientId: match ? match.id : NEW_CLIENT,
            // Décochées d'office : déjà importées, ou marquées "facturé" dans Tournée
            include: !already && !invoice.alreadyInvoiced,
            alreadyImported: already,
          };
        }),
      );
      setFileName(label);
    } catch (err) {
      setRows([]);
      setError(err instanceof TourneeFileError ? err.message : `Lecture impossible : ${String(err)}`);
    }
  };

  const readFile = async (file: File) => {
    await loadContent(await file.text(), file.name);
    return false; // pas d'envoi : tout se passe sur le Mac
  };

  // Ouverture depuis l'encart Tournée : les données viennent directement du cloud
  const cloudLoaded = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      cloudLoaded.current = null;
      return;
    }
    // Recalculé quand la liste des clients arrive, pour rapprocher chaque client correctement
    const key = `${cloudMonth}:${clients.length}`;
    if (!cloudMonth || cloudLoaded.current === key || results) return;
    cloudLoaded.current = key;
    const doc = buildMonth(getCloud(), cloudMonth);
    loadContent(
      JSON.stringify(doc),
      `Tournée · ${monthName(cloudMonth)}`,
      `Aucun passage ni ligne à facturer dans Tournée pour ${monthName(cloudMonth)}.`,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cloudMonth, clients]);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const selected = rows.filter((row) => row.include);
  const newClients = selected.filter((row) => row.clientId === NEW_CLIENT).length;
  const months = Array.from(new Set(rows.map((row) => row.invoice.month))).map(monthLabel);

  const runImport = async () => {
    setWorking(true);
    const { results: created, error: failure } = await importTournee({
      choices: selected.map((row) => ({ invoice: row.invoice, clientId: row.clientId })),
      clients,
      maintenanceId,
    });
    // Les factures créées remontent sur l'iPhone : le mois passe en « facturé » pour ces clients
    if (cloudMonth) {
      await Promise.all(
        selected.slice(0, created.length).map((row) =>
          row.invoice.client.tourneeKey ? setInvoiced(row.invoice.client.tourneeKey, row.invoice.month).catch(() => undefined) : undefined,
        ),
      );
    }
    setWorking(false);
    setResults(created);
    setImportError(failure);
  };

  const clientOptions = (row: Row) => [
    { value: NEW_CLIENT, label: `+ Créer le client « ${row.invoice.client.name} »` },
    ...clients.map((client: any) => ({ value: client.id, label: client.name })),
  ];

  const footer = results
    ? [
        <Button key="close" type="primary" onClick={onClose}>
          Terminer
        </Button>,
      ]
    : [
        <Button key="cancel" onClick={onClose}>
          Annuler
        </Button>,
        <Button
          key="go"
          type="primary"
          disabled={selected.length === 0}
          loading={working}
          onClick={runImport}
        >
          Créer {selected.length} facture{selected.length > 1 ? "s" : ""}
        </Button>,
      ];

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={cloudMonth ? `Factures de ${monthName(cloudMonth)}` : "Importer la tournée"}
      width={980}
      footer={rows.length || results ? footer : null}
      maskClosable={!working}
      closable={!working}
    >
      {results ? (
        <>
          <Result
            status={importError ? "warning" : "success"}
            title={`${results.length} facture${results.length > 1 ? "s" : ""} créée${results.length > 1 ? "s" : ""} en brouillon`}
            subTitle="Ouvre chaque facture pour la vérifier, puis clique sur Envoyer."
            style={{ paddingBlock: 16 }}
          />
          {importError && (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: 16 }}
              message="L'import s'est arrêté avant la fin"
              description={`Les factures listées ci-dessous sont bien créées. Les autres ne l'ont pas été (${importError}). Rouvre le fichier : celles déjà créées seront reconnues et décochées.`}
            />
          )}
          <Table
            size="small"
            pagination={false}
            rowKey="invoiceId"
            dataSource={results}
            columns={[
              { title: "Facture", dataIndex: "number" },
              {
                title: "Client",
                key: "client",
                render: (row: ImportResult) => (
                  <Space>
                    {row.clientName}
                    {row.newClient && <Tag color="blue">Nouveau client</Tag>}
                  </Space>
                ),
              },
              { title: "Total", dataIndex: "total", align: "right", render: (v: number) => money(v) },
              {
                key: "open",
                align: "right",
                render: (row: ImportResult) => (
                  <Button
                    size="small"
                    onClick={() => {
                      onClose();
                      navigate(`/invoices/${row.invoiceId}`);
                    }}
                  >
                    Ouvrir
                  </Button>
                ),
              },
            ]}
          />
        </>
      ) : rows.length === 0 ? (
        <>
          <Paragraph type="secondary">
            Ouvre ici un fichier exporté par Tournée : une facture est préparée
            pour chaque client, les clients qui n'existent pas encore sont créés, et un mois
            déjà importé n'est jamais refait.
          </Paragraph>
          <Upload.Dragger
            accept=".json,application/json"
            showUploadList={false}
            beforeUpload={readFile}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">Clique ou glisse ici le fichier de la tournée</p>
            <p className="ant-upload-hint">ardoise-AAAA-MM.json</p>
          </Upload.Dragger>
          {error && <Alert type="error" showIcon style={{ marginTop: 16 }} message={error} />}
        </>
      ) : (
        <>
          <Space direction="vertical" style={{ width: "100%", marginBottom: 12 }} size={4}>
            <Text>
              <Text strong>{fileName}</Text> · {months.join(", ")} · {rows.length} client
              {rows.length > 1 ? "s" : ""}
            </Text>
            <Text type="secondary">
              {selected.length} facture{selected.length > 1 ? "s" : ""} à créer
              {newClients ? `, dont ${newClients} pour de nouveaux clients` : ""}. Vérifie le
              client choisi sur chaque ligne : tu peux le changer avant de valider.
            </Text>

          </Space>
          <Table
            size="small"
            pagination={false}
            dataSource={rows}
            scroll={{ y: 420 }}
            expandable={{
              expandedRowRender: (row: Row) => (
                <Table
                  size="small"
                  pagination={false}
                  rowKey={(_, index) => String(index)}
                  dataSource={invoiceLines(row.invoice)}
                  columns={[
                    {
                      title: "Ligne de facture",
                      dataIndex: "description",
                      render: (v: string) => <span style={{ whiteSpace: "pre-line" }}>{v}</span>,
                    },
                    { title: "Qté", dataIndex: "quantity", align: "right", width: 70 },
                    {
                      title: "Prix",
                      dataIndex: "unitPrice",
                      align: "right",
                      width: 110,
                      render: (v: number) => money(v / 100),
                    },
                  ]}
                />
              ),
            }}
            columns={[
              {
                key: "include",
                width: 44,
                render: (row: Row) => (
                  <Checkbox
                    checked={row.include}
                    onChange={(e) => update(row.key, { include: e.target.checked })}
                  />
                ),
              },
              {
                title: "Client dans Tournée",
                key: "tournee",
                render: (row: Row) => (
                  <Space direction="vertical" size={0}>
                    <Text strong>{row.invoice.client.name}</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {monthLabel(row.invoice.month)}
                      {row.invoice.client.phone ? ` · ${row.invoice.client.phone}` : ""}
                    </Text>
                  </Space>
                ),
              },
              {
                title: "Client sur le Mac",
                key: "ardoise",
                width: 330,
                render: (row: Row) => (
                  <Select
                    showSearch
                    optionFilterProp="label"
                    style={{ width: "100%" }}
                    value={row.clientId}
                    options={clientOptions(row)}
                    onChange={(clientId) => update(row.key, { clientId })}
                  />
                ),
              },
              {
                title: "Total",
                key: "total",
                align: "right",
                width: 110,
                render: (row: Row) => money(row.invoice.total / 100),
              },
              {
                key: "status",
                width: 150,
                render: (row: Row) =>
                  row.alreadyImported ? (
                    <Tag color="orange">Déjà importé ({row.alreadyImported})</Tag>
                  ) : row.invoice.alreadyInvoiced ? (
                    <Tag color="orange">Déjà facturé dans Tournée</Tag>
                  ) : row.clientId === NEW_CLIENT ? (
                    <Tag color="blue">Nouveau client</Tag>
                  ) : (
                    <Tag color="green">Client reconnu</Tag>
                  ),
              },
            ]}
          />
        </>
      )}
    </Modal>
  );
};

export default TourneeImport;
