import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Alert,
  Button,
  Col,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import { DeleteOutlined, ExperimentOutlined, MinusCircleOutlined, PlusOutlined } from "@ant-design/icons";

import { deleteProduct, frError, getCloud, newId, saveProduct, subscribeCloud, type Product } from "src/utils/cloud";

const { Title, Text } = Typography;

const PACK_UNITS = ["kg", "g", "L", "ml", "galets", "pièces"];
const KINDS: Record<string, string> = {
  ph_minus: "pH moins",
  ph_plus: "pH plus",
  tac_plus: "TAC +",
  choc: "Chlore choc",
  stab: "Stabilisant",
  sel: "Sel",
  galet: "Galets de chlore",
  liquide: "Chlore liquide",
  autre: "Autre",
};
const eur = (v: number | null | undefined) =>
  v === null || v === undefined || (v as any) === "" ? "—" : `${Number(v).toFixed(2).replace(".", ",")} €`;

type FormValues = {
  name: string;
  kind: string;
  pack: string;
  packSize: number | null;
  packUnit: string;
  price: number | null;
  variants: { id?: string; name: string; price: number | null }[];
};

/**
 * Catalogue de produits partagé avec l'iPhone (Firebase). Chaque produit peut avoir des marques
 * ou magasins avec leur propre prix : on choisit la marque à l'achat, le prix suit, la facture
 * n'affiche que le nom du produit.
 */
