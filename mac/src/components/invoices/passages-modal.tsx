import { useEffect, useMemo, useState } from "react";
import { Button, Calendar, Modal, Space, Typography, theme } from "antd";
import dayjs, { type Dayjs } from "dayjs";

import { multiplyDecimal } from "src/utils/currency";
import { formatPassageDates, normalizeDates, pluralizeUnit } from "src/utils/passages";

const { Text } = Typography;

type Props = {
  open: boolean;
  title?: string;
  initialDates: string[];
  unit?: string | null;
  unitPrice?: number;
  formatAmount: (amount: number) => string;
  onCancel: () => void;
  onConfirm: (dates: string[]) => void;
};

// Mois affiché à l'ouverture : celui des passages existants, sinon le mois en cours
// (ou le mois précédent en début de mois, quand on facture le mois écoulé)
const initialPanel = (dates: string[]): Dayjs => {
  if (dates.length > 0) return dayjs(dates[0]);
  const today = dayjs();
  return today.date() <= 10 ? today.subtract(1, "month") : today;
};

const PassagesModal = ({
  open,
  title,
  initialDates,
  unit,
  unitPrice,
  formatAmount,
  onCancel,
  onConfirm,
}: Props) => {
  const { token } = theme.useToken();
  const [selected, setSelected] = useState<string[]>([]);
  const [panel, setPanel] = useState<Dayjs>(dayjs());

  useEffect(() => {
    if (open) {
      const dates = normalizeDates(initialDates);
      setSelected(dates);
      setPanel(initialPanel(dates));
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- seulement à l'ouverture

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const toggle = (date: Dayjs) => {
    const iso = date.format("YYYY-MM-DD");
    setSelected((current) =>
      current.includes(iso)
        ? current.filter((d) => d !== iso)
        : normalizeDates([...current, iso]),
    );
  };

  const count = selected.length;
  const total = unitPrice !== undefined ? multiplyDecimal(count, unitPrice) : undefined;

  return (
    <Modal
      open={open}
      title={title || "Jours de passage"}
      onCancel={onCancel}
      width={420}
      footer={[
        <Button key="clear" onClick={() => setSelected([])} disabled={count === 0}>
          Tout décocher
        </Button>,
        <Button key="cancel" onClick={onCancel}>
          Annuler
        </Button>,
        <Button key="ok" type="primary" onClick={() => onConfirm(selected)}>
          Valider ({count})
        </Button>,
      ]}
    >
      <Text type="secondary">Clique sur chaque jour où tu es passé.</Text>
      <Calendar
        fullscreen={false}
        value={panel}
        onPanelChange={(date) => setPanel(date)}
        onSelect={(date, info) => {
          if (info?.source === "date") {
            toggle(date);
            setPanel(date);
          } else {
            setPanel(date);
          }
        }}
        fullCellRender={(current, info) => {
          if (info.type !== "date") return info.originNode;
          const iso = current.format("YYYY-MM-DD");
          const isSelected = selectedSet.has(iso);
          const inPanelMonth = current.month() === panel.month();
          return (
            <div
              style={{
                margin: "0 auto",
                width: 28,
                height: 28,
                lineHeight: "28px",
                borderRadius: 14,
                textAlign: "center",
                background: isSelected ? token.colorPrimary : undefined,
                color: isSelected
                  ? token.colorBgContainer
                  : inPanelMonth
                    ? token.colorText
                    : token.colorTextDisabled,
                fontWeight: isSelected ? 600 : undefined,
              }}
            >
              {current.date()}
            </div>
          );
        }}
      />
      <div
        style={{
          marginTop: 12,
          padding: "8px 12px",
          background: token.colorFillTertiary,
          borderRadius: token.borderRadius,
        }}
      >
        {count === 0 ? (
          <Text type="secondary">Aucun jour sélectionné</Text>
        ) : (
          <Space direction="vertical" size={2}>
            <Text strong>
              {count} {pluralizeUnit(unit || "passage", count)}
              {total !== undefined ? ` × ${formatAmount(unitPrice!)} = ${formatAmount(total)}` : ""}
            </Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {formatPassageDates(selected)}
            </Text>
          </Space>
        )}
      </div>
    </Modal>
  );
};

export default PassagesModal;
