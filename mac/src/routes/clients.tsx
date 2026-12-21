import { useEffect, useState, useSyncExternalStore, Suspense } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { Button, Col, Input, Space, Table, Typography, Row, Tag, Tooltip } from "antd";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { PhoneOutlined, GlobalOutlined } from "@ant-design/icons";
import isEmpty from "lodash/isEmpty";
import filter from "lodash/filter";
import get from "lodash/get";
import includes from "lodash/includes";
import some from "lodash/some";
import toString from "lodash/toString";

import { clientsAtom, setClientsAtom } from "src/atoms/client";
import ClientForm from "src/components/clients/form";
import NormalizeNamesModal from "src/components/clients/normalize-modal";
import LinkAlert from "src/components/clients/link-alert";
import { getCloud, subscribeCloud } from "src/utils/cloud";
import { fullClientName } from "src/utils/names";

const { Title } = Typography;

const searchAtom = atom<string>("");

const Clients = () => {
  useLingui();
  const location = useLocation();
  const clients = useAtomValue(clientsAtom);
  const setClients = useSetAtom(setClientsAtom);
  const [search, setSearch] = useAtom(searchAtom);
  const [normalizeOpen, setNormalizeOpen] = useState(false);
  const cloud = useSyncExternalStore(subscribeCloud, getCloud);
  const withPool = new Set((Object.values(cloud.pools) as any[]).filter((p) => p.macId && p.active !== false).map((p) => p.macId));

  useEffect(() => {
    if (location.pathname === "/clients") {
      setClients();
    }
  }, [location, setClients]);

  const searchClients = () => {
    return filter(clients, (client: any) => {
      return some(
        ["name", "code", "registration_number", "address", "emails", "phone", "vatin", "website"],
        (field) => {
          const value = get(client, field);
          return includes(toString(value).toLowerCase(), search.toLowerCase());
        },
      );
    });
  };

  return (
    <>
      <Row>
        <Col span={12}>
          <Title level={3} style={{ marginTop: 0, marginBottom: 0 }}>
            <Trans>Clients</Trans>
          </Title>
        </Col>
        <Col span={12} style={{ display: "flex", justifyContent: "flex-end" }}>
          <Space style={{ alignItems: "start" }}>
            <Input.Search
              placeholder={t`Search text`}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button style={{ marginBottom: 10 }} onClick={() => setNormalizeOpen(true)}>
              Uniformiser les noms
            </Button>
            <Link to="/clients" state={{ clientModal: true }}>
              <Button type="primary" style={{ marginBottom: 10 }}>
                <Trans>New client</Trans>
              </Button>
            </Link>
          </Space>
        </Col>
      </Row>
      <Row>
        <Col span={24}>
          <NormalizeNamesModal
            open={normalizeOpen}
            clients={clients}
            onClose={() => setNormalizeOpen(false)}
            onDone={() => setClients()}
          />
          <LinkAlert clients={clients} onDone={() => setClients()} />
          <Table dataSource={search ? searchClients() : clients} pagination={false} rowKey="id">
            <Table.Column
              title={<Trans>Name</Trans>}
              key="name"
              sorter={(a: any, b: any) => (a.name < b.name ? -1 : a.name === b.name ? 0 : 1)}
              render={(client) => (
                <Link to={`/clients`} state={{ clientModal: true, clientId: client.id }}>
                  {fullClientName(client)}
                </Link>
              )}
            />
            <Table.Column
              title="Piscine"
              key="pool"
              filters={[
                { text: "Suivis sur l'iPhone", value: true },
                { text: "Sans fiche piscine", value: false },
              ]}
              onFilter={(value, client: any) => withPool.has(client.id) === value}
              render={(client) => (withPool.has(client.id) ? <Tag color="blue">iPhone</Tag> : null)}
            />
            <Table.Column title={<Trans>Address</Trans>} dataIndex="address" key="address" />
            <Table.Column
              title={<Trans>Emails</Trans>}
              dataIndex="emails"
              key="emails"
              render={(emails: unknown) => {
                let list: string[] = [];
                if (Array.isArray(emails)) list = emails;
                else if (typeof emails === "string" && emails.trim()) {
                  try {
                    const parsed = JSON.parse(emails);
                    list = Array.isArray(parsed) ? parsed : [];
                  } catch {
                    list = [];
                  }
                }
                return list.map((email: string) => <Tag key={email}>{email}</Tag>);
              }}
            />
            <Table.Column
              title={<Trans>Phone</Trans>}
              dataIndex="phone"
              key="phone"
              render={(phone) => {
                if (!isEmpty(phone)) {
                  return (
                    <a href={`tel:${phone}`}>
                      <PhoneOutlined />
                      {` ${phone}`}
                    </a>
                  );
                }
              }}
            />
            <Table.Column title={<Trans>VATIN</Trans>} dataIndex="vatin" key="vatin" />
            <Table.Column
              title={<Trans>Website</Trans>}
              dataIndex="website"
              key="website"
              width={60}
              align="center"
              render={(website) =>
                website ? (
                  <Tooltip title={website}>
                    <a href={website} target="_blank" rel="noreferrer noopener">
                      <GlobalOutlined style={{ fontSize: 16 }} />
                    </a>
                  </Tooltip>
                ) : null
              }
            />
          </Table>
          <Outlet />
        </Col>
      </Row>

      <Suspense fallback={null}>
        <ClientForm />
      </Suspense>
    </>
  );
};

export default Clients;