const Products = () => {
  const cloud = useSyncExternalStore(subscribeCloud, getCloud);
  const [editing, setEditing] = useState<string | null | undefined>(undefined); // undefined = fermé, null = nouveau
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<FormValues>();

  const list = useMemo(
    () => Object.values(cloud.products).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), "fr")),
    [cloud.products],
  );

  const open = (id: string | null) => {
    const p: any = id ? cloud.products[id] : null;
    form.setFieldsValue({
      name: p?.name || "",
      kind: p?.kind || "autre",
      pack: p?.pack || "",
      packSize: p?.packSize ?? null,
      packUnit: p?.packUnit || "kg",
      price: p?.price === "" ? null : (p?.price ?? null),
      variants: (p?.variants || []).map((v: any) => ({ id: v.id, name: v.name, price: v.price ?? null })),
    });
    setEditing(id);
  };

  const save = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const data: Product = {
        name: values.name.trim(),
        kind: values.kind,
        pack: (values.pack || "").trim(),
        packSize: values.packSize ?? null,
        packUnit: values.packUnit,
        price: values.price ?? null,
        variants: (values.variants || [])
          .filter((v) => (v?.name || "").trim())
          .map((v) => ({ id: v.id || newId(), name: v.name.trim(), price: v.price ?? null })),
      };
      await saveProduct(editing || null, data);
      message.success("Produit enregistré : il apparaît sur l'iPhone.");
      setEditing(undefined);
    } catch (err) {
      message.error(frError(err));
    }
    setSaving(false);
  };

  return (
    <>
      <Row style={{ marginBottom: 16 }} align="middle">
        <Col flex="auto">
          <Title level={2} style={{ margin: 0 }}>
            <ExperimentOutlined style={{ marginRight: 8 }} />
            Produits
          </Title>
          <Text type="secondary">Partagés avec Tournée sur l'iPhone, dans les deux sens.</Text>
        </Col>
        <Col>
          <Button type="primary" icon={<PlusOutlined />} disabled={cloud.status !== "ready"} onClick={() => open(null)}>
            Nouveau produit
          </Button>
        </Col>
      </Row>

      {cloud.status === "signedout" && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Connecte-toi à Tournée depuis l'encart en haut de la page Factures pour voir et modifier tes produits."
        />
      )}
      {cloud.status === "error" && <Alert type="error" showIcon style={{ marginBottom: 16 }} message={cloud.error} />}

      <Table
        rowKey="id"
        dataSource={list}
        loading={cloud.status === "connecting" || cloud.status === "loading"}
        pagination={false}
        locale={{ emptyText: <Empty description="Aucun produit" /> }}
        onRow={(record: any) => ({ onClick: () => open(record.id), style: { cursor: "pointer" } })}
        columns={[
          { title: "Produit", dataIndex: "name", render: (v: string) => <Text strong>{v}</Text> },
          { title: "Rôle", dataIndex: "kind", width: 150, render: (v: string) => KINDS[v] || "Autre" },
          { title: "Conditionnement", dataIndex: "pack", width: 170, render: (v: string) => v || "—" },
          { title: "Prix standard", dataIndex: "price", width: 130, align: "right", render: eur },
          {
            title: "Marques et magasins",
            key: "variants",
            render: (p: any) =>
              (p.variants || []).length ? (
                <Space size={[4, 4]} wrap>
                  {p.variants.map((v: any) => (
                    <Tag key={v.id}>
                      {v.name} · {eur(v.price)}
                    </Tag>
                  ))}
                </Space>
              ) : (
                <Text type="secondary">—</Text>
              ),
          },
        ]}
      />

      <Modal
        open={editing !== undefined}
        title={editing ? "Modifier le produit" : "Nouveau produit"}
        onCancel={() => setEditing(undefined)}
        width={640}
        footer={[
          editing ? (
            <Popconfirm
              key="del"
              title="Supprimer ce produit ?"
              description="Il disparaît aussi de l'iPhone. Les passages et factures déjà faits ne changent pas."
              okText="Supprimer"
              cancelText="Annuler"
              onConfirm={async () => {
                try {
                  await deleteProduct(editing);
                  message.success("Produit supprimé");
                  setEditing(undefined);
                } catch (err) {
                  message.error(frError(err));
                }
              }}
            >
              <Button danger icon={<DeleteOutlined />} style={{ float: "left" }}>
                Supprimer
              </Button>
            </Popconfirm>
          ) : null,
          <Button key="cancel" onClick={() => setEditing(undefined)}>
            Annuler
          </Button>,
          <Button key="save" type="primary" loading={saving} onClick={save}>
            Enregistrer
          </Button>,
        ]}
      >
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item name="name" label="Nom" rules={[{ required: true, message: "Nom requis" }]}>
            <Input placeholder="Ex. : Chlore lent galets 250 g" />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="pack" label="Conditionnement">
                <Input placeholder="Seau 5 kg, bidon 20 L…" />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="packSize" label="Contenance">
                <InputNumber min={0} style={{ width: "100%" }} decimalSeparator="," />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="packUnit" label="Unité">
                <Select options={PACK_UNITS.map((u) => ({ value: u, label: u }))} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="price" label="Prix de vente standard (€)">
                <InputNumber min={0} step={0.5} style={{ width: "100%" }} decimalSeparator="," />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="kind" label="Rôle (pour le calcul des doses)">
                <Select options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))} />
              </Form.Item>
            </Col>
          </Row>

          <Text strong>Marques et magasins</Text>
          <div style={{ marginBottom: 8 }}>
            <Text type="secondary">
              Une ligne par marque ou magasin, avec son prix. À l'achat, tu choisis la marque et le prix suit ; la facture
              n'affiche que le nom du produit.
            </Text>
          </div>
          <Form.List name="variants">
            {(fields, { add, remove }) => (
              <>
                {fields.map(({ key, name }) => (
                  <Row key={key} gutter={8} align="middle">
                    <Form.Item name={[name, "id"]} hidden>
                      <Input />
                    </Form.Item>
                    <Col flex="auto">
                      <Form.Item name={[name, "name"]} rules={[{ required: true, message: "Nom de la marque" }]}>
                        <Input placeholder="Ex. : Bayrol, Leroy Merlin, Desjoyaux" />
                      </Form.Item>
                    </Col>
                    <Col flex="140px">
                      <Form.Item name={[name, "price"]} rules={[{ required: true, message: "Prix" }]}>
                        <InputNumber min={0} step={0.5} style={{ width: "100%" }} decimalSeparator="," addonAfter="€" />
                      </Form.Item>
                    </Col>
                    <Col flex="32px">
                      <Form.Item>
                        <MinusCircleOutlined onClick={() => remove(name)} />
                      </Form.Item>
                    </Col>
                  </Row>
                ))}
                <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ id: newId(), name: "", price: null })}>
                  Ajouter une marque
                </Button>
              </>
            )}
          </Form.List>
        </Form>
      </Modal>
    </>
  );
};

export default Products;
