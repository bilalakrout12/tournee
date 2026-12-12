import { useMemo, useState } from "react";
import {
  Button,
  Col,
  ColorPicker,
  Divider,
  Form,
  Radio,
  Row,
  Select,
  Slider,
  Space,
  Switch,
  Typography,
  Upload,
  message,
} from "antd";
import { useAtom } from "jotai";
import { BgColorsOutlined, UploadOutlined } from "@ant-design/icons";
import { useLingui } from "@lingui/react";
import dayjs from "dayjs";
import isEmpty from "lodash/isEmpty";

import { organizationAtom } from "src/atoms/organization";
import InvoicePDF from "src/components/invoices/pdf";
import PdfLivePreview from "src/components/invoices/pdf-preview";
import {
  DEFAULT_APPEARANCE,
  FONT_OPTIONS,
  parseAppearance,
  type PdfAppearance,
} from "src/utils/appearance";

const { Title, Paragraph, Text } = Typography;

const toHex = (color: any): string =>
  typeof color === "string" ? color : color?.toHexString?.() || "#000000";

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

// Facture d'exemple pour l'aperçu
const sampleInvoice = (currency: string) => ({
  number: "FA-2026-042",
  kind: "invoice",
  subject: "Entretien de piscine – septembre",
  currency,
  date: dayjs().valueOf(),
  dueDate: dayjs().add(15, "day").valueOf(),
  customerNotes: "Merci pour votre confiance.",
  lineItems: [
    {
      id: "1",
      description: "Entretien complet – passages les 2, 9, 16, 23 et 30 septembre 2026",
      quantity: 5,
      unit: "passage",
      unitPrice: 45,
      total: 225,
    },
    {
      id: "2",
      description: "Produits de traitement (chlore, pH moins)",
      quantity: 1,
      unitPrice: 38.5,
      total: 38.5,
    },
  ],
  subTotal: 263.5,
  taxTotal: 0,
  total: 263.5,
});

const sampleClient = {
  civility: "M.",
  name: "Durand",
  address: "Chemin des Pins\n83990 Saint-Tropez",
  emails: ["client@exemple.fr"],
};

