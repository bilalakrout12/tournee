// Uniformiser les noms des clients : aperçu avant / après, modifiable, puis enregistrement
import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Checkbox, Input, Modal, Select, Space, Table, Tag, Typography, message } from "antd";
import { invoke } from "@tauri-apps/api/core";

import { normClientName, fullClientName } from "src/utils/names";
import { CIVILITIES } from "src/utils/messages";
import { clientEmails } from "src/utils/tournee";

const { Text } = Typography;

type Row = {
  id: string;
  before: string;
  civility: string;
  name: string;
  ambiguous: boolean;
  org: boolean;
  checked: boolean;
  client: any;
};

const fullClient = (client: any, extra: Record<string, unknown>) => ({
  name: client.name ?? null,
  code: client.code ?? null,
  address: client.address ?? null,
  emails: JSON.stringify(clientEmails(client)),
  phone: client.phone ?? null,
  website: client.website ?? null,
  registration_number: client.registration_number ?? null,
  vatin: client.vatin ?? null,
  civility: client.civility ?? null,
  ...extra,
});

const NormalizeNamesModal = ({ open, clients, onClose, onDone }: { open: boolean; clients: any[]; onClose: () => void; onDone: () => void }) => {
  const initial = useMemo<Row[]>(
    () =>
      clients.map((c) => {
        const n = normClientName(c.name || "", c.civility);
        const changed = n.name !== (c.name || "") || (n.civility || "") !== (c.civility || "");
        return { id: c.id, before: fullClientName(c), civility: n.civility, name: n.name, ambiguous: n.ambiguous, org: n.org, checked: changed, client: c };
      }),
    [clients, open],
  );
  const [rows, setRows] = useState<Row[]>(initial);
  const [saving, setSaving] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(true);
  // Recalculé à chaque ouverture
  useEffect(() => {
    if (open) setRows(initial);
  }, [open, initial]);

  const isChanged = (r: Row) => r.name !== (r.client.name || "") || (r.civility || "") !== (r.client.civility || "");
  const shown = onlyChanges ? rows.filter((r) => isChanged(r) || r.ambiguous || (!r.civility && !r.org)) : rows;
  const toApply = rows.filter((r) => r.checked && isChanged(r) && r.name.trim());
  const update = (id: string, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const apply = async () => {
    setSaving(true);
    let done = 0;
    try {
      for (const r of toApply) {
        await invoke("update_client", { clientId: r.id, updates: fullClient(r.client, { name: r.name.trim(), civility: r.civility || null }) });
        done += 1;
      }
      message.success(`${done} client${done > 1 ? "s" : ""} mis à jour`);
      onDone();
      onClose();
    } catch (error: any) {
      message.error(`Arrêt après ${done} client(s) : ${String(error?.message || error)}`);
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={980}
      title="Uniformiser les noms des clients"
      footer={
        <Space>
          <Button onClick={onClose}>Annuler</Button>
          <Button type="primary" loading={saving} disabled={!toApply.length} onClick={apply}>
            Enregistrer {toApply.length} modification{toApply.length > 1 ? "s" : ""}
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          message="Format : civilité + NOM en capitales + Prénom (ex. M. DUPONT Jean)."
          description="Vérifie surtout les lignes « à vérifier » (nom et prénom devinés) et les civilités manquantes. Les sociétés restent telles quelles. Rien n'est modifié avant « Enregistrer »."
        />
        <Checkbox checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)}>
          Afficher seulement les noms à changer ou à vérifier
        </Checkbox>
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={shown}
          scroll={{ y: 420 }}
          columns={[
            {
              title: "",
              width: 40,
              render: (_: unknown, r: Row) => (
                <Checkbox checked={r.checked} disabled={!isChanged(r)} onChange={(e) => update(r.id, { checked: e.target.checked })} />
              ),
            },
            { title: "Avant", dataIndex: "before", width: 260, render: (v: string) => <Text type="secondary">{v || "—"}</Text> },
            {
              title: "Civilité",
              width: 130,
              render: (_: unknown, r: Row) => (
                <Select
                  size="small"
                  allowClear
                  value={r.civility || undefined}
                  placeholder="—"
                  style={{ width: "100%" }}
                  options={CIVILITIES.map((c) => ({ value: c, label: c }))}
                  onChange={(v) => update(r.id, { civility: v || "", checked: true })}
                />
              ),
            },
            {
              title: "Après (NOM Prénom)",
              render: (_: unknown, r: Row) => (
                <Input size="small" value={r.name} onChange={(e) => update(r.id, { name: e.target.value, checked: true })} />
              ),
            },
            {
              title: "",
              width: 120,
              render: (_: unknown, r: Row) =>
                r.org ? <Tag>Société</Tag> : r.ambiguous ? <Tag color="orange">À vérifier</Tag> : !r.civility ? <Tag color="orange">Civilité ?</Tag> : null,
            },
          ]}
        />
      </Space>
    </Modal>
  );
};

export default NormalizeNamesModal;
