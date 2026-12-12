import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  Button,
  Col,
  Input,
  Space,
  Table,
  Typography,
  Row,
  Dropdown,
  MenuProps,
  Popconfirm,
} from "antd";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ImportOutlined,
  FileProtectOutlined,
  FileTextOutlined,
  MoreOutlined,
  CopyOutlined,
  EditOutlined,
  DeleteOutlined,
} from "@ant-design/icons";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import dayjs from "dayjs";
import filter from "lodash/filter";
import get from "lodash/get";
import includes from "lodash/includes";
import some from "lodash/some";
import toString from "lodash/toString";

import {
  invoicesAtom,
  setInvoicesAtom,
  duplicateInvoiceAtom,
  deleteInvoiceAtom,
  type DocumentKind,
} from "src/atoms/invoice";
import { organizationAtom } from "src/atoms/organization";
import { getFormattedNumber } from "src/utils/currencies";
import { useDateFormatter } from "src/utils/date";
import InvoiceStateSelect from "src/components/invoices/state-select";
import TourneeImport from "src/components/invoices/tournee-import";
import TourneeLive from "src/components/invoices/tournee-live";

const { Title } = Typography;

const searchAtom = atom<string>("");

// Libellés en clair : construits au chargement du module, ils ne peuvent pas
// passer par t`` (les traductions ne sont pas encore chargées à ce moment-là,
// ce qui affichait des identifiants illisibles dans le filtre « État »).
// "confirmed" n'existe pas : l'état réel est "sent".
const stateFilter = [
  { text: "Brouillon", value: "draft" },
  { text: "Envoyée", value: "sent" },
  { text: "Payée", value: "paid" },
  { text: "Annulée", value: "void" },
];

const quoteStateFilter = [
  { text: "Brouillon", value: "draft" },
  { text: "Envoyé", value: "sent" },
  { text: "Accepté", value: "accepted" },
  { text: "Refusé", value: "declined" },
];

