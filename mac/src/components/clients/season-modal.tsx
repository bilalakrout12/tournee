import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Checkbox, Empty, Form, Input, Modal, Select, Space, Spin, Typography, message } from "antd";
import { FilePdfOutlined, SendOutlined } from "@ant-design/icons";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { pdf } from "@react-pdf/renderer";
import { useAtomValue } from "jotai";

import { organizationAtom } from "src/atoms/organization";
import PdfLivePreview from "src/components/invoices/pdf-preview";
import SeasonPDF, { type SeasonPhoto, type SeasonSections } from "src/components/clients/season-pdf";
import { fetchPhoto, fetchThresholds, fetchVisits, frError, getCloud, sendDirectEmail } from "src/utils/cloud";
import { clientEmails, renderTemplate } from "src/utils/messages";
import { fullClientName } from "src/utils/names";
import { buildSeason, defaultPeriod, longDate, periodLabel, spread, type Thresholds } from "src/utils/season";

const { Text } = Typography;
const SECTIONS: { key: keyof SeasonSections; label: string }[] = [
  { key: "stats", label: "Chiffres clés" },
  { key: "curves", label: "Courbes pH et chlore" },
  { key: "products", label: "Produits apportés" },
  { key: "photos", label: "Photos (6 au plus)" },
  { key: "detail", label: "Détail des passages" },
];
const ALL: SeasonSections = { stats: true, curves: true, products: true, photos: true, detail: true };

type Period = { from: string; to: string };

