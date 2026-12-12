import { useMemo, useState } from "react";
import { Button, Col, Divider, Form, Input, Row, Space, Typography } from "antd";
import { useAtom } from "jotai";
import isEmpty from "lodash/isEmpty";

import { organizationAtom } from "src/atoms/organization";
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_VARIABLES,
  parseTemplates,
  renderTemplate,
  type MessageTemplates,
} from "src/utils/messages";

const { Title, Paragraph, Text } = Typography;

const EXAMPLE_VALUES = {
  civilite: "M.",
  nom: "Durand",
  numero: "FA-2026-042",
  mois: "septembre",
  montant: "263,50 €",
  echeance: "15/10/2026",
  prestation: "Entretien complet",
};

function SettingsMessages() {
  const [form] = Form.useForm<MessageTemplates>();
  const [organization, setOrganization] = useAtom(organizationAtom);
  const [saving, setSaving] = useState(false);
  const saved = useMemo(
    () => parseTemplates(organization?.message_templates),
    [organization?.message_templates],
  );
  const watched = Form.useWatch((values: MessageTemplates) => values, form);
  const current = { ...saved, ...(watched || {}) };
  const example = { ...EXAMPLE_VALUES, entreprise: organization?.name || "Mon entreprise" };

  const onSubmit = async (values: MessageTemplates) => {
    setSaving(true);
    await setOrganization({ message_templates: JSON.stringify({ ...saved, ...values }) });
    setSaving(false);
  };

  if (isEmpty(organization)) return null;

  return (
    <Row gutter={32}>
      <Col xs={24} lg={14}>
        <Title level={3} style={{ marginTop: 0 }}>
          <Space>
            Messages d'envoi
          </Space>
        </Title>
        <Paragraph type="secondary">
          Le texte pré-rempli quand tu cliques sur « Envoyer ». Tu pourras toujours le modifier
          avant de valider l'envoi.
        </Paragraph>

        <Form form={form} layout="vertical" initialValues={saved} onFinish={onSubmit}>
          <Divider orientation="left">Factures</Divider>
          <Form.Item label="Objet du mail" name="invoiceSubject">
            <Input />
          </Form.Item>
          <Form.Item label="Message (mail, SMS et WhatsApp)" name="invoiceBody">
            <Input.TextArea autoSize={{ minRows: 5 }} />
          </Form.Item>

          <Divider orientation="left">Devis</Divider>
          <Form.Item label="Objet du mail" name="quoteSubject">
            <Input />
          </Form.Item>
          <Form.Item label="Message (mail, SMS et WhatsApp)" name="quoteBody">
            <Input.TextArea autoSize={{ minRows: 5 }} />
          </Form.Item>

          <Divider orientation="left">Signature des e-mails</Divider>
          <Form.Item
            name="signature"
            extra="Ajoutée sous chaque e-mail envoyé en direct, avec ton logo. Vide : nom de l'entreprise, téléphone et site."
          >
            <Input.TextArea
              autoSize={{ minRows: 3 }}
              placeholder={"Bilal Akrout\nAqua Prestige Saint-Tropez\n06 48 25 18 59 · aquaprestigesttropez.com"}
            />
          </Form.Item>

          <Space style={{ marginBottom: 40 }}>
            <Button type="primary" htmlType="submit" loading={saving}>
              Enregistrer
            </Button>
            <Button onClick={() => form.setFieldsValue(DEFAULT_TEMPLATES)}>
              Revenir aux textes d'origine
            </Button>
          </Space>
        </Form>
      </Col>
      <Col xs={24} lg={10}>
        <Title level={5}>Variables disponibles</Title>
        <Space direction="vertical" size={4} style={{ marginBottom: 24 }}>
          {TEMPLATE_VARIABLES.map((variable) => (
            <div key={variable.key}>
              <Text code>{variable.key}</Text> {variable.label}
            </div>
          ))}
        </Space>
        <Title level={5}>Exemple de facture</Title>
        <div
          style={{
            whiteSpace: "pre-wrap",
            background: "#f5f5f5",
            padding: 12,
            borderRadius: 6,
            fontSize: 13,
          }}
        >
          <Text strong>{renderTemplate(current.invoiceSubject || "", example)}</Text>
          {"\n\n"}
          {renderTemplate(current.invoiceBody || "", example)}
        </div>
      </Col>
    </Row>
  );
}

export default SettingsMessages;
