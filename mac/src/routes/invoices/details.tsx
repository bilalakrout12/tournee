import { useEffect, useState, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  Button,
  DatePicker,
  Divider,
  Form,
  Input,
  InputNumber,
  Table,
  Row,
  Col,
  Select,
  Space,
  Descriptions,
  Layout,
  Popconfirm,
  theme,
  Spin,
  Typography,
  Tag,
  Segmented,
} from "antd";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import {
  CalendarOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileDoneOutlined,
  FilePdfOutlined,
  MoreOutlined,
  PlusOutlined,
  SaveOutlined,
  SendOutlined,
  UserAddOutlined,
} from "@ant-design/icons";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { pdf } from "@react-pdf/renderer";
import { Document, Page } from "react-pdf";
import dayjs from "dayjs";

// Import CSS for react-pdf
import "react-pdf/dist/esm/Page/AnnotationLayer.css";
import "react-pdf/dist/esm/Page/TextLayer.css";

// Configure PDF.js worker
import "src/utils/pdf-worker";

import get from "lodash/get";
import includes from "lodash/includes";
import isString from "lodash/isString";
import lowerCase from "lodash/lowerCase";
import find from "lodash/find";
import filter from "lodash/filter";
import map from "lodash/map";
import sum from "lodash/sum";
import isNumber from "lodash/isNumber";
import toNumber from "lodash/toNumber";

import { clientsAtom, setClientsAtom } from "src/atoms/client";
import { useDatePickerFormat } from "src/utils/date";
import {
  invoiceIdAtom,
  invoiceAtom,
  deleteInvoiceAtom,
  duplicateInvoiceAtom,
  updateInvoiceStateAtom,
  convertQuoteToInvoiceAtom,
  type DocumentKind,
} from "src/atoms/invoice";
import {
  organizationAtom,
  nextInvoiceNumberAtom,
  nextQuoteNumberAtom,
} from "src/atoms/organization";
import {
  servicesAtom,
  setServicesAtom,
  clientServicePricesAtom,
  setClientServicePricesAtom,
  priceForClient,
} from "src/atoms/service";
import PassagesModal from "src/components/invoices/passages-modal";
import SendModal from "src/components/invoices/send-modal";
import QuoteEditor from "src/components/invoices/quote-editor";
import { cleanQuoteDetails, emptyQuoteDetails, newQuoteDetails, parseQuoteDetails, quoteModeOf } from "src/utils/quote";
import { describePassages, parseServiceDates } from "src/utils/passages";
import { taxRatesAtom, setTaxRatesAtom } from "src/atoms/tax-rate";
import { siderAtom } from "src/atoms/generic";
import ClientForm from "src/components/clients/form.tsx";
import InvoicePDF from "src/components/invoices/pdf";
import { currencies } from "src/utils/currencies";
import { generateInvoiceNumber } from "src/utils/invoice";
import { multiplyDecimal, divideDecimal, calculateTax, addDecimal } from "src/utils/currency";

const { TextArea } = Input;
const { Option } = Select;
const { Footer } = Layout;

// Drag handle component that works with the table cell
const DragHandleCell: React.FC<{
  children: React.ReactNode;
  rowKey: string;
}> = ({ children, rowKey }) => {
  const { attributes, listeners } = useSortable({
    id: rowKey,
  });

  return (
    <>
      <MoreOutlined
        {...attributes}
        {...listeners}
        style={{ position: "absolute", top: 20, left: -20, cursor: "move", color: "#999" }}
      />
      {children}
    </>
  );
};

// Sortable row component for Ant Design Table
const SortableRow: React.FC<{
  children: React.ReactNode;
  "data-row-key": string;
  [key: string]: any;
}> = ({ children, ...props }) => {
  const { setNodeRef, transform, transition, isDragging } = useSortable({
    id: props["data-row-key"],
  });

  const style: React.CSSProperties = {
    ...props.style,
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <tr {...props} ref={setNodeRef} style={style}>
      {children}
    </tr>
  );
};

