import { useEffect, useMemo, useState } from "react";
import { Alert, Card, Col, Row, Select, Space, Statistic, Table, Tag, Typography, theme } from "antd";
import { BarChartOutlined, ArrowUpOutlined, ArrowDownOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useLingui } from "@lingui/react";
import { invoke } from "@tauri-apps/api/core";
import dayjs from "dayjs";

import { organizationAtom, organizationIdAtom } from "src/atoms/organization";
import { centsToUnits } from "src/utils/currency";
import { getFormattedNumber } from "src/utils/currencies";

const { Title, Text } = Typography;

const MONTHS = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

type Doc = {
  id: string;
  date: number;
  total: number; // en euros
  state: string;
  clientId: string;
  clientName: string;
};

type Bucket = { count: number; billed: number; paid: number };

const emptyBucket = (): Bucket => ({ count: 0, billed: 0, paid: 0 });

// Les montants sont additionnés en centimes pour éviter les erreurs d'arrondi
const addTo = (bucket: Bucket, doc: Doc) => {
  bucket.count += 1;
  bucket.billed = (Math.round(bucket.billed * 100) + Math.round(doc.total * 100)) / 100;
  if (doc.state === "paid") {
    bucket.paid = (Math.round(bucket.paid * 100) + Math.round(doc.total * 100)) / 100;
  }
};

const byMonth = (docs: Doc[], year: number) => {
  const months = Array.from({ length: 12 }, emptyBucket);
  docs.forEach((doc) => {
    const date = dayjs(doc.date);
    if (date.year() === year) addTo(months[date.month()], doc);
  });
  return months;
};

const sumBuckets = (buckets: Bucket[]) =>
  buckets.reduce(
    (total, bucket) => ({
      count: total.count + bucket.count,
      billed: (Math.round(total.billed * 100) + Math.round(bucket.billed * 100)) / 100,
      paid: (Math.round(total.paid * 100) + Math.round(bucket.paid * 100)) / 100,
    }),
    emptyBucket(),
  );

const variation = (current: number, previous: number) =>
  previous > 0 ? ((current - previous) / previous) * 100 : null;

