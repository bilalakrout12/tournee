import { useEffect, useState } from "react";
import {
  Button,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from "antd";
import { useAtomValue, useSetAtom } from "jotai";
import {
  AppstoreOutlined,
  CalendarOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import { useLingui } from "@lingui/react";

import {
  servicesAtom,
  setServicesAtom,
  saveServiceAtom,
  deleteServiceAtom,
  type Service,
} from "src/atoms/service";
import { organizationAtom } from "src/atoms/organization";
import { taxRatesAtom, setTaxRatesAtom } from "src/atoms/tax-rate";
import { getFormattedNumber } from "src/utils/currencies";

const { Title, Paragraph } = Typography;

const SettingsServices = () => {
  const { i18n } = useLingui();
  const [form] = Form.useForm();
  const organization = useAtomValue(organizationAtom);
  const services = useAtomValue(servicesAtom);
  const setServices = useSetAtom(setServicesAtom);
  const saveService = useSetAtom(saveServiceAtom);
  const deleteService = useSetAtom(deleteServiceAtom);
  const taxRates = useAtomValue(taxRatesAtom);
  const setTaxRates = useSetAtom(setTaxRatesAtom);
  const [editing, setEditing] = useState<Partial<Service> | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setServices();
    setTaxRates();
  }, [setServices, setTaxRates]);

  const openEditor = (service?: Service) => {
    const values = service || {
      unit: "passage",
      usesCalendar: false,
      taxRate: (taxRates as any[]).find((rate) => rate.isDefault)?.id,
    };
    setEditing(values);
    form.resetFields();
    form.setFieldsValue(values);
  };

  const onSubmit = async (values: Partial<Service>) => {
    setSaving(true);
    const ok = await saveService({ ...values, id: editing?.id });
    setSaving(false);
    if (ok) setEditing(null);
  };

  return (
    <>
      <Row align="middle" style={{ marginBottom: 16 }}>
        <Col flex="auto">
          <Title level={3} style={{ margin: 0 }}>
            <Space>
              <AppstoreOutlined />
              Prestations
            </Space>
          </Title>
        </Col>
        <Col>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openEditor()}>
            Nouvelle prestation
          </Button>
        </Col>
      </Row>
      <Paragraph type="secondary">
        Les prestations apparaissent dans le menu déroulant des lignes de facture et de devis. Le
        prix indiqué ici est le prix par défaut : tu peux fixer un prix différent pour chaque client
        dans sa fiche.
      </Paragraph>

      <Table dataSource={services} rowKey="id" pagination={false}>
        <Table.Column title="Nom" dataIndex="name" />
        <Table.Column
          title="Prix par défaut"
          key="unitPrice"
          render={(service: Service) =>
            `${getFormattedNumber(
              service.unitPrice,
              organization?.currency || "EUR",
              i18n.locale,
              organization,
            )}${service.unit ? ` / ${service.unit}` : ""}`
          }
        />
        <Table.Column
          title="Calendrier"
          key="usesCalendar"
          render={(service: Service) =>
            service.usesCalendar ? (
              <Tag icon={<CalendarOutlined />} color="blue">
                Jours de passage
              </Tag>
            ) : null
          }
        />
        <Table.Column
          key="actions"
          align="right"
          render={(service: Service) => (
            <Space>
              <Button type="text" icon={<EditOutlined />} onClick={() => openEditor(service)} />
              <Popconfirm
                title="Supprimer cette prestation ?"
                description="Les factures existantes ne sont pas modifiées."
                okText="Supprimer"
                cancelText="Annuler"
                onConfirm={() => deleteService(service.id)}
              >
                <Button type="text" danger icon={<DeleteOutlined />} />
              </Popconfirm>
            </Space>
          )}
        />
      </Table>

      <Modal
        title={editing?.id ? "Modifier la prestation" : "Nouvelle prestation"}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => form.submit()}
        okText="Enregistrer"
        cancelText="Annuler"
        confirmLoading={saving}
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={onSubmit}>
          <Form.Item
            label="Nom (dans le menu déroulant)"
            name="name"
            rules={[{ required: true, message: "Donne un nom à la prestation" }]}
          >
            <Input placeholder="Entretien complet" />
          </Form.Item>
          <Form.Item
            label="Texte sur la facture"
            name="description"
            help="Laisse vide pour reprendre le nom."
          >
            <Input.TextArea
              autoSize={{ minRows: 2 }}
              placeholder="Entretien complet de la piscine (nettoyage, contrôle et réglage de l'eau)"
            />
          </Form.Item>
          <Row gutter={16} style={{ marginTop: 16 }}>
            <Col span={12}>
              <Form.Item
                label="Prix par défaut"
                name="unitPrice"
                rules={[{ required: true, message: "Indique un prix" }]}
              >
                <InputNumber
                  min={0}
                  step={0.5}
                  precision={2}
                  addonAfter="€"
                  style={{ width: "100%" }}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Unité" name="unit" help="passage, heure, forfait…">
                <Input placeholder="passage" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="TVA" name="taxRate" style={{ marginTop: 16 }}>
            <Select
              allowClear
              placeholder="Aucune"
              options={(taxRates as any[]).map((rate) => ({
                value: rate.id,
                label: `${rate.name} ${rate.percentage}%`,
              }))}
            />
          </Form.Item>
          <Form.Item
            label="Ouvrir le calendrier des jours de passage"
            name="usesCalendar"
            valuePropName="checked"
            help="La quantité devient le nombre de jours cochés, et les dates s'écrivent sur la facture."
          >
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
};

export default SettingsServices;
