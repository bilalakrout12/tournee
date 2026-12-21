import { useState, useSyncExternalStore } from "react";
import { Alert, Button, Select, Space, message } from "antd";
import { useAtomValue } from "jotai";

import { organizationIdAtom } from "src/atoms/organization";
import { getLinkReport, linkPool, subscribeLinks } from "src/utils/link";
import { fullClientName } from "src/utils/names";

const NEW = "__new__";

/** Fiches de l'iPhone dont le client n'est pas certain : à toi de choisir */
const LinkAlert = ({ clients, onDone }: { clients: any[]; onDone: () => void }) => {
  const report = useSyncExternalStore(subscribeLinks, getLinkReport);
  const organizationId = useAtomValue(organizationIdAtom);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!report.todo.length || !organizationId) return null;

  const link = async (poolId: string) => {
    setBusy(poolId);
    try {
      await linkPool(organizationId, poolId, choice[poolId] === NEW ? null : choice[poolId]);
      message.success("Fiche rattachée");
      onDone();
    } catch (error: any) {
      message.error(String(error?.message || error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginBottom: 16 }}
      message={report.todo.length > 1 ? `${report.todo.length} fiches de l'iPhone à rattacher` : "1 fiche de l'iPhone à rattacher"}
      description={
        <Space direction="vertical" style={{ width: "100%" }}>
          {report.todo.map((x) => {
            const likely = clients.filter((c) => x.candidates.includes(c.id));
            const others = clients.filter((c) => !x.candidates.includes(c.id));
            const opt = (c: any) => ({ value: c.id, label: fullClientName(c) });
            return (
              <Space key={x.poolId} wrap>
                <strong>{x.name}</strong>
                <Select
                  style={{ width: 300 }}
                  placeholder="Quel client du Mac ?"
                  showSearch
                  optionFilterProp="label"
                  value={choice[x.poolId]}
                  onChange={(v) => setChoice({ ...choice, [x.poolId]: v })}
                  options={[
                    { value: NEW, label: "Créer un nouveau client" },
                    ...(likely.length ? [{ label: "Proches", options: likely.map(opt) }] : []),
                    { label: "Tous les clients", options: others.map(opt) },
                  ]}
                />
                <Button type="primary" disabled={!choice[x.poolId]} loading={busy === x.poolId} onClick={() => link(x.poolId)}>
                  Rattacher
                </Button>
              </Space>
            );
          })}
        </Space>
      }
    />
  );
};

export default LinkAlert;