/** Bilan de saison d'un client : aperçu, PDF et envoi par e-mail */
const SeasonModal = ({ open, onClose, client, pools }: { open: boolean; onClose: () => void; client: any; pools: any[] }) => {
  const organization: any = useAtomValue(organizationAtom);
  const [visits, setVisits] = useState<any[] | null>(null);
  const [th, setTh] = useState<Thresholds>({});
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<Period | null>(null);
  const [sections, setSections] = useState<SeasonSections>(ALL);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<SeasonPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [mailing, setMailing] = useState(false);
  const [to, setTo] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const poolIds = pools.map((p) => p.id).join(",");
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setVisits(null);
    setError("");
    setPhotos([]);
    setSections(ALL);
    setNote("");
    setMailing(false);
    Promise.all([fetchVisits(poolIds.split(",").filter(Boolean)), fetchThresholds()])
      .then(([v, t]) => {
        if (!alive) return;
        setTh(t);
        setPeriod(defaultPeriod(v));
        setVisits(v);
      })
      .catch((e) => alive && setError(frError(e)));
    return () => {
      alive = false;
    };
  }, [open, poolIds]);

  const season = useMemo(
    () => (visits && period ? buildSeason(visits, getCloud().products, th, period.from, period.to) : null),
    [visits, period, th],
  );

  // Photos réparties sur la période choisie
  const wanted = season ? spread(season.visits.filter((v) => v.photoId), 6) : [];
  const wantedKey = wanted.map((v) => v.photoId).join(",");
  useEffect(() => {
    if (!open || !sections.photos || !wantedKey) {
      setPhotos([]);
      setLoadingPhotos(false);
      return;
    }
    let alive = true;
    setLoadingPhotos(true);
    Promise.all(wanted.map(async (v) => ({ date: v.date, src: await fetchPhoto(v.photoId as string).catch(() => null) })))
      .then((list) => alive && setPhotos(list.filter((p): p is SeasonPhoto => !!p.src)))
      .finally(() => alive && setLoadingPhotos(false));
    return () => {
      alive = false;
    };
  }, [open, sections.photos, wantedKey]); // eslint-disable-line react-hooks/exhaustive-deps -- wantedKey résume `wanted`

  // Mois proposés : ceux où il y a eu des passages
  const months = useMemo(
    () => [...new Set((visits || []).map((v) => String(v.date || "").slice(0, 7)))].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort(),
    [visits],
  );
  const monthOptions = months.map((m) => ({ value: m, label: periodLabel(m, m) }));

  const name = fullClientName(client || {});
  const createDocument = () =>
    season && organization ? (
      <SeasonPDF
        season={season}
        th={th}
        clientName={name}
        address={pools.length === 1 ? pools[0].address || client?.address || "" : client?.address || ""}
        organization={organization}
        logo={typeof organization.logo === "string" ? organization.logo : null}
        note={note}
        sections={sections}
        photos={photos}
      />
    ) : null;
  const label = period ? periodLabel(period.from, period.to) : "";
  const fileName = `Bilan de saison ${client?.name || ""} ${label}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
  const empty = !season || season.visits.length === 0;

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch (e: any) {
      message.error(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };
  const blob = async () => {
    const doc = createDocument();
    if (!doc) throw new Error("Bilan vide");
    return pdf(doc).toBlob();
  };
  const savePdf = () =>
    run(async () => {
      const path = await save({ defaultPath: fileName });
      if (!path) return;
      await writeFile(path, new Uint8Array(await (await blob()).arrayBuffer()));
      message.success("Bilan enregistré");
    });
  const openMail = () => {
    const values = { civilite: client?.civility || "", nom: client?.name || "", periode: label, entreprise: organization?.name || "" };
    setTo(clientEmails(client));
    setSubject(renderTemplate("Bilan de saison de votre piscine – {entreprise}", values));
    setBody(
      renderTemplate(
        "Bonjour {civilite} {nom},\n\nVoici le bilan de l'entretien de votre piscine ({periode}) : relevés de l'eau, produits apportés et photos du bassin.\n\nJe reste à votre disposition pour toute question.\n\nBonne journée,\n{entreprise}",
        values,
      ),
    );
    setMailing(true);
  };
  const sendMail = () =>
    run(async () => {
      const bad = to.filter((r) => !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i.test(r.trim()));
      if (bad.length) throw new Error(`Adresse invalide : ${bad.join(", ")}`);
      const res = await sendDirectEmail({ to, subject, text: body, pdf: await blob(), fileName });
      message.success(`Bilan envoyé à ${res.to.join(", ")}`);
      setMailing(false);
    });

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={1020}
      title={`Bilan de saison · ${name}`}
      destroyOnHidden
      footer={
        <Space>
          <Button onClick={onClose}>Fermer</Button>
          <Button icon={<FilePdfOutlined />} disabled={empty || loadingPhotos} loading={busy && !mailing} onClick={savePdf}>
            Enregistrer le PDF
          </Button>
          {mailing ? (
            <Button type="primary" icon={<SendOutlined />} disabled={empty || loadingPhotos || !to.length} loading={busy} onClick={sendMail}>
              Envoyer l'e-mail
            </Button>
          ) : (
            <Button type="primary" icon={<SendOutlined />} disabled={empty || loadingPhotos} onClick={openMail}>
              Envoyer par e-mail…
            </Button>
          )}
        </Space>
      }
    >
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : !visits ? (
        <div style={{ textAlign: "center", padding: 60 }}>
          <Spin />
        </div>
      ) : !season || !period ? (
        <Empty description="Aucun passage validé sur l'iPhone pour ce client." />
      ) : (
        <div style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>
          <Form layout="vertical" style={{ width: 330, flexShrink: 0 }}>
            <Form.Item label="Période">
              <Space.Compact style={{ width: "100%" }}>
                <Select
                  aria-label="Du mois de"
                  style={{ width: "50%" }}
                  value={period.from}
                  options={monthOptions}
                  onChange={(from) => setPeriod({ from, to: from > period.to ? from : period.to })}
                />
                <Select
                  aria-label="Au mois de"
                  style={{ width: "50%" }}
                  value={period.to}
                  options={monthOptions}
                  onChange={(end) => setPeriod({ from: end < period.from ? end : period.from, to: end })}
                />
              </Space.Compact>
            </Form.Item>
            {season.doubts.length > 0 && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 16 }}
                message="Quantités à vérifier, retirées du bilan"
                description={season.doubts.map((d, i) => (
                  <div key={i}>
                    {longDate(d.date)} : {d.name}, {d.used} saisis pour {d.needed} calculés
                  </div>
                ))}
              />
            )}
            <Form.Item label="Contenu">
              <Space direction="vertical" size={4}>
                {SECTIONS.map((s) => (
                  <Checkbox key={s.key} checked={sections[s.key]} onChange={(e) => setSections({ ...sections, [s.key]: e.target.checked })}>
                    {s.label}
                  </Checkbox>
                ))}
              </Space>
            </Form.Item>
            <Form.Item label="Mot au client (facultatif)">
              <Input.TextArea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
            </Form.Item>
            {mailing && (
              <>
                <Form.Item label="Destinataires">
                  <Select mode="tags" value={to} onChange={setTo} tokenSeparators={[",", ";", " "]} open={false} />
                </Form.Item>
                <Form.Item label="Objet">
                  <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
                </Form.Item>
                <Form.Item label="Message" extra="Ta signature est ajoutée automatiquement.">
                  <Input.TextArea rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
                </Form.Item>
              </>
            )}
          </Form>
          <div style={{ flex: 1, minWidth: 0 }}>
            <PdfLivePreview createDocument={createDocument} refreshKey={JSON.stringify([period, sections, note, photos.length, th, organization?.id])} />
            <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
              Aperçu de la première page. Les remarques internes et les prix n'apparaissent jamais dans le bilan.
            </Text>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default SeasonModal;
