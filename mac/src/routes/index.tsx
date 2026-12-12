import { useEffect, useState, type ReactNode } from "react";
import { Col, Row, Typography, theme } from "antd";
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
                <OrgCard
                  selected={isLast}
                  onClick={() => openOrganization(organization.id)}
                  media={
                    organization.logo ? (
                      <LogoTile src={organization.logo} />
                    ) : (
                      <span className="t-org-tile" style={{ background: token.colorPrimary, color: token.colorBgContainer }}>
                        {initials(organization.name || "?")}
                      </span>
                    )
                  }
                  title={organization.name}
                  subtitle={activity || organization.address?.split("\n").pop() || ""}
                  note={isLast ? "Dernière utilisée" : undefined}
                />
              </Col>
            );
          })}
          <Col xs={24} sm={12}>
            <OrgCard
              onClick={() => navigate("/organizations/new")}
              media={
                <span className="t-org-tile" style={{ background: token.colorFillSecondary, color: token.colorText }}>
                  <PlusOutlined style={{ fontSize: 22 }} />
                </span>
              }
              title="Nouvelle entreprise"
              subtitle="Clients, factures et devis séparés"
            />
          </Col>
        </Row>
      </div>
    </div>
  );
};

// Carte d'entreprise : vignette et textes centrés verticalement, même hauteur pour toutes les cartes
const OrgCard = ({
  media,
  title,
  subtitle,
  note,
  selected,
  onClick,
}: {
  media: ReactNode;
  title: string;
  subtitle?: string;
  note?: string;
  selected?: boolean;
  onClick: () => void;
}) => (
  <button type="button" className={`t-org-card${selected ? " is-selected" : ""}`} onClick={onClick}>
    {media}
    <span className="t-org-text">
      <span className="t-org-title">{title}</span>
      {subtitle ? <span className="t-org-sub">{subtitle}</span> : null}
      {note ? <span className="t-org-note">{note}</span> : null}
    </span>
  </button>
);

// Logo de l'entreprise : fond foncé si le logo est clair (logo blanc), fond blanc sinon
const LogoTile = ({ src }: { src: string }) => {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 32;
        const g = c.getContext("2d");
        if (!g) return;
        g.drawImage(img, 0, 0, 32, 32);
        const d = g.getImageData(0, 0, 32, 32).data;
        let sum = 0;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 40) continue; // pixels transparents ignorés
          sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          n += 1;
        }
        setDark(n > 0 && sum / n > 200);
      } catch {
        setDark(false);
      }
    };
    img.src = src;
  }, [src]);
  return (
    <span className="t-org-tile is-logo" style={{ background: dark ? "#17191C" : "#FFFFFF" }}>
      <img src={src} alt="" />
    </span>
  );
};

export default Index;
