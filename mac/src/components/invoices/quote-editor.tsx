import { Button, Card, Col, Form, Input, InputNumber, Row, Select, Space, Typography } from "antd";
import type { FormInstance } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import find from "lodash/find";

import { priceForClient, type ClientPrices, type Service } from "src/atoms/service";
import { FREQUENCY_OPTIONS, MONTH_OPTIONS, makePeriod, monthIndex } from "src/utils/quote";
import { PASSAGES_SEPARATOR } from "src/utils/passages";

const { Text } = Typography;

/** Période en mois seuls (de / à), sans année : le devis vaut chaque année */
const MonthRange = ({
  value,
  onChange,
}: {
  value?: [string, string];
  onChange?: (value: [string, string] | undefined) => void;
}) => {
  const start = monthIndex(value?.[0]);
  const end = monthIndex(value?.[1]) ?? start;
  const set = (nextStart: number | null | undefined, nextEnd: number | null | undefined) => {
    if (nextStart == null) return onChange?.(undefined);
    onChange?.(makePeriod(nextStart, nextEnd ?? nextStart));
  };
  return (
    <Space.Compact style={{ width: "100%" }}>
      <Select
        allowClear
        placeholder="De (mois)"
        style={{ width: "50%" }}
        options={MONTH_OPTIONS}
        value={start ?? undefined}
        onChange={(m) => set(m, end ?? m)}
      />
      <Select
        placeholder="À (mois)"
        style={{ width: "50%" }}
        options={MONTH_OPTIONS}
        value={end ?? undefined}
        disabled={start == null}
        onChange={(m) => set(start, m)}
      />
    </Space.Compact>
  );
};

type Props = {
  form: FormInstance;
  services: Service[];
  clientPrices: ClientPrices;
};

/**
 * Éditeur d'un devis d'entretien :
 *  1. la prestation (ce qui est inclus et prix par passage)
 *  2. le planning : Période (mois de / à) et Fréquence de passage
 */
const QuoteEditor = ({ form, services, clientPrices }: Props) => {
  const schedule = Form.useWatch(["quoteDetails", "schedule"], { form, preserve: true }) || [];

  // Choix d'une prestation du catalogue : remplit le titre, les éléments inclus et le prix
  const applyService = (serviceId?: string) => {
    const service = find(services, { id: serviceId });
    const current = form.getFieldValue("quoteDetails") || {};
    if (!service) {
      form.setFieldValue("quoteDetails", { ...current, serviceId: null });
      return;
    }
    // Description du catalogue : 1re ligne = titre, lignes suivantes = éléments inclus
    const lines = (service.description || "").split("\n");
    const firstLine = lines[0]?.split(PASSAGES_SEPARATOR)[0].replace(/\s*:\s*$/, "").trim();
    const rest = lines.slice(1).join("\n").trim();
    form.setFieldValue("quoteDetails", {
      ...current,
      serviceId: service.id,
      title: firstLine || service.name,
      included: rest || current.included || "",
      pricePerPassage:
        priceForClient(service, form.getFieldValue("clientId"), clientPrices) ??
        current.pricePerPassage,
    });
  };

  return (
    <>
      <Card size="small" title="Prestation" style={{ marginBottom: 16 }}>
        <Row gutter={16}>
          <Col span={16}>
            {services.length > 0 && (
              <Form.Item label="Depuis le catalogue" name={["quoteDetails", "serviceId"]}>
                <Select
                  allowClear
                  placeholder="Choisir une prestation (facultatif)"
                  options={services.map((service) => ({ value: service.id, label: service.name }))}
                  onChange={applyService}
                />
              </Form.Item>
            )}
            <Form.Item
              label="Intitulé de la prestation"
              name={["quoteDetails", "title"]}
              rules={[{ required: true, message: "Donne un nom à la prestation" }]}
            >
              <Input placeholder="Entretien complet" />
            </Form.Item>
            <Form.Item
              label="Ce qui est inclus dans chaque passage"
              name={["quoteDetails", "included"]}
              help="Un élément par ligne : il apparaîtra en liste à tirets sur le devis."
            >
              <Input.TextArea
                autoSize={{ minRows: 4 }}
                placeholder={
                  "Aspiration du bassin\nNettoyage de la poche filtrante\nÉquilibrage de l'eau\nVérification des installations"
                }
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item
              label="Prix par passage"
              name={["quoteDetails", "pricePerPassage"]}
              rules={[{ required: true, message: "Indique le prix" }]}
            >
              <InputNumber
                min={0}
                step={0.5}
                precision={2}
                addonAfter="€"
                style={{ width: "100%" }}
                size="large"
              />
            </Form.Item>
          </Col>
        </Row>
      </Card>

      <Card size="small" title="Planning des passages" style={{ marginBottom: 16 }}>
        <Row gutter={12} style={{ marginBottom: 8 }}>
          <Col span={10}>
            <Text strong>Période</Text>
          </Col>
          <Col span={12}>
            <Text strong>Fréquence de passage</Text>
          </Col>
        </Row>
        <Form.List name={["quoteDetails", "schedule"]}>
          {(fields, { add, remove }) => (
            <>
              {fields.map((field) => (
                <Row gutter={12} key={field.key} align="top">
                  <Col span={10}>
                    <Form.Item name={[field.name, "period"]}>
                      <MonthRange />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Space.Compact style={{ width: "100%" }}>
                      <Form.Item name={[field.name, "frequency"]} noStyle>
                        <Select
                          style={{
                            width: schedule[field.name]?.frequency === "custom" ? "45%" : "100%",
                          }}
                          options={FREQUENCY_OPTIONS}
                          placeholder="Choisir"
                        />
                      </Form.Item>
                      {schedule[field.name]?.frequency === "custom" && (
                        <Form.Item name={[field.name, "custom"]} noStyle>
                          <Input
                            style={{ width: "55%" }}
                            placeholder="ex. Remise en route : 3 passages"
                          />
                        </Form.Item>
                      )}
                    </Space.Compact>
                  </Col>
                  <Col span={2}>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => remove(field.name)}
                      aria-label="Supprimer la ligne"
                    />
                  </Col>
                </Row>
              ))}
              <Button
                type="dashed"
                icon={<PlusOutlined />}
                onClick={() => add({ frequency: "weekly" })}
              >
                Ajouter une période
              </Button>
            </>
          )}
        </Form.List>
      </Card>
    </>
  );
};

export default QuoteEditor;