function SettingsAppearance() {
  const { i18n } = useLingui();
  const [form] = Form.useForm<PdfAppearance>();
  const [organization, setOrganization] = useAtom(organizationAtom);
  const [saving, setSaving] = useState(false);
  const saved = useMemo(
    () => parseAppearance(organization?.pdf_appearance),
    [organization?.pdf_appearance],
  );

  const watched = Form.useWatch((values: PdfAppearance) => values, form);
  const current: PdfAppearance = { ...saved, ...(watched || {}) };
  const hasCustomFont = Boolean(current.customFontRegular);

  const onFontUpload = async (file: File, field: "customFontRegular" | "customFontBold") => {
    if (!/\.(ttf|otf)$/i.test(file.name)) {
      message.error("Choisis un fichier de police .ttf ou .otf");
      return false;
    }
    if (file.size > 3 * 1024 * 1024) {
      message.error("Fichier trop lourd (3 Mo maximum)");
      return false;
    }
    const dataUrl = await readAsDataUrl(file);
    const updates: Partial<PdfAppearance> = { [field]: dataUrl, fontFamily: "custom" };
    if (field === "customFontRegular") {
      updates.customFontName = file.name.replace(/\.(ttf|otf)$/i, "");
    }
    form.setFieldsValue(updates);
    return false; // pas d'envoi réseau : tout reste en local
  };

  const onSubmit = async () => {
    setSaving(true);
    const values = { ...saved, ...form.getFieldsValue(true) };
    await setOrganization({ pdf_appearance: JSON.stringify(values) });
    setSaving(false);
  };

  if (isEmpty(organization)) return null;

  return (
    <Row gutter={32}>
      <Col xs={24} lg={10}>
        <Title level={3} style={{ marginTop: 0 }}>
          <Space>
            <BgColorsOutlined />
            Apparence de la facture
          </Space>
        </Title>
        <Paragraph type="secondary">
          S'applique aux factures et aux devis. L'aperçu se met à jour en direct.
        </Paragraph>

        <Form form={form} layout="vertical" initialValues={saved} onFinish={onSubmit}>
          <Form.Item label="Police d'écriture" name="fontFamily">
            <Select
              options={[
                ...FONT_OPTIONS,
                ...(hasCustomFont
                  ? [{ value: "custom", label: `${current.customFontName || "Ma police"} (importée)` }]
                  : []),
              ]}
            />
          </Form.Item>

          <Form.Item
            label="Importer une police"
            help="Fichier .ttf ou .otf (par ex. téléchargé sur Google Fonts). Le gras est facultatif."
          >
            <Space wrap>
              <Upload
                accept=".ttf,.otf"
                showUploadList={false}
                beforeUpload={(file) => onFontUpload(file, "customFontRegular")}
              >
                <Button icon={<UploadOutlined />}>Police normale</Button>
              </Upload>
              <Upload
                accept=".ttf,.otf"
                showUploadList={false}
                beforeUpload={(file) => onFontUpload(file, "customFontBold")}
                disabled={!hasCustomFont}
              >
                <Button icon={<UploadOutlined />} disabled={!hasCustomFont}>
                  Version grasse
                </Button>
              </Upload>
            </Space>
          </Form.Item>
          {/* Champs cachés pour garder la police importée dans le formulaire */}
          <Form.Item name="customFontRegular" hidden />
          <Form.Item name="customFontBold" hidden />
          <Form.Item name="customFontName" hidden />

          <Form.Item label={`Taille du texte (${current.fontSize} pt)`} name="fontSize">
            <Slider min={7} max={14} step={0.5} marks={{ 8: "Petit", 10: "Normal", 12: "Grand" }} />
          </Form.Item>

          <Divider orientation="left">Couleurs</Divider>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item label="Texte" name="textColor" getValueFromEvent={toHex}>
                <ColorPicker showText disabledAlpha />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Titres" name="titleColor" getValueFromEvent={toHex}>
                <ColorPicker showText disabledAlpha />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Traits" name="accentColor" getValueFromEvent={toHex}>
                <ColorPicker showText disabledAlpha />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            label="En-tête du tableau sur fond coloré"
            name="tableHeaderFilled"
            valuePropName="checked"
            help="Bandeau plein dans la couleur des titres, texte en blanc."
          >
            <Switch />
          </Form.Item>

          <Form.Item label="Préréglages">
            <Radio.Group
              optionType="button"
              onChange={(e) => form.setFieldsValue(e.target.value)}
              options={[
                { label: "Noir", value: { textColor: "#000000", titleColor: "#000000", accentColor: "#868686" } },
                { label: "Bleu piscine", value: { textColor: "#1f2933", titleColor: "#0a6e9e", accentColor: "#4fb3d9" } },
                { label: "Ardoise", value: { textColor: "#2d3748", titleColor: "#2d3748", accentColor: "#a0aec0" } },
                { label: "Pétrole et or", value: { textColor: "#1f2a2c", titleColor: "#1b363c", accentColor: "#b39457", tableHeaderFilled: true } },
              ]}
            />
          </Form.Item>

          <Space style={{ marginTop: 8, marginBottom: 40 }}>
            <Button type="primary" htmlType="submit" loading={saving}>
              Enregistrer
            </Button>
            <Button onClick={() => form.setFieldsValue({ ...DEFAULT_APPEARANCE, fontFamily: "Montserrat" })}>
              Revenir au style d'origine
            </Button>
          </Space>
        </Form>
      </Col>
      <Col xs={24} lg={14}>
        <Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
          Aperçu (facture d'exemple)
        </Text>
        <PdfLivePreview
          refreshKey={JSON.stringify({
            ...current,
            customFontRegular: current.customFontRegular?.length,
            customFontBold: current.customFontBold?.length,
          })}
          createDocument={() => (
            <InvoicePDF
              invoice={sampleInvoice(organization.currency || "EUR")}
              client={sampleClient}
              organization={organization}
              taxRates={[]}
              i18n={i18n}
              appearance={current}
            />
          )}
        />
      </Col>
    </Row>
  );
}

export default SettingsAppearance;
