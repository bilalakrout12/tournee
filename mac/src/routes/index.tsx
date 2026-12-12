import { useEffect } from "react";
import { Avatar, Card, Col, Row, Typography, theme } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useAtomValue, useSetAtom } from "jotai";
import { useNavigate } from "react-router";

import Loading from "src/components/loading";
import BrandMark from "src/components/brand-mark";
import { APP_NAME } from "src/utils/brand";
import { parseDocumentTexts } from "src/utils/documents";

import {
  organizationsAtom,
  organizationIdAtom,
  organizationsLoadedAtom,
} from "src/atoms/organization";

const { Title, Text } = Typography;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

/**
 * Écran d'accueil : choix de l'entreprise à chaque ouverture.
 * Chaque entreprise a ses propres clients, factures, devis, prestations et réglages.
 */
const Index = () => {
  const navigate = useNavigate();
  const { token } = theme.useToken();

  const organizations = useAtomValue(organizationsAtom);
  const organizationId = useAtomValue(organizationIdAtom);
  const organizationsLoaded = useAtomValue(organizationsLoadedAtom);
  const setOrganizationId = useSetAtom(organizationIdAtom);

  useEffect(() => {
    if (organizationsLoaded && organizations.length === 0) {
      navigate("/organizations/new", { replace: true });
    }
  }, [organizationsLoaded, organizations.length, navigate]);

  if (!organizationsLoaded) return <Loading />;

  const openOrganization = (id: string) => {
    const switching = Boolean(organizationId) && organizationId !== id;
    setOrganizationId(id);
    navigate("/invoices");
    // En changeant d'entreprise en cours de route, on recharge pour repartir
    // sur des listes propres (clients, factures, prestations…)
    if (switching) window.location.reload();
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: token.colorBgLayout,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 32,
      }}
    >
      <div style={{ width: "100%", maxWidth: 760 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <BrandMark size={56} />
          <Title level={2} style={{ margin: "12px 0 4px" }}>
            {APP_NAME}
          </Title>
          <Text type="secondary">Avec quelle entreprise travailles-tu aujourd'hui ?</Text>
        </div>

        <Row gutter={[16, 16]} justify="center">
          {organizations.map((organization: any) => {
            const activity = parseDocumentTexts(organization.document_texts).activity;
            const isLast = organization.id === organizationId;
            return (
              <Col key={organization.id} xs={24} sm={12}>
                <Card
                  hoverable
                  onClick={() => openOrganization(organization.id)}
                  style={{
                    boxShadow: isLast ? `inset 0 0 0 2px ${token.colorPrimary}` : undefined,
                    height: "100%",
                  }}
                >
                  <Card.Meta
                    avatar={
                      organization.logo ? (
                        <Avatar
                          shape="square"
                          size={56}
                          src={organization.logo}
                          style={{ background: "#fff" }}
                        />
                      ) : (
                        <Avatar shape="square" size={56} style={{ background: token.colorPrimary }}>
                          {initials(organization.name || "?")}
                        </Avatar>
                      )
                    }
                    title={organization.name}
                    description={
                      <>
                        {activity || organization.address?.split("\n").pop() || " "}
                        {isLast && (
                          <div style={{ color: token.colorPrimary, fontSize: 12, marginTop: 4 }}>
                            Dernière utilisée
                          </div>
                        )}
                      </>
                    }
                  />
                </Card>
              </Col>
            );
          })}
          <Col xs={24} sm={12}>
            <Card
              hoverable
              onClick={() => navigate("/organizations/new")}
              style={{ height: "100%", borderStyle: "dashed" }}
            >
              <Card.Meta
                avatar={
                  <Avatar
                    shape="square"
                    size={56}
                    icon={<PlusOutlined />}
                    style={{ background: token.colorFillSecondary, color: token.colorText }}
                  />
                }
                title="Nouvelle entreprise"
                description="Clients, factures et devis séparés"
              />
            </Card>
          </Col>
        </Row>
      </div>
    </div>
  );
};

export default Index;