const Invoices = ({ kind = "invoice" }: { kind?: DocumentKind }) => {
  const isQuote = kind === "quote";
  const basePath = isQuote ? "/quotes" : "/invoices";
  const [importOpen, setImportOpen] = useState(false);
  const [cloudMonth, setCloudMonth] = useState<string | null>(null);
  const { i18n } = useLingui();
  const navigate = useNavigate();
  const formatDate = useDateFormatter();

  const organization = useAtomValue(organizationAtom);
  // La liste est partagée entre factures et devis : on ne garde que le bon type,
  // pour ne jamais afficher (même une seconde) des factures dans l'écran Devis
  const allDocuments = useAtomValue(invoicesAtom);
  const invoices = useMemo(
    () => allDocuments.filter((doc: any) => (doc.kind || "invoice") === kind),
    [allDocuments, kind],
  );
  const setInvoices = useSetAtom(setInvoicesAtom);
  const duplicateInvoice = useSetAtom(duplicateInvoiceAtom);
  const deleteInvoice = useSetAtom(deleteInvoiceAtom);
  const [search, setSearch] = useAtom(searchAtom);

  useEffect(() => {
    if (location.pathname === basePath) {
      setInvoices(kind);
    }
  }, [setInvoices, kind, basePath]);

  const searchInvoices = () => {
    return filter(invoices, (invoice: any) => {
      return some(["clientName", "number", "customerNotes", "total"], (field) => {
        const value = get(invoice, field);
        return includes(toString(value).toLowerCase(), search.toLowerCase());
      });
    });
  };

  const handleDuplicateInvoice = async (invoiceId: string) => {
    const newInvoiceId = await duplicateInvoice(invoiceId);
    if (newInvoiceId) {
      navigate(`${basePath}/${newInvoiceId}`);
    }
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    await deleteInvoice(invoiceId);
  };

  const getActionItems = (invoice: any): MenuProps["items"] => [
    {
      key: "edit",
      label: <Trans>Edit</Trans>,
      icon: <EditOutlined />,
      onClick: () => navigate(`${basePath}/${invoice.id}`),
    },
    {
      key: "duplicate",
      label: <Trans>Duplicate</Trans>,
      icon: <CopyOutlined />,
      onClick: () => handleDuplicateInvoice(invoice.id),
    },
    {
      type: "divider",
    },
    {
      key: "delete",
      label: (
        <Popconfirm
          title={t`Delete the invoice?`}
          description={t`Are you sure to delete this invoice?`}
          onConfirm={(e?: React.MouseEvent<HTMLElement>) => {
            e?.stopPropagation();
            handleDeleteInvoice(invoice.id);
          }}
          okText={t`Yes`}
          cancelText={t`No`}
        >
          <span>
            <DeleteOutlined /> <Trans>Delete</Trans>
          </span>
        </Popconfirm>
      ),
      onClick: (e) => e.domEvent.stopPropagation(),
    },
  ];

  return (
    <>
      <Row>
        <Col span={12}>
          <Title level={3} style={{ margin: 0 }}>
            {isQuote ? (
              <>
                <FileProtectOutlined style={{ marginRight: 8 }} />
                Devis
              </>
            ) : (
              <>
                <FileTextOutlined style={{ marginRight: 8 }} />
                <Trans>Invoices</Trans>
              </>
            )}
          </Title>
        </Col>
        <Col span={12} style={{ display: "flex", justifyContent: "flex-end" }}>
          <Space style={{ alignItems: "start" }}>
            <Input.Search
              placeholder={t`Search text`}
              value={search}
              allowClear
              onChange={(e) => setSearch(e.target.value)}
            />
            {!isQuote && (
              <Button
                icon={<ImportOutlined />}
                style={{ marginBottom: 10, marginRight: 8 }}
                onClick={() => {
                  setCloudMonth(null);
                  setImportOpen(true);
                }}
              >
                Importer un fichier
              </Button>
            )}
            <Link to={`${basePath}/new`}>
              <Button type="primary" style={{ marginBottom: 10 }}>
                {isQuote ? "Nouveau devis" : <Trans>New invoice</Trans>}
              </Button>
            </Link>
          </Space>
        </Col>
      </Row>

      {!isQuote && (
        <TourneeLive
          onPrepare={(month) => {
            setCloudMonth(month);
            setImportOpen(true);
          }}
        />
      )}

      <Table dataSource={search ? searchInvoices() : invoices} pagination={false} rowKey="id">
        <Table.Column
          title="#"
          dataIndex="number"
          sorter={(a: any, b: any) => (a.number < b.nuber ? -1 : a.number === b.number ? 0 : 1)}
          render={(number, invoice: any) => <Link to={`${basePath}/${invoice.id}`}>{number}</Link>}
        />
        <Table.Column
          title={<Trans>Client</Trans>}
          dataIndex="clientName"
          sorter={(a: any, b: any) =>
            a.clientName < b.clientName ? -1 : a.clientName === b.clientName ? 0 : 1
          }
          render={(clientName) => (clientName ? clientName : "-")}
        />
        <Table.Column
          title={<Trans>Date</Trans>}
          dataIndex="date"
          key="date"
          sorter={(a: any, b: any) => dayjs(a.date).valueOf() - dayjs(b.date).valueOf()}
          render={(date) => (date ? formatDate(date) : "-")}
        />
        <Table.Column
          title={isQuote ? "Valable jusqu'au" : <Trans>Due date</Trans>}
          dataIndex="dueDate"
          key="dueDate"
          sorter={(a: any, b: any) => dayjs(a.dueDate).valueOf() - dayjs(b.dueDate).valueOf()}
          render={(date) => (date ? formatDate(date) : "-")}
        />
        <Table.Column
          title={isQuote ? "Prix" : <Trans>Total</Trans>}
          dataIndex="total"
          key="total"
          align="right"
          sorter={(a: any, b: any) => a.total - b.total}
          render={(total, invoice: any) =>
            `${getFormattedNumber(total, invoice.currency, i18n.locale, organization)}${
              isQuote && invoice.quoteDetails ? " / passage" : ""
            }`
          }
        />
        <Table.Column
          title={<Trans>State</Trans>}
          key="state"
          align="right"
          filters={isQuote ? quoteStateFilter : stateFilter}
          onFilter={(value, record: any) => record.state.indexOf(value) === 0}
          render={(invoice) => <InvoiceStateSelect invoice={invoice} kind={kind} />}
        />
        <Table.Column
          key="actions"
          align="right"
          width={60}
          render={(invoice) => (
            <Dropdown menu={{ items: getActionItems(invoice) }} trigger={["click"]}>
              <Button type="text" icon={<MoreOutlined />} />
            </Dropdown>
          )}
        />
      </Table>
      {!isQuote && (
        <TourneeImport open={importOpen} cloudMonth={cloudMonth} onClose={() => setImportOpen(false)} />
      )}
    </>
  );
};

export default Invoices;
