import { useMemo, useState, useSyncExternalStore } from "react";
import { Alert, Button, Card, Col, Form, Input, List, Row, Select, Space, Statistic, Typography } from "antd";
import { CloudSyncOutlined } from "@ant-design/icons";
import { useLingui } from "@lingui/react";
import { useAtomValue } from "jotai";

import { organizationAtom } from "src/atoms/organization";
import { getMirror, subscribeMirror } from "src/utils/remote";
import { getSyncReport, subscribeSync } from "src/utils/sync";
import { getFormattedNumber } from "src/utils/currencies";
import {
  cloudSignIn,
  cloudSignOut,
  currentMonth,
  frError,
  getCloud,
  monthName,
  monthSummary,
  shiftMonth,
  shortDay,
  subscribeCloud,
} from "src/utils/cloud";

const { Text } = Typography;

/** Mois proposé par défaut : le mois précédent jusqu'au 15, ensuite le mois en cours */
const defaultMonth = () => (new Date().getDate() <= 15 ? shiftMonth(currentMonth(), -1) : currentMonth());

/**
 * Encart « Tournée » en tête des factures : passages envoyés par l'iPhone, en direct,
 * et préparation des factures du mois.
 */
const TourneeLive = ({ onPrepare }: { onPrepare: (month: string) => void }) => {
  const { i18n } = useLingui();
  const organization = useAtomValue(organizationAtom);
  const cloud = useSyncExternalStore(subscribeCloud, getCloud);
  const mirror = useSyncExternalStore(subscribeMirror, getMirror);
  const shared = useSyncExternalStore(subscribeSync, getSyncReport);
  const [month, setMonth] = useState(defaultMonth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => monthSummary(cloud, month), [cloud, month]);
  const months = useMemo(
    () => Array.from({ length: 6 }, (_, k) => shiftMonth(currentMonth(), -k)).map((m) => ({ value: m, label: monthName(m) })),
    [],
  );
  const money = (amount: number) => getFormattedNumber(amount, organization?.currency || "EUR", i18n.locale, organization);

  const title = (
    <Space>
      <CloudSyncOutlined />
      Tournée
      {cloud.email && <Text type="secondary" style={{ fontWeight: 400 }}>· {cloud.email}</Text>}
    </Space>
  );

  if (cloud.status === "loading") {
    return <Card size="small" title={title} style={{ marginBottom: 16 }} loading />;
  }

  if (cloud.status === "signedout") {
    return (
      <Card size="small" title={title} style={{ marginBottom: 16 }}>
        <Text type="secondary">
          Connecte-toi avec le même compte que sur ton iPhone : les passages validés sur le terrain arrivent ici
          tout seuls, et les factures du mois se préparent en un clic.
        </Text>
        <Form
          layout="inline"
          style={{ marginTop: 12, rowGap: 8 }}
          onFinish={async (values: { email: string; password: string }) => {
            setBusy(true);
            setError(null);
            try {
              await cloudSignIn(values.email, values.password);
            } catch (err) {
              setError(frError(err));
            }
            setBusy(false);
          }}
        >
          <Form.Item name="email" rules={[{ required: true, message: "E-mail requis" }]}>
            <Input type="email" placeholder="E-mail" autoComplete="username" style={{ width: 240 }} />
          </Form.Item>
          <Form.Item name="password" rules={[{ required: true, message: "Mot de passe requis" }]}>
            <Input.Password placeholder="Mot de passe" autoComplete="current-password" style={{ width: 200 }} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" loading={busy}>
              Se connecter
            </Button>
          </Form.Item>
        </Form>
        {error && <Alert type="error" showIcon style={{ marginTop: 12 }} message={error} />}
      </Card>
    );
  }

  const updated = cloud.updatedAt ? new Date(cloud.updatedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <Card
      size="small"
      title={title}
      style={{ marginBottom: 16 }}
      extra={
        <Button type="link" size="small" onClick={() => cloudSignOut()}>
          Se déconnecter
        </Button>
      }
    >
      {cloud.status === "error" && (
        <Alert type="error" showIcon style={{ marginBottom: 12 }} message={cloud.error || "Synchronisation interrompue."} />
      )}
      <Row gutter={24} align="middle">
        <Col flex="none">
          <Select value={month} options={months} onChange={setMonth} style={{ width: 170 }} />
        </Col>
        <Col flex="none">
          <Statistic title="Passages" value={summary.passages} loading={cloud.status === "connecting"} />
        </Col>
        <Col flex="none">
          <Statistic title="Clients" value={summary.clients} loading={cloud.status === "connecting"} />
        </Col>
        <Col flex="none">
          <Statistic title="À facturer" value={money(summary.total)} loading={cloud.status === "connecting"} />
        </Col>
        <Col flex="auto" style={{ textAlign: "right" }}>
          <Space direction="vertical" size={2} align="end">
            <Button type="primary" disabled={!summary.lines} onClick={() => onPrepare(month)}>
              Préparer les factures de {monthName(month)}
            </Button>
            {updated && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                Synchronisé avec l'iPhone · {updated}
              </Text>
            )}
            {mirror.error ? (
              <Text type="danger" style={{ fontSize: 12 }}>
                Devis sur l'iPhone : copie impossible ({mirror.error})
              </Text>
            ) : mirror.at ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                Devis sur l'iPhone prêts · réglages copiés à{" "}
                {new Date(mirror.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
              </Text>
            ) : (
              <Text type="secondary" style={{ fontSize: 12 }}>
                Copie des réglages pour les devis iPhone…
              </Text>
            )}
            {shared.at ? (
              shared.error ? (
                <Text type="danger" style={{ fontSize: 12 }}>
                  Base partagée : erreur ({shared.error})
                </Text>
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Base partagée à jour à{" "}
                  {new Date(shared.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                  {shared.refused ? ` · ${shared.refused} modification(s) refusée(s)` : ""}
                </Text>
              )
            ) : null}
          </Space>
        </Col>
      </Row>
      {summary.recent.length > 0 && (
        <List
          size="small"
          style={{ marginTop: 12 }}
          header={<Text type="secondary">Derniers passages et lignes de {monthName(month)}</Text>}
          dataSource={summary.recent}
          renderItem={(item) => (
            <List.Item style={{ paddingInline: 0 }}>
              {/* Une ligne par passage : date à largeur fixe, nom jamais coupé (« … » si trop long) */}
              <div style={{ display: "flex", alignItems: "baseline", gap: 12, width: "100%", minWidth: 0 }}>
                <Text type="secondary" style={{ flex: "0 0 96px", whiteSpace: "nowrap" }}>
                  {shortDay(item.date)}
                </Text>
                <Text ellipsis={{ tooltip: true }} style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap" }}>
                  <Text strong>{item.client}</Text>
                  {item.label ? ` · ${item.label}` : ""}
                </Text>
              </div>
            </List.Item>
          )}
        />
      )}
    </Card>
  );
};

export default TourneeLive;
