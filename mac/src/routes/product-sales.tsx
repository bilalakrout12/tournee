// Produits vendus : ce que tu as acheté et refacturé, par mois, par an et par magasin
// (quantité, chiffre, prix d'achat pro, marge). Données : lignes « produit » de Tournée (iPhone).
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Alert, Button, Card, Col, Empty, Row, Select, Space, Statistic, Table, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";

import { fetchProductLines, frError, getCloud, subscribeCloud } from "src/utils/cloud";
import { marginRate, saleYears, summarize, type ProductRow, type StoreRow, type Totals } from "src/utils/product-sales";

const { Title, Text } = Typography;

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const eur = (v: number) => EUR.format(v);
const pct = (t: Totals) => {
  const r = marginRate(t);
  return r == null ? "–" : `${Math.round(r * 100)} %`;
};
const qtyFmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString("fr-FR", { maximumFractionDigits: 2 }));

/** Marge : en rouge si négative, « ? » si aucun prix d'achat n'est connu */
const MarginCell = ({ t }: { t: Totals }) =>
  t.soldKnown === 0 && t.sold > 0 ? (
    <Text type="secondary">prix d’achat ?</Text>
  ) : (
    <Text type={t.margin < 0 ? "danger" : undefined} strong>
      {eur(t.margin)}
    </Text>
  );

/** Dépense chez un magasin : prix d'achat pro ; « ? » pour ce dont le prix d'achat est inconnu */
const CostCell = ({ t }: { t: Totals }) =>
  t.qty === 0 ? (
    <Text type="secondary">–</Text>
  ) : (
    <span title={t.unknown > 0 ? `${eur(t.unknown)} de ventes sans prix d'achat, non comptées` : undefined}>
      {t.soldKnown || !t.unknown ? eur(t.cost) : ""}
      {t.unknown > 0 && <Text type="warning"> {t.soldKnown ? "+ ?" : "?"}</Text>}
    </span>
  );

const numberCols = <T extends Totals>() => [
  { title: "Quantité", dataIndex: "qty", align: "right" as const, render: (v: number) => qtyFmt(v) },
  { title: "Chiffre", dataIndex: "sold", align: "right" as const, render: (v: number) => eur(v) },
  { title: "Prix d’achat", dataIndex: "cost", align: "right" as const, render: (v: number, t: T) => (t.soldKnown ? eur(v) : "–") },
  { title: "Marge", key: "margin", align: "right" as const, render: (_: unknown, t: T) => <MarginCell t={t} /> },
  { title: "Taux", key: "rate", align: "right" as const, render: (_: unknown, t: T) => pct(t) },
];

