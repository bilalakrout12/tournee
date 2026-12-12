import { useMemo, useState } from "react";
import { Button, Col, Divider, Form, Input, Radio, Row, Space, Typography } from "antd";
import { useAtom } from "jotai";
import { FileTextOutlined, PlusOutlined } from "@ant-design/icons";
import { useLingui } from "@lingui/react";
import dayjs from "dayjs";
import isEmpty from "lodash/isEmpty";

import { organizationAtom } from "src/atoms/organization";
import InvoicePDF from "src/components/invoices/pdf";
import PdfLivePreview from "src/components/invoices/pdf-preview";
import {
  DEFAULT_DOCUMENT_TEXTS,
  SUGGESTIONS,
  parseDocumentTexts,
  type DocumentTexts,
} from "src/utils/documents";

const { Title, Paragraph, Text } = Typography;

const sampleDocument = (kind: "quote" | "invoice", currency: string) => ({
  kind,
  number: kind === "quote" ? "DEV-2026-12" : "FA-2026-042",
  subject: "Maintenance de piscine",
  currency,
  date: dayjs().valueOf(),
  dueDate: dayjs().add(kind === "quote" ? 30 : 15, "day").valueOf(),
  customerNotes: kind === "quote" ? "" : "Merci pour votre confiance.",
  quoteDetails:
    kind === "quote"
      ? {
          title: "Entretien complet",
          included:
            "Aspiration du bassin\nNettoyage de la poche filtrante\nÉquilibrage de l'eau\nVérification des installations",
          pricePerPassage: 70,
          schedule: [
            { period: ["2027-05", "2027-05"], frequency: "custom", custom: "Remise en route : 3 passages" },
            { period: ["2027-05", "2027-09"], frequency: "weekly" },
            { period: ["2027-09", "2027-10"], frequency: "biweekly" },
          ],
        }
      : undefined,
  lineItems: [
    {
      id: "1",
      description:
        "Entretien complet :\n- Aspiration du bassin\n- Nettoyage de la poche filtrante\n- Équilibrage de l'eau",
      quantity: 1,
      unit: "passage",
      unitPrice: 70,
      total: 70,
    },
  ],
  subTotal: 70,
  taxTotal: 0,
  total: 70,
});

const sampleClient = { civility: "M.", name: "Durand", address: "Chemin des Pins\n83990 Saint-Tropez" };

// Ajoute une suggestion au texte existant (sans l'écraser)
const appendText = (current: string | undefined, addition: string) =>
  current && current.trim() ? `${current.trim()}\n${addition}` : addition;

function SettingsDocuments() {
  const { i18n } = useLingui();
  const [form] = Form.useForm<DocumentTexts>();
  const [organization, setOrganization] = useAtom(organizationAtom);
  const [saving, setSaving] = useState(false);
  const [previewKind, setPreviewKind] = useState<"quote" | "invoice">("quote");
  const saved = useMemo(
    () => parseDocumentTexts(organization?.document_texts),
    [organization?.document_texts],
  );
  const watched = Form.useWatch((values: DocumentTexts) => values, form);
  const current: DocumentTexts = { ...saved, ...(watched || {}) };

  const onSubmit = async (values: DocumentTexts) => {
    setSaving(true);
    await setOrganization({ document_texts: JSON.stringify({ ...saved, ...values }) });
    setSaving(false);
  };

  if (isEmpty(organization)) return null;

  return (
    <Row gutter={32}>
      <Col xs={24} lg={11}>
        <Title level={3} style={{ marginTop: 0 }}>
          <Space>
            <FileTextOutlined />
            Textes des devis et factures
          </Space>
        </Title>
        <Paragraph type="secondary">
          Propres à {organization.name}. Chaque autre entreprise a ses propres textes.
        </Paragraph>

        <Form form={form} layout="vertical" initialValues={saved} onFinish={onSubmit}>
          <Form.Item
            label="Activité"
            name="activity"
            help="Affichée sous le nom de l'entreprise, ex. « Pisciniste »."
          >
            <Input placeholder="Pisciniste" />
          </Form.Item>

          <Form.Item
            label="Mentions légales (devis et factures)"
            name="legalMentions"
            style={{ marginTop: 16 }}
          >
            <Input.TextArea autoSize={{ minRows: 2 }} placeholder="Imprimées sous le tableau" />
          </Form.Item>
          <Button
            size="small"
            icon={<PlusOutlined />}
            style={{ marginTop: -12, marginBottom: 16 }}
            onClick={() =>
              form.setFieldValue(
                "legalMentions",
                appendText(form.getFieldValue("legalMentions"), SUGGESTIONS.legalMentionsMicro),
              )
            }
          >
            TVA non applicable (micro-entreprise)
          </Button>

          <Divider orientation="left">Devis</Divider>
          <Form.Item label="Conditions" name="quoteTerms">
            <Input.TextArea autoSize={{ minRows: 3 }} />
          </Form.Item>
          <Form.Item
            label="Phrase au-dessus du cadre Date / Signature"
            name="quoteAcceptance"
          >
            <Input.TextArea autoSize={{ minRows: 2 }} />
          </Form.Item>

          <Divider orientation="left">Factures</Divider>
          <Form.Item label="Conditions de paiement" name="invoiceTerms">
            <Input.TextArea autoSize={{ minRows: 3 }} placeholder="Imprimées en bas des factures" />
          </Form.Item>
          <Button
            size="small"
            icon={<PlusOutlined />}
            style={{ marginTop: -12, marginBottom: 8 }}
            onClick={() =>
              form.setFieldValue(
                "invoiceTerms",
                appendText(form.getFieldValue("invoiceTerms"), SUGGESTIONS.invoiceTermsPro),
              )
            }
          >
            Pénalités de retard (obligatoire pour les clients professionnels)
          </Button>

          <Space style={{ marginTop: 24, marginBottom: 40 }}>
            <Button type="primary" htmlType="submit" loading={saving}>
              Enregistrer
            </Button>
            <Button
              onClick={() =>
                form.setFieldsValue({
                  quoteTerms: DEFAULT_DOCUMENT_TEXTS.quoteTerms,
                  quoteAcceptance: DEFAULT_DOCUMENT_TEXTS.quoteAcceptance,
                })
              }
            >
              Textes de devis par défaut
            </Button>
          </Space>
        </Form>
      </Col>
      <Col xs={24} lg={13}>
        <Space style={{ marginBottom: 8 }}>
          <Text type="secondary">Aperçu</Text>
          <Radio.Group
            size="small"
            optionType="button"
            value={previewKind}
            onChange={(e) => setPreviewKind(e.target.value)}
            options={[
              { label: "Devis", value: "quote" },
              { label: "Facture", value: "invoice" },
            ]}
          />
        </Space>
        <PdfLivePreview
          refreshKey={JSON.stringify({ current, previewKind, logo: organization.logo?.length })}
          createDocument={() => (
            <InvoicePDF
              invoice={sampleDocument(previewKind, organization.currency || "EUR")}
              client={sampleClient}
              organization={organization}
              taxRates={[]}
              i18n={i18n}
              texts={current}
            />
          )}
        />
      </Col>
    </Row>
  );
}

export default SettingsDocuments;
