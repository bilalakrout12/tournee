import { useEffect, useState, startTransition, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router";
import { Form, Input, InputNumber, Modal, Select, Button, Popconfirm, Spin, Divider, Typography } from "antd";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { DeleteOutlined, FileTextOutlined } from "@ant-design/icons";
import isEmpty from "lodash/isEmpty";
import get from "lodash/get";
import { invoke } from "@tauri-apps/api/core";

import { clientIdAtom, clientAtom, deleteClientAtom } from "src/atoms/client";
import {
  servicesAtom,
  setServicesAtom,
  clientServicePricesAtom,
  setClientServicePricesAtom,
} from "src/atoms/service";
import SeasonModal from "src/components/clients/season-modal";
import { generateClientCode } from "src/utils/client";
import { getCloud, subscribeCloud } from "src/utils/cloud";
import { CIVILITIES } from "src/utils/messages";

const submittingAtom = atom(false);

const ClientForm = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [form] = Form.useForm();

  const [clientId, setClientId] = useAtom(clientIdAtom);
  const [client, setClient] = useAtom(clientAtom);
  const [submitting, setSubmitting] = useAtom(submittingAtom);
  const deleteClient = useSetAtom(deleteClientAtom);
  const [invoiceCount, setInvoiceCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [seasonOpen, setSeasonOpen] = useState(false);
  const cloud = useSyncExternalStore(subscribeCloud, getCloud);
  const pools = clientId ? (Object.values(cloud.pools) as any[]).filter((p) => p.macId === clientId) : [];
  const services = useAtomValue(servicesAtom);
  const setServices = useSetAtom(setServicesAtom);
  const clientPrices = useAtomValue(clientServicePricesAtom);
  const setClientPrices = useSetAtom(setClientServicePricesAtom);

  useEffect(() => {
    setServices();
    setClientPrices();
  }, [setServices, setClientPrices]);

  const handleSubmit = async (values: any) => {
    setSubmitting(true);
    await setClient(values);
    startTransition(() => {
      setClientId(null);
    });
    navigate(location.pathname, { state: { clientModal: false } });
    form.resetFields();
    setSubmitting(false);
  };

  const handleDelete = async () => {
    if (clientId) {
      setSubmitting(true);
      await deleteClient(clientId);
      startTransition(() => {
        setClientId(null);
      });
      navigate(location.pathname, { state: { clientModal: false } });
      form.resetFields();
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (get(location, "state.clientId")) {
      startTransition(() => {
        setClientId(get(location, "state.clientId"));
      });
    } else {
      form.resetFields();
      startTransition(() => {
        setClientId(null);
      });
    }
  }, [location, form, setClientId]);

  useEffect(() => {
    if (clientId) {
      setLoading(true);
    }
    if (client) {
      form.setFieldsValue({ ...client, servicePrices: clientPrices[client.id] || {} });
      setLoading(false);
    } else if (clientId) {
      // Client is still loading or failed to load
      setLoading(false);
    }
  }, [client, clientId, form, clientPrices]);

  useEffect(() => {
    if (clientId) {
      // Fetch invoice count when clientId changes
      const fetchInvoiceCount = async () => {
        try {
          const count = await invoke<number>("get_client_invoice_count", { clientId });
          setInvoiceCount(count);
        } catch (error) {
          console.error("Failed to fetch invoice count:", error);
          setInvoiceCount(0);
        }
      };
      fetchInvoiceCount();
    } else {
      setInvoiceCount(null);
    }
  }, [clientId]);

  return (
    <>
    <Modal
      title={clientId ? <Trans>Edit client</Trans> : <Trans>New client</Trans>}
      open={get(location.state, "clientModal", false)}
      okText={<Trans>Save</Trans>}
      onOk={() => form.submit()}
      confirmLoading={submitting}
      onCancel={() => {
        startTransition(() => {
          setClientId(null);
        });
        form.resetFields();
        navigate(location.pathname, { state: { clientModal: false } });
      }}
      footer={[
        <div
          key="footer"
          style={{ display: "flex", justifyContent: "space-between", width: "100%" }}
        >
          <div>
            {clientId && (
              <Popconfirm
                title={
                  <div>
                    <div>
                      <Trans>Are you sure you want to delete this client?</Trans>
                    </div>
                    {invoiceCount !== null && invoiceCount > 0 && (
                      <div style={{ color: "#ff4d4f", marginTop: 4 }}>
                        <Trans>
                          Warning: This will also delete {invoiceCount} related invoice(s).
                        </Trans>
                      </div>
                    )}
                  </div>
                }
                onConfirm={handleDelete}
                okText={<Trans>Yes</Trans>}
                cancelText={<Trans>No</Trans>}
                placement="topRight"
              >
                <Button danger icon={<DeleteOutlined />} loading={submitting}>
                  <Trans>Delete</Trans>
                </Button>
              </Popconfirm>
            )}
          </div>
          <div>
            <Button
              onClick={() => {
                startTransition(() => {
                  setClientId(null);
                });
                form.resetFields();
                navigate(location.pathname, { state: { clientModal: false } });
              }}
              style={{ marginRight: 8 }}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button type="primary" loading={submitting} onClick={() => form.submit()}>
              <Trans>Save</Trans>
            </Button>
          </div>
        </div>,
      ]}
      forceRender={true}
    >
      {loading ? (
        <div style={{ textAlign: "center", padding: "40px 0" }}>
          <Spin size="large" />
        </div>
      ) : (
        (!clientId || !isEmpty(client)) && (
          <Form form={form} layout="vertical" onFinish={handleSubmit}>
            {pools.length > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
                <Typography.Text type="secondary">
                  {pools.length > 1 ? `${pools.length} piscines suivies sur l'iPhone` : "Piscine suivie sur l'iPhone"}
                </Typography.Text>
                <Button icon={<FileTextOutlined />} onClick={() => setSeasonOpen(true)}>
                  Bilan de saison
                </Button>
              </div>
            )}
            <Form.Item name="civility" style={{ marginBottom: 12 }}>
              <Select
                allowClear
                placeholder="Civilité (M., Mme…) – utilisée dans les messages d'envoi"
                options={CIVILITIES.map((c) => ({ value: c, label: c }))}
              />
            </Form.Item>
            <Form.Item name="name" rules={[{ required: true, message: t`Please input name!` }]}>
              <Input
                placeholder={t`Name`}
                onChange={(e) => {
                  // Only auto-generate code for new clients (no clientId)
                  if (!clientId) {
                    const code = generateClientCode(e.target.value);
                    form.setFieldValue("code", code);
                  }
                }}
              />
            </Form.Item>
            <Form.Item name="code" rules={[{ required: false }]}>
              <Input placeholder={t`Code`} maxLength={10} />
            </Form.Item>
            <Form.Item name="address">
              <Input.TextArea rows={4} placeholder={t`Address`} />
            </Form.Item>
            {/* TODO: E-mail validation */}
            <Form.Item name="emails">
              <Select placeholder={t`E-mails`} mode="tags" tokenSeparators={[",", ";"]} />
            </Form.Item>
            <Form.Item name="phone">
              <Input placeholder={t`Phone`} />
            </Form.Item>
            <Form.Item name="vatin">
              <Input placeholder={t`VAT Number`} />
            </Form.Item>
            <Form.Item name="website">
              <Input placeholder={t`Website`} />
            </Form.Item>
            {services.length > 0 && (
              <>
                <Divider orientation="left" style={{ fontSize: 14 }}>
                  Tarifs de ce client
                </Divider>
                <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
                  Laisse vide pour utiliser le prix du catalogue (indiqué en gris).
                </Typography.Paragraph>
                {services.map((service) => (
                  <Form.Item
                    key={service.id}
                    label={`${service.name}${service.unit ? ` (par ${service.unit})` : ""}`}
                    name={["servicePrices", service.id]}
                    style={{ marginBottom: 12 }}
                  >
                    <InputNumber
                      min={0}
                      step={0.5}
                      precision={2}
                      addonAfter="€"
                      placeholder={String(service.unitPrice)}
                      style={{ width: "100%" }}
                    />
                  </Form.Item>
                ))}
              </>
            )}
          </Form>
        )
      )}
    </Modal>
    {client && <SeasonModal open={seasonOpen} onClose={() => setSeasonOpen(false)} client={client} pools={pools} />}
    </>
  );
};

export default ClientForm;