const ProductSales = () => {
  const cloud = useSyncExternalStore(subscribeCloud, getCloud);
  const [lines, setLines] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [month, setMonth] = useState<number | null>(null); // null : toute l'année

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setLines(await fetchProductLines());
    } catch (e: any) {
      setError(frError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Chargé à l'ouverture, puis rechargé quand de nouvelles lignes arrivent de l'iPhone
  const ready = cloud.status === "ready";
  // Signature des lignes produit reçues en direct (pas updatedAt : il bouge à chaque synchro)
  const liveKey = useMemo(
    () =>
      ready
        ? Object.values(cloud.lines as Record<string, any>)
            .filter((l) => l && l.kind === "produit")
            .map((l) => `${l.id}:${l.qty}:${l.unitPrice}:${l.unitCost ?? ""}`)
            .sort()
            .join("|")
        : "",
    [ready, cloud.lines],
  );
  useEffect(() => {
    if (ready) load();
  }, [ready, liveKey, load]);

  const products = useMemo(() => Object.values(cloud.products || {}) as any[], [cloud.products]);
  const years = useMemo(() => {
    const ys = saleYears(lines || []);
    const now = new Date().getFullYear();
    return ys.includes(now) ? ys : [now, ...ys];
  }, [lines]);
  const whole = useMemo(() => summarize(lines || [], products, year), [lines, products, year]);
  const data = useMemo(() => (month == null ? whole : summarize(lines || [], products, year, month)), [whole, lines, products, year, month]);
  const period = month == null ? String(year) : `${MONTHS[month].toLowerCase()} ${year}`;
  const monthRows = whole.months.map((t, i) => ({ ...t, key: String(i), index: i, month: MONTHS[i] })).filter((r) => r.qty > 0);

  return (
    <div>
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }} wrap>
        <Title level={3} style={{ margin: 0 }}>
          Produits vendus
        </Title>
        <Space>
          <Select value={year} onChange={setYear} options={years.map((y) => ({ value: y, label: String(y) }))} style={{ width: 110 }} />
          <Select
            aria-label="Mois"
            value={month ?? -1}
            onChange={(m) => setMonth(m < 0 ? null : m)}
            options={[{ value: -1, label: "Toute l’année" }, ...MONTHS.map((label, value) => ({ value, label }))]}
            listHeight={400}
            style={{ width: 150 }}
          />
          <Button icon={<ReloadOutlined />} onClick={load} loading={loading} disabled={!ready}>
            Actualiser
          </Button>
        </Space>
      </Space>

      {!ready && cloud.status !== "loading" && (
        <Alert type="info" showIcon message="Connecte Tournée (encart Tournée, page Factures) pour voir les produits vendus depuis l’iPhone." style={{ marginBottom: 16 }} />
      )}
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}>
          <Card>
            <Statistic title="Chiffre produits" value={eur(data.total.sold)} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card>
            <Statistic title="Prix d’achat pro" value={eur(data.total.cost)} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card>
            <Statistic title="Marge" value={eur(data.total.margin)} valueStyle={data.total.margin < 0 ? { color: "#cf1322" } : undefined} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card>
            <Statistic title="Taux de marge" value={pct(data.total)} />
          </Card>
        </Col>
      </Row>

      {data.total.unknown > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={`${eur(data.total.unknown)} de ventes sans prix d’achat pro : ajoute-le sur la marque ou le magasin (page Produits, ou Réglages › Catalogue produits sur l’iPhone) pour qu’elles comptent dans la marge.`}
        />
      )}

      {lines && whole.total.qty === 0 ? (
        <Card>
          <Empty description={`Aucun produit facturé en ${year}.`} />
        </Card>
      ) : (
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Card title={`Dépensé par magasin et par mois, ${year}`} bodyStyle={{ padding: 0 }}>
            <Table
              size="middle"
              pagination={false}
              loading={!lines && loading}
              scroll={{ x: "max-content" }}
              dataSource={monthRows}
              columns={[
                {
                  title: "Mois",
                  dataIndex: "month",
                  render: (v: string, r) => (
                    <Button type="link" style={{ padding: 0, height: "auto" }} onClick={() => setMonth(r.index)}>
                      {v}
                    </Button>
                  ),
                },
                ...whole.stores.map((s) => ({
                  title: s.store,
                  key: s.key,
                  align: "right" as const,
                  render: (_: unknown, r: (typeof monthRows)[number]) => <CostCell t={s.months[r.index]} />,
                })),
                { title: "Total", key: "total", align: "right" as const, render: (_: unknown, r) => <CostCell t={r} /> },
              ]}
              summary={() =>
                monthRows.length ? (
                  <Table.Summary.Row style={{ fontWeight: 600 }}>
                    <Table.Summary.Cell index={0}>Total {year}</Table.Summary.Cell>
                    {[...whole.stores, whole.total].map((t, i) => (
                      <Table.Summary.Cell key={i} index={i + 1} align="right">
                        <CostCell t={t} />
                      </Table.Summary.Cell>
                    ))}
                  </Table.Summary.Row>
                ) : null
              }
            />
          </Card>
          <Card title={`Par magasin, ${period}`} bodyStyle={{ padding: 0 }}>
            <Table<StoreRow>
              size="middle"
              pagination={false}
              loading={!lines && loading}
              dataSource={data.stores}
              locale={{ emptyText: `Aucun produit facturé en ${period}.` }}
              columns={[{ title: "Magasin", dataIndex: "store", render: (v: string) => <Text strong>{v}</Text> }, ...numberCols<StoreRow>()]}
              expandable={{
                expandedRowRender: (s) => (
                  <Table<ProductRow>
                    size="small"
                    pagination={false}
                    dataSource={s.products}
                    columns={[
                      { title: "Produit", dataIndex: "name", render: (v: string, p) => (p.unit ? `${v} (${p.unit})` : v) },
                      ...numberCols<ProductRow>(),
                    ]}
                  />
                ),
              }}
            />
          </Card>
          <Card title={`Par mois, ${year}`} bodyStyle={{ padding: 0 }}>
            <Table
              size="middle"
              pagination={false}
              loading={!lines && loading}
              dataSource={monthRows}
              columns={[{ title: "Mois", dataIndex: "month" }, ...numberCols<(typeof monthRows)[number]>()]}
              summary={() =>
                monthRows.length ? (
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0}>
                      <Text strong>Total {year}</Text>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={1} align="right">
                      <Text strong>{qtyFmt(whole.total.qty)}</Text>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={2} align="right">
                      <Text strong>{eur(whole.total.sold)}</Text>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={3} align="right">
                      <Text strong>{whole.total.soldKnown ? eur(whole.total.cost) : "–"}</Text>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={4} align="right">
                      <MarginCell t={whole.total} />
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={5} align="right">
                      <Text strong>{pct(whole.total)}</Text>
                    </Table.Summary.Cell>
                  </Table.Summary.Row>
                ) : null
              }
            />
          </Card>
          <Text type="secondary">
            Dépensé = prix d’achat pro des produits facturés à tes clients : le stock acheté et pas encore facturé n’est pas compté. Quantité en conditionnements (seaux, bidons, sacs). Le prix d’achat pro reste pour toi : il n’apparaît ni sur les factures, ni dans les exports.
          </Text>
        </Space>
      )}
    </div>
  );
};

export default ProductSales;