const Revenue = () => {
  const { i18n } = useLingui();
  const { token } = theme.useToken();
  const organization = useAtomValue(organizationAtom);
  const organizationId = useAtomValue(organizationIdAtom);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState(dayjs().year());

  useEffect(() => {
    if (!organizationId) return;
    setLoading(true);
    invoke<any[]>("get_invoices", { organizationId, kind: "invoice" })
      .then((rows) =>
        setDocs(
          rows
            .filter((row) => row.state !== "void") // les factures annulées ne comptent pas
            .map((row) => ({
              id: row.id,
              date: Number(row.date),
              total: centsToUnits(row.total || 0),
              state: row.state,
              clientId: row.clientId,
              clientName: row.clientName,
            })),
        ),
      )
      .catch((error) => console.error("Failed to load revenue:", error))
      .finally(() => setLoading(false));
  }, [organizationId]);

  const money = (amount: number) =>
    getFormattedNumber(amount, organization?.currency || "EUR", i18n.locale, organization);

  const years = useMemo(() => {
    const found = new Set(docs.map((doc) => dayjs(doc.date).year()));
    found.add(dayjs().year());
    return Array.from(found).sort((a, b) => b - a);
  }, [docs]);

  const months = useMemo(() => byMonth(docs, year), [docs, year]);
  const previousMonths = useMemo(() => byMonth(docs, year - 1), [docs, year]);
  const yearTotal = sumBuckets(months);

  // Comparaison à période égale : pour l'année en cours, jusqu'au mois actuel
  const isCurrentYear = year === dayjs().year();
  const monthsElapsed = isCurrentYear ? dayjs().month() + 1 : 12;
  const previousSamePeriod = sumBuckets(previousMonths.slice(0, monthsElapsed));
  const currentSamePeriod = sumBuckets(months.slice(0, monthsElapsed));
  const yearVariation = variation(currentSamePeriod.billed, previousSamePeriod.billed);
  const outstanding = Math.max(0, (Math.round(yearTotal.billed * 100) - Math.round(yearTotal.paid * 100)) / 100);
  const average = yearTotal.count > 0 ? yearTotal.billed / yearTotal.count : 0;
  const maxMonth = Math.max(1, ...months.map((m) => m.billed), ...previousMonths.map((m) => m.billed));

  // Tableau : 12 mois + un sous-total par trimestre (pratique pour l'URSSAF)
  const tableRows = useMemo(() => {
    const rows: any[] = [];
    for (let quarter = 0; quarter < 4; quarter++) {
      const quarterMonths = [0, 1, 2].map((offset) => quarter * 3 + offset);
      quarterMonths.forEach((month) =>
        rows.push({
          key: `m${month}`,
          label: MONTHS[month],
          ...months[month],
          previous: previousMonths[month].billed,
          isFuture: isCurrentYear && month > dayjs().month(),
        }),
      );
      const total = sumBuckets(quarterMonths.map((month) => months[month]));
      rows.push({
        key: `q${quarter}`,
        label: `${quarter + 1}${quarter === 0 ? "er" : "e"} trimestre`,
        ...total,
        previous: sumBuckets(quarterMonths.map((month) => previousMonths[month])).billed,
        isQuarter: true,
      });
    }
    return rows;
  }, [months, previousMonths, isCurrentYear]);

  const topClients = useMemo(() => {
    const clients: Record<string, { key: string; name: string } & Bucket> = {};
    docs
      .filter((doc) => dayjs(doc.date).year() === year)
      .forEach((doc) => {
        clients[doc.clientId] = clients[doc.clientId] || {
          key: doc.clientId,
          name: doc.clientName,
          ...emptyBucket(),
        };
        addTo(clients[doc.clientId], doc);
      });
    return Object.values(clients)
      .sort((a, b) => b.billed - a.billed)
      .slice(0, 10);
  }, [docs, year]);

  const evolutionTag = (current: number, previous: number) => {
    const value = variation(current, previous);
    if (value === null) return <Text type="secondary">–</Text>;
    const up = value >= 0;
    return (
      <Tag color={up ? "green" : "volcano"} style={{ marginInlineEnd: 0 }}>
        {up ? "+" : ""}
        {value.toFixed(0)} %
      </Tag>
    );
  };

  return (
    <>
      <Row align="middle" style={{ marginBottom: 16 }}>
        <Col flex="auto">
          <Title level={3} style={{ margin: 0 }}>
            <Space>
              <BarChartOutlined />
              Chiffre d'affaires
            </Space>
          </Title>
        </Col>
        <Col>
          <Select
            value={year}
            onChange={setYear}
            style={{ width: 110 }}
            options={years.map((y) => ({ value: y, label: String(y) }))}
          />
        </Col>
      </Row>

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} lg={6}>
          <Card loading={loading}>
            <Statistic title={`Facturé en ${year}`} value={money(yearTotal.billed)} />
            {yearVariation !== null && (
              <Text type={yearVariation >= 0 ? "success" : "danger"} style={{ fontSize: 12 }}>
                {yearVariation >= 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />}{" "}
                {Math.abs(yearVariation).toFixed(0)} % vs {year - 1}
                {isCurrentYear ? " (même période)" : ""}
              </Text>
            )}
          </Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card loading={loading}>
            <Statistic title="Encaissé" value={money(yearTotal.paid)} />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Factures à l'état « Payée »
            </Text>
          </Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card loading={loading}>
            <Statistic
              title="Reste à encaisser"
              value={money(outstanding)}
              valueStyle={{ color: outstanding > 0 ? token.colorWarning : undefined }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Factures non payées
            </Text>
          </Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card loading={loading}>
            <Statistic title="Factures" value={yearTotal.count} />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Panier moyen : {money(average)}
            </Text>
          </Card>
        </Col>
      </Row>

      {!loading && yearTotal.billed > 0 && yearTotal.paid === 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Aucune facture n'est marquée « Payée » cette année"
          description="Pour suivre ce qui est encaissé, clique sur l'état d'une facture dans la liste et choisis « Payée » quand le client a réglé."
        />
      )}

      <Card
        title={`Par mois — ${year}`}
        extra={
          <Space size={16}>
            <Space size={6}>
              <span style={{ width: 10, height: 10, background: token.colorPrimary, display: "inline-block", borderRadius: 2 }} />
              <Text type="secondary">{year}</Text>
            </Space>
            <Space size={6}>
              <span style={{ width: 10, height: 10, background: token.colorFillSecondary, display: "inline-block", borderRadius: 2 }} />
              <Text type="secondary">{year - 1}</Text>
            </Space>
          </Space>
        }
        style={{ marginBottom: 16 }}
        loading={loading}
      >
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 200, paddingTop: 8 }}>
          {months.map((month, index) => {
            const previous = previousMonths[index].billed;
            return (
              <div
                key={index}
                style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%" }}
                title={`${MONTHS[index]} ${year} : ${money(month.billed)} (${month.count} factures)\n${MONTHS[index]} ${year - 1} : ${money(previous)}`}
              >
                <div style={{ flex: 1, width: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 2 }}>
                  <div
                    style={{
                      width: "38%",
                      height: `${(previous / maxMonth) * 100}%`,
                      background: token.colorFillSecondary,
                      borderRadius: "3px 3px 0 0",
                      minHeight: previous > 0 ? 2 : 0,
                    }}
                  />
                  <div
                    style={{
                      width: "38%",
                      height: `${(month.billed / maxMonth) * 100}%`,
                      background: token.colorPrimary,
                      borderRadius: "3px 3px 0 0",
                      minHeight: month.billed > 0 ? 2 : 0,
                    }}
                  />
                </div>
                <Text type="secondary" style={{ fontSize: 11, marginTop: 6 }}>
                  {MONTHS[index].slice(0, 3)}.
                </Text>
              </div>
            );
          })}
        </div>
      </Card>

      <Row gutter={16}>
        <Col xs={24} xl={15}>
          <Card title="Tableau de suivi" style={{ marginBottom: 16 }} styles={{ body: { padding: 0 } }}>
            <Table
              dataSource={tableRows}
              pagination={false}
              size="small"
              loading={loading}
              rowClassName={(row: any) => (row.isQuarter ? "revenue-quarter-row" : "")}
              onRow={(row: any) => ({
                style: row.isQuarter
                  ? { background: token.colorFillQuaternary, fontWeight: 600 }
                  : row.isFuture
                    ? { opacity: 0.45 }
                    : undefined,
              })}
              summary={() => (
                <Table.Summary.Row style={{ fontWeight: 700 }}>
                  <Table.Summary.Cell index={0}>Total {year}</Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">{yearTotal.count}</Table.Summary.Cell>
                  <Table.Summary.Cell index={2} align="right">{money(yearTotal.billed)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right">{money(yearTotal.paid)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={4} align="right">{money(outstanding)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={5} align="right">
                    {money(sumBuckets(previousMonths).billed)}
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={6} align="right">
                    {evolutionTag(yearTotal.billed, sumBuckets(previousMonths).billed)}
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              )}
            >
              <Table.Column title="Mois" dataIndex="label" key="label" />
              <Table.Column title="Factures" dataIndex="count" key="count" align="right" />
              <Table.Column
                title="Facturé"
                dataIndex="billed"
                key="billed"
                align="right"
                render={(value: number) => money(value)}
              />
              <Table.Column
                title="Encaissé"
                dataIndex="paid"
                key="paid"
                align="right"
                render={(value: number) => money(value)}
              />
              <Table.Column
                title="À encaisser"
                key="outstanding"
                align="right"
                render={(row: any) => {
                  const rest = Math.max(0, (Math.round(row.billed * 100) - Math.round(row.paid * 100)) / 100);
                  return rest > 0 ? <Text type="warning">{money(rest)}</Text> : money(0);
                }}
              />
              <Table.Column
                title={String(year - 1)}
                dataIndex="previous"
                key="previous"
                align="right"
                render={(value: number) => <Text type="secondary">{money(value)}</Text>}
              />
              <Table.Column
                title="Évolution"
                key="evolution"
                align="right"
                render={(row: any) => (row.isFuture ? null : evolutionTag(row.billed, row.previous))}
              />
            </Table>
          </Card>
        </Col>
        <Col xs={24} xl={9}>
          <Card title={`Meilleurs clients ${year}`} styles={{ body: { padding: 0 } }} style={{ marginBottom: 16 }}>
            <Table dataSource={topClients} pagination={false} size="small" loading={loading}>
              <Table.Column title="Client" dataIndex="name" key="name" ellipsis />
              <Table.Column title="Factures" dataIndex="count" key="count" align="right" width={80} />
              <Table.Column
                title="Facturé"
                dataIndex="billed"
                key="billed"
                align="right"
                render={(value: number) => money(value)}
              />
              <Table.Column
                title="Part"
                key="share"
                align="right"
                width={70}
                render={(row: any) =>
                  yearTotal.billed > 0 ? `${((row.billed / yearTotal.billed) * 100).toFixed(0)} %` : "–"
                }
              />
            </Table>
          </Card>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Calculé à la date de chaque facture, hors factures annulées. Le chiffre d'affaires à
            déclarer à l'URSSAF (micro-entreprise) est celui encaissé : pense à passer tes factures
            en « Payée ».
          </Text>
        </Col>
      </Row>
    </>
  );
};

export default Revenue;