// PDF Preview component that generates blob manually (like PDF download)
const PDFPreview: React.FC<{ createPDFDocument: () => React.ReactElement | null }> = ({
  createPDFDocument,
}) => {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const siderCollapsed = useAtomValue(siderAtom);

  // Callback ref that measures width when div is actually rendered
  const containerRef = useCallback((node: HTMLDivElement | null) => {
    if (node) {
      const measureWidth = () => {
        const width = node.offsetWidth;
        setContainerWidth(width - 40); // subtract some padding
      };

      // Initial measurement
      measureWidth();

      // Re-measure on resize
      const handleResize = () => measureWidth();
      window.addEventListener("resize", handleResize);

      // Store cleanup function for later use instead of returning it
      const cleanup = () => {
        window.removeEventListener("resize", handleResize);
      };

      // Store cleanup function on the node for later access
      (node as any)._cleanup = cleanup;
    } else {
      // Node is being unmounted, run cleanup if it exists
      const prevNode = containerRef as any;
      if (prevNode._cleanup) {
        prevNode._cleanup();
      }
    }
    // Don't return anything to avoid the warning
  }, []);

  // Effect to re-measure when sidebar changes
  useEffect(() => {
    // Trigger re-measurement when sidebar state changes
    console.log("Sidebar state changed:", siderCollapsed);
    const timer = setTimeout(() => {
      // Force a complete layout recalculation by triggering resize event
      window.dispatchEvent(new Event("resize"));

      // Wait a bit more for the resize event to be processed
      setTimeout(() => {
        const container = document.querySelector("[data-pdf-container]") as HTMLDivElement;
        if (container && container.parentElement) {
          // Use the parent element's width instead of the container's width
          const parentWidth = container.parentElement.offsetWidth;
          const containerWidth = container.offsetWidth;
          const windowWidth = window.innerWidth;

          console.log("Sidebar change measurements:", {
            containerWidth,
            parentWidth,
            windowWidth,
            siderCollapsed,
            usingParentWidth: true,
            finalWidth: parentWidth - 40,
          });

          // Use parent width instead of container width
          setContainerWidth(parentWidth - 40);
        }
      }, 100);
    }, 500);

    return () => clearTimeout(timer);
  }, [siderCollapsed]);

  useEffect(() => {
    const generatePDF = async () => {
      setLoading(true);
      setError(null);

      try {
        const document = createPDFDocument();
        if (!document) {
          setError("Please select a client to view PDF preview.");
          setLoading(false);
          return;
        }

        const blob = await pdf(document!).toBlob();
        const url = URL.createObjectURL(blob);
        setPdfUrl(url);
      } catch (err) {
        console.error("PDF generation error:", err);
        setError("Error generating PDF preview. Please try again.");
      } finally {
        setLoading(false);
      }
    };

    generatePDF();

    // Cleanup URL when component unmounts
    return () => {
      if (pdfUrl) {
        URL.revokeObjectURL(pdfUrl);
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- Intentionally omitting createPDFDocument to prevent re-generation on width changes

  if (loading) {
    return (
      <div style={{ textAlign: "center", padding: "50px" }}>
        <Spin size="large" />
      </div>
    );
  }

  if (error) {
    return <div style={{ textAlign: "center", padding: "50px", color: "red" }}>{error}</div>;
  }

  return (
    <div ref={containerRef} data-pdf-container style={{ width: "100%" }}>
      <Document file={pdfUrl}>
        <Page
          pageNumber={1}
          renderTextLayer={false}
          renderAnnotationLayer={false}
          width={containerWidth > 0 ? containerWidth : undefined}
        />
      </Document>
    </div>
  );
};

const InvoiceDetails: React.FC<{ kind?: DocumentKind }> = ({ kind = "invoice" }) => {
  const isQuote = kind === "quote";
  // Deux sortes de devis : entretien (prestation + planning) ou travaux (lignes détaillées, comme une facture)
  const [quoteMode, setQuoteMode] = useState<"maintenance" | "works">(() =>
    (window.history.state?.usr as any)?.quoteMode === "works" ? "works" : "maintenance",
  );
  const isWorks = isQuote && quoteMode === "works";
  const isMaint = isQuote && !isWorks;
  const basePath = isQuote ? "/quotes" : "/invoices";
  const location = useLocation();
  const navigate = useNavigate();
  const { id } = useParams<string>();
  const { i18n } = useLingui();
  const {
    token: { colorBgContainer },
  } = theme.useToken();
  const organization = useAtomValue(organizationAtom);
  const [invoiceId, setInvoiceId] = useAtom(invoiceIdAtom);
  const [invoice, setInvoice] = useAtom(invoiceAtom);
  const clients = useAtomValue(clientsAtom);
  const setClients = useSetAtom(setClientsAtom);
  const taxRates = useAtomValue(taxRatesAtom);
  const setTaxRates = useSetAtom(setTaxRatesAtom);
  const deleteInvoice = useSetAtom(deleteInvoiceAtom);
  const duplicateInvoice = useSetAtom(duplicateInvoiceAtom);
  const nextInvoiceNumber = useAtomValue(isQuote ? nextQuoteNumberAtom : nextInvoiceNumberAtom);
  const updateInvoiceState = useSetAtom(updateInvoiceStateAtom);
  const convertQuoteToInvoice = useSetAtom(convertQuoteToInvoiceAtom);
  const services = useAtomValue(servicesAtom);
  const setServices = useSetAtom(setServicesAtom);
  const clientPrices = useAtomValue(clientServicePricesAtom);
  const setClientPrices = useSetAtom(setClientServicePricesAtom);
  const [, setSubmitting] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [passagesLine, setPassagesLine] = useState<number | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendData, setSendData] = useState<any>(null);
  const dateFormat = useDatePickerFormat();

  // Drag and drop sensors
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const isNew = id === "new";

  useEffect(() => {
    setClients();
    setTaxRates();
    setServices();
    setClientPrices();
    if (!isNew) {
      setInvoiceId(id || null);
    }

    // Clean up
    return () => {
      setInvoiceId(null);
    };
  }, [id, isNew, setClients, setInvoiceId, setTaxRates, setServices, setClientPrices]);

  // Navigate to the new invoice after successful creation
  useEffect(() => {
    if (isNew && invoiceId) {
      navigate(`${basePath}/${invoiceId}`);
    }
  }, [isNew, invoiceId, navigate, basePath]);

  const getInitialValues = () => {
    let values = {
      kind,
      currency: organization.currency,
      date: dayjs(),
      dueDate: isQuote
        ? dayjs().add(30, "day") // durée de validité par défaut d'un devis
        : organization.due_days
          ? dayjs().add(organization.due_days, "day")
          : null,
      lineItems: isMaint
        ? []
        : [{ quantity: 1, taxRate: get(find(taxRates, { isDefault: 1 }), "id") }],
      quoteDetails: isMaint ? newQuoteDetails() : undefined,
      customerNotes: organization.customerNotes,
      overdueCharge: organization.overdueCharge || 0,
      number: isNew ? nextInvoiceNumber || "" : undefined,
    };

    if (!isNew && invoice) {
      values = {
        ...invoice,
        lineItems: map(invoice.lineItems, (item) => ({
          ...item,
          total: multiplyDecimal(item.quantity, item.unitPrice),
        })),
        quoteDetails: isQuote && quoteModeOf(invoice.quoteDetails) === "maintenance"
          ? parseQuoteDetails(invoice.quoteDetails) || emptyQuoteDetails()
          : undefined,
      };
    }
    return values;
  };

  const initialValues = getInitialValues();
  const [form] = Form.useForm();

  // Reset form when invoice data changes (e.g., after duplication)
  useEffect(() => {
    if (!isNew && invoice) {
      const newValues = {
        ...invoice,
        lineItems: map(invoice.lineItems, (item) => ({
          ...item,
          total: multiplyDecimal(item.quantity, item.unitPrice),
        })),
        quoteDetails: isQuote && quoteModeOf(invoice.quoteDetails) === "maintenance"
          ? parseQuoteDetails(invoice.quoteDetails) || emptyQuoteDetails()
          : undefined,
      };
      if (isQuote) setQuoteMode(quoteModeOf(invoice.quoteDetails));
      form.resetFields();
      form.setFieldsValue(newValues);
    }
  }, [invoice, isNew, form, isQuote]);

  const handleSubmit = async (values: any) => {
    setSubmitting(true);
    // getFieldsValue(true) garde aussi les champs non affichés des lignes
    // (prestation, jours de passage, unité)
    const allValues = form.getFieldsValue(true);
    if (isMaint) {
      // Devis d'entretien : pas de lignes, le montant affiché est le prix par passage
      const details = cleanQuoteDetails(allValues.quoteDetails);
      await setInvoice({
        ...values,
        kind,
        lineItems: [],
        quoteDetails: JSON.stringify(details),
        subTotal: details.pricePerPassage,
        taxTotal: 0,
        total: details.pricePerPassage,
        overdueCharge: 0,
      });
      setSubmitting(false);
      return;
    }
    await setInvoice({
      ...values,
      lineItems: allValues.lineItems || values.lineItems,
      kind,
      ...(isWorks ? { quoteDetails: JSON.stringify({ mode: "works" }) } : {}),
      subTotal,
      taxTotal,
      total,
      overdueCharge: isWorks ? 0 : values.overdueCharge,
    });
    setSubmitting(false);
  };

  const handleDelete = (id: string) => async () => {
    await deleteInvoice(id);
    navigate(basePath);
  };

  const handleDuplicate = (id: string) => async () => {
    const newInvoiceId = await duplicateInvoice(id);
    if (newInvoiceId) {
      navigate(`${basePath}/${newInvoiceId}`);
    }
  };

  // Handle drag end event
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (active.id !== over?.id) {
      const lineItems = form.getFieldValue("lineItems") || [];
      const oldIndex = parseInt(active.id as string);
      const newIndex = parseInt(over?.id as string);

      if (oldIndex !== newIndex && !isNaN(oldIndex) && !isNaN(newIndex)) {
        const newLineItems = arrayMove(lineItems, oldIndex, newIndex);
        form.setFieldValue("lineItems", newLineItems);
      }
    }
  };
  // preserve: true pour voir aussi les champs non affichés (prestation, jours de passage)
  const lineItems = Form.useWatch("lineItems", { form, preserve: true });

  const subTotal = sum(
    map(
      filter(lineItems, (item) => isNumber(get(item, "total"))),
      "total",
    ),
  );
  // Group line items by tax rate and calculate tax for each group
  const taxGroups = useMemo(() => {
    const groups: { [key: string]: { taxRate: any; items: any[]; subtotal: number; tax: number } } =
      {};

    if (lineItems && Array.isArray(lineItems)) {
      lineItems.forEach((item: any) => {
        if (isNumber(get(item, "total")) && get(item, "taxRate")) {
          const taxRateId = get(item, "taxRate");
          const taxRate = find(taxRates, { id: taxRateId });

          if (!groups[taxRateId]) {
            groups[taxRateId] = {
              taxRate,
              items: [],
              subtotal: 0,
              tax: 0,
            };
          }

          groups[taxRateId].items.push(item);
          groups[taxRateId].subtotal = addDecimal(groups[taxRateId].subtotal, item.total);
          groups[taxRateId].tax = taxRate?.percentage
            ? calculateTax(groups[taxRateId].subtotal, taxRate.percentage)
            : 0;
        }
      });
    }

    return Object.values(groups);
  }, [lineItems, taxRates]);

  const taxTotal = sum(map(taxGroups, "tax"));
  const total = addDecimal(subTotal, taxTotal);

  // Helper function to create PDF document with current form data
  const createPDFDocument = () => {
    // Get current form values to include unsaved changes
    const formValues = form.getFieldsValue(true);
    const clientId = formValues.clientId;
    const clientData = find(clients, { id: clientId });

    // Return null if no client data found
    if (!clientData) {
      return null;
    }

    // Create merged invoice data with form values and computed totals
    const quoteDetails = isMaint ? cleanQuoteDetails(formValues.quoteDetails) : isWorks ? ({ mode: "works" } as any) : undefined;
    const invoiceForPDF = {
      ...invoice, // Start with database data
      ...formValues, // Override with current form values
      kind,
      quoteDetails,
      // Use computed totals from the current component state
      subTotal: isMaint ? quoteDetails?.pricePerPassage : subTotal,
      taxTotal: isMaint ? 0 : taxTotal,
      total: isMaint ? quoteDetails?.pricePerPassage : total,
      // Ensure line items have the correct totals
      lineItems: isMaint ? [] : formValues.lineItems || [],
    };

    return (
      <InvoicePDF
        invoice={invoiceForPDF}
        client={clientData}
        organization={organization}
        taxRates={taxRates}
        i18n={i18n}
      />
    );
  };

  const formatAmount = (amount: number) =>
    Intl.NumberFormat(i18n.locale, {
      style: "currency",
      currency: form.getFieldValue("currency") || organization?.currency || "EUR",
      minimumFractionDigits: organization?.minimum_fraction_digits,
    }).format(amount);

  // Choix d'une prestation dans le menu déroulant d'une ligne
  const applyService = (index: number, serviceId: string | undefined) => {
    const item = form.getFieldValue(["lineItems", index]) || {};
    const service = find(services, { id: serviceId });
    if (!service) {
      form.setFieldValue(["lineItems", index], {
        ...item,
        serviceId: null,
        serviceDates: [],
        unit: null,
      });
      return;
    }
    const unitPrice =
      priceForClient(service, form.getFieldValue("clientId"), clientPrices) ?? item.unitPrice ?? 0;
    const quantity = service.usesCalendar ? 0 : toNumber(item.quantity) || 1;
    form.setFieldValue(["lineItems", index], {
      ...item,
      serviceId: service.id,
      unit: service.unit || null,
      description: service.description || service.name,
      unitPrice,
      quantity,
      total: multiplyDecimal(quantity, unitPrice),
      taxRate: service.taxRate || item.taxRate,
      serviceDates: [],
    });
    if (service.usesCalendar) setPassagesLine(index);
  };

  // Validation du calendrier : quantité, total et texte des jours de passage
  const confirmPassages = (dates: string[]) => {
    if (passagesLine === null) return;
    const item = form.getFieldValue(["lineItems", passagesLine]) || {};
    const service = find(services, { id: item.serviceId });
    const unitPrice = toNumber(item.unitPrice) || 0;
    const unit = item.unit || service?.unit || "passage";
    form.setFieldValue(["lineItems", passagesLine], {
      ...item,
      serviceDates: dates,
      quantity: dates.length,
      total: multiplyDecimal(dates.length, unitPrice),
      unit,
      description: describePassages(
        item.description || service?.description || service?.name,
        dates,
        unit,
      ),
    });
    setPassagesLine(null);
  };

  // Changement de client : on applique ses tarifs aux lignes liées à une prestation
  const repriceForClient = (clientId: string) => {
    if (isMaint) {
      const details = form.getFieldValue("quoteDetails") || {};
      const service = details.serviceId ? find(services, { id: details.serviceId }) : undefined;
      const price = priceForClient(service, clientId, clientPrices);
      if (service && price !== undefined) {
        form.setFieldValue(["quoteDetails", "pricePerPassage"], price);
      }
      return;
    }
    const items = form.getFieldValue("lineItems") || [];
    let changed = false;
    const updated = items.map((item: any) => {
      const service = item?.serviceId ? find(services, { id: item.serviceId }) : undefined;
      if (!service) return item;
      const unitPrice = priceForClient(service, clientId, clientPrices);
      if (unitPrice === undefined || unitPrice === item.unitPrice) return item;
      changed = true;
      return { ...item, unitPrice, total: multiplyDecimal(toNumber(item.quantity) || 0, unitPrice) };
    });
    if (changed) form.setFieldValue("lineItems", updated);
  };

  // Enregistre d'abord, pour que le PDF envoyé corresponde à ce qui est en base
  const saveCurrent = async () => {
    try {
      const values = await form.validateFields();
      await handleSubmit(values);
      return true;
    } catch {
      return false;
    }
  };

  const openSendModal = async () => {
    if (!(await saveCurrent())) return;
    const formValues = form.getFieldsValue(true);
    const quoteDetails = isMaint ? cleanQuoteDetails(formValues.quoteDetails) : isWorks ? ({ mode: "works" } as any) : undefined;
    setSendData({
      ...invoice,
      ...formValues,
      kind,
      quoteDetails,
      subTotal: isMaint ? quoteDetails?.pricePerPassage : subTotal,
      taxTotal: isMaint ? 0 : taxTotal,
      total: isMaint ? quoteDetails?.pricePerPassage : total,
    });
    setSendOpen(true);
  };

  const handleConvert = async () => {
    if (!id || !(await saveCurrent())) return;
    const newInvoiceId = await convertQuoteToInvoice(id);
    if (newInvoiceId) navigate(`/invoices/${newInvoiceId}`);
  };

  const pdfFileName = () => {
    const number = form.getFieldValue("number") || id;
    return `${isQuote ? "Devis" : "Facture"} ${number}.pdf`.replace(/[/\\:]/g, "-");
  };

  const passagesItem =
    passagesLine !== null ? form.getFieldValue(["lineItems", passagesLine]) : null;

  if (!organization) return null;
  if (!isNew && !invoice) return null;

  return (
    <>
      {!previewMode && (
        <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 16 }}>
          {isNew
            ? isQuote
              ? "Nouveau devis"
              : "Nouvelle facture"
            : `${isQuote ? "Devis" : "Facture"} ${invoice?.number || ""}`}
          {isQuote && invoice?.state === "accepted" && (
            <Tag color="green" style={{ marginLeft: 12, verticalAlign: "middle" }}>
              Accepté
            </Tag>
          )}
        </Typography.Title>
      )}
      <Row>
        <Col span={24}>
          <Form
            form={form}
            onFinish={handleSubmit}
            layout="vertical"
            initialValues={initialValues}
            style={{ display: previewMode ? "none" : "block" }}
          >
            <Row gutter={24}>
              <Col span={12}>
                <Form.Item
                  label={t`Select or create a client`}
                  name="clientId"
                  rules={[{ required: true, message: t`This field is required!` }]}
                >
                  <Select
                    showSearch
                    optionFilterProp="children"
                    filterOption={(input, option) => {
                      const clientName = get(option, ["props", "children"]);
                      if (isString(clientName)) {
                        return includes(lowerCase(clientName), lowerCase(input));
                      }
                      return true;
                    }}
                    onChange={(clientId) => {
                      repriceForClient(clientId);
                      const numberFormat = isQuote
                        ? organization?.quoteNumberFormat
                        : organization?.invoiceNumberFormat;
                      const numberCounter = isQuote
                        ? organization?.quoteNumberCounter
                        : organization?.invoiceNumberCounter;
                      if (isNew && numberFormat?.includes("{clientCode}")) {
                        // Find the selected client
                        const selectedClient = clients.find((c: any) => c.id === clientId);
                        const clientCode = selectedClient?.code || "";

                        // Regenerate invoice number with client code
                        const counter = addDecimal(numberCounter || 0, 1);
                        const newNumber = generateInvoiceNumber(
                          numberFormat,
                          counter,
                          new Date(),
                          clientCode,
                        );
                        form.setFieldsValue({ number: newNumber });
                      }
                    }}
                    popupRender={(menu) => (
                      <>
                        {menu}
                        <Divider style={{ margin: "8px 0" }} />
                        <Button
                          type="text"
                          block
                          icon={<UserAddOutlined />}
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(location.pathname, { state: { clientModal: true } });
                          }}
                          style={{ textAlign: "left", paddingLeft: 11, paddingRight: 11 }}
                        >
                          <Trans>New client</Trans>
                        </Button>
                      </>
                    )}
                  >
                    {map(clients, (client: any) => (
                      <Select.Option value={client.id} key={client.id}>
                        {get(client, "name", "-")}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item
                  label={isQuote ? "Numéro du devis" : t`Invoice number`}
                  name="number"
                  rules={[{ required: true, message: t`This field is required!` }]}
                >
                  <Input />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item
                  label={t`Currency`}
                  name="currency"
                  rules={[{ required: true, message: t`This field is required!` }]}
                >
                  <Select>
                    {map(currencies, (currency) => {
                      return (
                        <Option value={currency} key={currency}>
                          {currency}
                        </Option>
                      );
                    })}
                  </Select>
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={24}>
              <Col span={12}>
                <Form.Item label={isWorks ? "Nom de la prestation" : "Intitulé"} name="subject">
                  <Input
                    placeholder={isWorks ? "ex. Remplacement de la pompe de filtration" : "ex. Maintenance de piscine – saison 2027"}
                  />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item
                  label="Date"
                  name="date"
                  rules={[{ required: true, message: t`This field is required!` }]}
                >
                  <DatePicker style={{ width: "100%" }} format={dateFormat} />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item
                  label={isQuote ? "Valable jusqu'au" : t`Due date`}
                  name="dueDate"
                  rules={[{ required: true, message: t`This field is required!` }]}
                >
                  <DatePicker style={{ width: "100%" }} format={dateFormat} />
                </Form.Item>
              </Col>
              <Col span={4} style={{ display: isQuote ? "none" : undefined }}>
                <Form.Item
                  label={t`Overdue charge`}
                  name="overdueCharge"
                  help={
                    <span
                      style={{ fontSize: "12px", display: "block", textAlign: "right" }}
                    >{t`Daily %`}</span>
                  }
                >
                  <InputNumber
                    style={{ width: "100%" }}
                    min={0}
                    max={100}
                    step={0.01}
                    formatter={(value) => `${value} %`}
                    parser={(value) => value?.replace("%", "") as any}
                    placeholder="0%"
                  />
                </Form.Item>
              </Col>
            </Row>

            {isQuote && (isNew || quoteMode === "works") && (
              <div style={{ marginTop: 16 }}>
                <Segmented
                  value={quoteMode}
                  disabled={!isNew}
                  onChange={(v) => {
                    const mode = v as "maintenance" | "works";
                    setQuoteMode(mode);
                    if (mode === "works" && !(form.getFieldValue("lineItems") || []).length) {
                      form.setFieldValue("lineItems", [{ quantity: 1, taxRate: get(find(taxRates, { isDefault: 1 }), "id") }]);
                    }
                    if (mode === "maintenance" && !form.getFieldValue("quoteDetails")) form.setFieldValue("quoteDetails", newQuoteDetails());
                  }}
                  options={[
                    { label: "Devis d'entretien", value: "maintenance" },
                    { label: "Devis de travaux", value: "works" },
                  ]}
                />
              </div>
            )}
            {isMaint ? (
              <div style={{ marginTop: 20 }}>
                <QuoteEditor form={form} services={services} clientPrices={clientPrices} />
              </div>
            ) : (
            <Row gutter={16} style={{ marginTop: "20px" }}>
              <Col span={24}>
                <Form.List name="lineItems">
                  {(fields, { add, remove }) => (
                    <>
                      <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        onDragEnd={handleDragEnd}
                      >
                        <SortableContext
                          items={fields.map((_, index) => index.toString())}
                          strategy={verticalListSortingStrategy}
                        >
                          <Table
                            dataSource={fields.map((field, index) => ({ ...field, index }))}
                            pagination={false}
                            size="middle"
                            locale={{ emptyText: t`No line items` }}
                            rowKey={(record) => record.index.toString()}
                            components={{
                              body: {
                                row: SortableRow,
                              },
                            }}
                          >
                            <Table.Column
                              title={t`Description`}
                              key="description"
                              onCell={() => {
                                return {
                                  style: {
                                    paddingLeft: 0,
                                  },
                                };
                              }}
                              render={(field, record) => {
                                const line = get(lineItems, field.name) || {};
                                const lineService = find(services, { id: line.serviceId });
                                const lineDates = parseServiceDates(line.serviceDates);
                                const showCalendar =
                                  Boolean(lineService?.usesCalendar) || lineDates.length > 0;
                                return (
                                  <DragHandleCell rowKey={record.index.toString()}>
                                    {services.length > 0 && !isWorks && (
                                      <Space.Compact style={{ width: "100%", marginBottom: 6 }}>
                                        <Form.Item name={[field.name, "serviceId"]} noStyle>
                                          <Select
                                            allowClear
                                            size="small"
                                            placeholder="Choisir une prestation…"
                                            style={{ width: "100%" }}
                                            options={map(services, (service) => ({
                                              value: service.id,
                                              label: service.name,
                                            }))}
                                            onChange={(value) => applyService(field.name, value)}
                                          />
                                        </Form.Item>
                                        {showCalendar && (
                                          <Button
                                            size="small"
                                            icon={<CalendarOutlined />}
                                            onClick={() => setPassagesLine(field.name)}
                                          >
                                            {lineDates.length > 0
                                              ? `${lineDates.length} jour${lineDates.length > 1 ? "s" : ""}`
                                              : "Jours"}
                                          </Button>
                                        )}
                                      </Space.Compact>
                                    )}
                                    <Form.Item
                                      name={[field.name, "description"]}
                                      rules={[
                                        { required: true, message: t`This field is required!` },
                                      ]}
                                      noStyle
                                    >
                                      <TextArea
                                        rows={4}
                                        autoSize
                                        placeholder={isWorks ? "Nom de la prestation (détails à la ligne en dessous)" : undefined}
                                      />
                                    </Form.Item>
                                  </DragHandleCell>
                                );
                              }}
                            />
                            <Table.Column
                              title={t`Qty.`}
                              key="quantity"
                              width={80}
                              render={(field) => (
                                <Form.Item
                                  name={[field.name, "quantity"]}
                                  rules={[{ required: true, message: t`This field is required!` }]}
                                  noStyle
                                >
                                  <InputNumber
                                    style={{ width: "100%" }}
                                    onChange={(value) => {
                                      const total = form.getFieldValue([
                                        "lineItems",
                                        field.key,
                                        "total",
                                      ]);
                                      const unitPrice = form.getFieldValue([
                                        "lineItems",
                                        field.key,
                                        "unitPrice",
                                      ]);

                                      value = toNumber(value);
                                      if (value) {
                                        if (!unitPrice && total) {
                                          form.setFieldValue(
                                            ["lineItems", field.key, "unitPrice"],
                                            divideDecimal(total, value),
                                          );
                                        } else if (unitPrice) {
                                          form.setFieldValue(
                                            ["lineItems", field.key, "total"],
                                            multiplyDecimal(value, unitPrice),
                                          );
                                        }
                                      }
                                    }}
                                  />
                                </Form.Item>
                              )}
                            />
                            <Table.Column
                              title={t`Price`}
                              key="unitPrice"
                              width={120}
                              render={(field) => (
                                <Form.Item
                                  name={[field.name, "unitPrice"]}
                                  rules={[{ required: true, message: t`This field is required!` }]}
                                  noStyle
                                >
                                  <InputNumber
                                    style={{ width: "100%" }}
                                    onChange={(value) => {
                                      const total = form.getFieldValue([
                                        "lineItems",
                                        field.key,
                                        "total",
                                      ]);
                                      const quantity = form.getFieldValue([
                                        "lineItems",
                                        field.key,
                                        "quantity",
                                      ]);

                                      value = toNumber(value);
                                      if (value) {
                                        if (!quantity && total) {
                                          form.setFieldValue(
                                            ["lineItems", field.key, "quantity"],
                                            divideDecimal(total, value),
                                          );
                                        } else if (quantity) {
                                          form.setFieldValue(
                                            ["lineItems", field.key, "total"],
                                            multiplyDecimal(quantity, value),
                                          );
                                        }
                                      }
                                    }}
                                  />
                                </Form.Item>
                              )}
                            />
                            <Table.Column
                              title={t`Tax %`}
                              key="taxRate"
                              width={120}
                              render={(field) => (
                                <Form.Item name={[field.name, "taxRate"]} noStyle>
                                  <Select
                                    style={{ width: "100%" }}
                                    allowClear
                                    placeholder="Select tax"
                                  >
                                    {map(taxRates, (rate: any) => {
                                      return (
                                        <Option value={rate.id} key={rate.id}>
                                          {rate.name} {rate.percentage}%
                                        </Option>
                                      );
                                    })}
                                  </Select>
                                </Form.Item>
                              )}
                            />
                            <Table.Column
                              title={t`Total`}
                              key="total"
                              width={120}
                              onCell={() => {
                                return {
                                  style: {
                                    position: "relative",
                                    paddingRight: 0,
                                  },
                                };
                              }}
                              render={(field) => (
                                <>
                                  <DeleteOutlined
                                    onClick={() => remove(field.name)}
                                    style={{ position: "absolute", top: 20, right: -20 }}
                                  />
                                  <Form.Item
                                    name={[field.name, "total"]}
                                    rules={[
                                      { required: true, message: t`This field is required!` },
                                    ]}
                                    noStyle
                                  >
                                    <InputNumber
                                      style={{ width: "100%" }}
                                      onChange={(value) => {
                                        const unitPrice = form.getFieldValue([
                                          "lineItems",
                                          field.key,
                                          "unitPrice",
                                        ]);
                                        const quantity = form.getFieldValue([
                                          "lineItems",
                                          field.key,
                                          "quantity",
                                        ]);

                                        value = toNumber(value);
                                        if (value) {
                                          if (!quantity && unitPrice) {
                                            form.setFieldValue(
                                              ["lineItems", field.key, "quantity"],
                                              divideDecimal(value, unitPrice),
                                            );
                                          } else if (quantity) {
                                            form.setFieldValue(
                                              ["lineItems", field.key, "unitPrice"],
                                              divideDecimal(value, quantity),
                                            );
                                          }
                                        }
                                      }}
                                    />
                                  </Form.Item>
                                </>
                              )}
                            />
                          </Table>
                        </SortableContext>
                      </DndContext>
                      <Form.Item style={{ marginTop: 16 }}>
                        <Button
                          type="default"
                          size="small"
                          onClick={() =>
                            add({
                              quantity: 1,
                              taxRate: get(find(taxRates, { isDefault: 1 }), "id"),
                            })
                          }
                          icon={<PlusOutlined />}
                        >
                          <Trans>Add line item</Trans>
                        </Button>
                      </Form.Item>
                    </>
                  )}
                </Form.List>
              </Col>
            </Row>
            )}

            <Row gutter={16}>
              <Col span={isMaint ? 16 : 8}>
                <Form.Item
                  label={isMaint ? "Notes (imprimées sous le planning)" : isWorks ? "Conditions et remarques (imprimées sous le tableau)" : t`Customer note`}
                  name="customerNotes"
                >
                  <TextArea rows={4} />
                </Form.Item>
              </Col>

              {/* Totals */}
              <Col span={12} offset={4} style={{ display: isMaint ? "none" : undefined }}>
                <Descriptions
                  column={1}
                  styles={{
                    content: {
                      textAlign: "right",
                      display: "inline-block",
                      minWidth: 120,
                      color: "rgba(0, 0, 0, 0.88)",
                      fontSize: 15,
                      lineHeight: 1.4,
                    },
                    label: {
                      textAlign: "right",
                      display: "inline-block",
                      width: "100%",
                      color: "rgba(0, 0, 0, 0.88)",
                      fontWeight: 500,
                      fontSize: 15,
                      lineHeight: 1.4,
                    },
                  }}
                >
                  <Descriptions.Item label={<Trans>Subtotal</Trans>}>
                    {Intl.NumberFormat(i18n.locale, {
                      style: "currency",
                      currency: organization.currency,
                      minimumFractionDigits: organization.minimum_fraction_digits,
                    }).format(subTotal)}
                  </Descriptions.Item>
                  {taxGroups.length > 0 ? (
                    taxGroups.map((group) => (
                      <Descriptions.Item
                        key={group.taxRate?.id}
                        label={`${group.taxRate?.name || "Tax"} ${group.taxRate?.percentage || 0}%`}
                      >
                        {Intl.NumberFormat(i18n.locale, {
                          style: "currency",
                          currency: organization.currency,
                          minimumFractionDigits: organization.minimum_fraction_digits,
                        }).format(group.tax)}
                      </Descriptions.Item>
                    ))
                  ) : (
                    <Descriptions.Item label={<Trans>Tax</Trans>}>
                      {Intl.NumberFormat(i18n.locale, {
                        style: "currency",
                        currency: organization.currency,
                        minimumFractionDigits: organization.minimum_fraction_digits,
                      }).format(0)}
                    </Descriptions.Item>
                  )}
                  <Descriptions.Item
                    label={
                      <strong>
                        <Trans>Total</Trans>
                      </strong>
                    }
                  >
                    <strong>
                      {Intl.NumberFormat(i18n.locale, {
                        style: "currency",
                        currency: organization.currency,
                        minimumFractionDigits: organization.minimum_fraction_digits,
                      }).format(total)}
                    </strong>
                  </Descriptions.Item>
                </Descriptions>
              </Col>
            </Row>

            {/* Footer menu */}
            {document.getElementById("footer") &&
              createPortal(
                <Footer
                  style={{
                    position: "sticky",
                    bottom: 0,
                    zIndex: 1,
                    padding: 0,
                    background: colorBgContainer,
                    paddingLeft: 16,
                    paddingRight: 16,
                  }}
                >
                  <Row align="middle" justify="space-between" style={{ height: 64 }}>
                    <Col>
                      <Space>
                        {id && !isNew && (
                          <Button type="dashed" onClick={handleDuplicate(id)}>
                            <CopyOutlined /> <Trans>Duplicate</Trans>
                          </Button>
                        )}
                        {id && !isNew && (
                          <Popconfirm
                            title={t`Delete the invoice?`}
                            description={t`Are you sure to delete this invoice?`}
                            onConfirm={handleDelete(id)}
                            okText={t`Yes`}
                            cancelText={t`No`}
                          >
                            <Button type="dashed">
                              <DeleteOutlined /> <Trans>Delete</Trans>
                            </Button>
                          </Popconfirm>
                        )}
                      </Space>
                    </Col>
                    <Col>
                      <Space>
                        {/*!isNew && invoice && (
                          <Dropdown overlay={stateMenu(invoice._id, invoice._rev)} trigger={["click"]}>
                            <StateTag state={invoice.state} style={{ marginTop: 10, marginRight: 20 }} />
                          </Dropdown>
                        )*/}
                        {!isNew && (
                          <Button type="dashed" onClick={() => setPreviewMode(!previewMode)}>
                            {previewMode ? (
                              <>
                                <EditOutlined /> <Trans>Edit</Trans>
                              </>
                            ) : (
                              <>
                                <EyeOutlined /> <Trans>View</Trans>
                              </>
                            )}
                          </Button>
                        )}
                        {!isNew && (
                          <Button
                            onClick={async () => {
                              const filePath: string | null = await save({
                                defaultPath: pdfFileName(),
                              });
                              if (!filePath) return;

                              const document = createPDFDocument();
                              if (!document) return;
                              const blob = await pdf(document).toBlob();
                              const contents = new Uint8Array(await blob.arrayBuffer());
                              await writeFile(filePath, contents);
                            }}
                          >
                            <FilePdfOutlined /> PDF
                          </Button>
                        )}
                        {!isNew && isQuote && (
                          <Popconfirm
                            title="Transformer ce devis en facture ?"
                            description="Une nouvelle facture est créée avec les mêmes lignes, et le devis passe en « Accepté »."
                            okText="Créer la facture"
                            cancelText="Annuler"
                            onConfirm={handleConvert}
                          >
                            <Button>
                              <FileDoneOutlined /> Transformer en facture
                            </Button>
                          </Popconfirm>
                        )}
                        {!isNew && (
                          <Button onClick={openSendModal}>
                            <SendOutlined /> Envoyer
                          </Button>
                        )}
                        <Button
                          type="primary"
                          disabled={false}
                          loading={false}
                          onClick={() => form.submit()}
                        >
                          <SaveOutlined /> <Trans>Save</Trans>
                        </Button>
                      </Space>
                    </Col>
                  </Row>
                </Footer>,
                // @ts-expect-error - Footer can be null
                document.getElementById("footer"),
              )}
          </Form>
          {previewMode && (
            // PDF Preview Mode
            <PDFPreview createPDFDocument={createPDFDocument} />
          )}
        </Col>
      </Row>

      <ClientForm />

      <PassagesModal
        open={passagesLine !== null}
        title={passagesItem?.description?.split(" – ")[0] || "Jours de passage"}
        initialDates={parseServiceDates(passagesItem?.serviceDates)}
        unit={passagesItem?.unit}
        unitPrice={toNumber(passagesItem?.unitPrice) || 0}
        formatAmount={formatAmount}
        onCancel={() => setPassagesLine(null)}
        onConfirm={confirmPassages}
      />

      {sendData && (
        <SendModal
          open={sendOpen}
          onClose={() => setSendOpen(false)}
          invoice={sendData}
          client={find(clients, { id: sendData.clientId })}
          organization={organization}
          locale={i18n.locale}
          createPdfBlob={async () => {
            const document = createPDFDocument();
            return document ? pdf(document).toBlob() : null;
          }}
          onSent={() => {
            if (id && (!invoice?.state || invoice.state === "draft")) {
              updateInvoiceState({ invoiceId: id, state: "sent" });
            }
          }}
        />
      )}
    </>
  );
};

export default InvoiceDetails;
