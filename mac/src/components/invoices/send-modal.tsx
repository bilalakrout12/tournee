import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Form, Input, Modal, Radio, Select, message } from "antd";
import { MailOutlined, MessageOutlined, SendOutlined, WhatsAppOutlined } from "@ant-design/icons";
import { invoke } from "@tauri-apps/api/core";

import { sendDirectEmail } from "src/utils/cloud";
import { getFormattedNumber } from "src/utils/currencies";
import { formatDate } from "src/utils/date";
import { clientEmails, parseTemplates, renderTemplate } from "src/utils/messages";
import { formatMonths, monthName, parseServiceDates, PASSAGES_SEPARATOR } from "src/utils/passages";
import { parseQuoteDetails } from "src/utils/quote";

type Channel = "direct" | "mail" | "whatsapp" | "sms";

type Props = {
  open: boolean;
  onClose: () => void;
  invoice: any; // facture ou devis tel qu'enregistré (montants en euros)
  client: any;
  organization: any;
  locale: string;
  createPdfBlob: () => Promise<Blob | null>;
  onSent: (channel: Channel) => void;
  /** Autre message que celui d'envoi (relance), avec les mêmes {variables} */
  preset?: { title: string; subject: string; body: string };
};

/** Valeurs des {variables} des modèles de message */
const templateValues = (invoice: any, client: any, organization: any, locale: string) => {
  const lineItems: any[] = invoice?.lineItems || [];
  const allDates = lineItems.flatMap((item) => parseServiceDates(item.serviceDates));
  const quoteDetails =
    invoice?.kind === "quote" && (parseQuoteDetails(invoice?.quoteDetails) as any)?.mode !== "works"
      ? parseQuoteDetails(invoice?.quoteDetails)
      : null;
  const firstDescription = (quoteDetails?.title || invoice?.subject || lineItems[0]?.description || "")
    .split("\n")[0]
    .split(PASSAGES_SEPARATOR)[0]
    .replace(/\s*:\s*$/, "")
    .trim();
  const amount = getFormattedNumber(invoice?.total, invoice?.currency, locale, organization);
  return {
    civilite: client?.civility || "",
    nom: client?.name || "",
    numero: invoice?.number || "",
    mois: allDates.length > 0 ? formatMonths(allDates) : monthName(invoice?.date?.valueOf?.() ?? invoice?.date),
    montant: quoteDetails ? `${amount} par passage` : amount,
    echeance: invoice?.dueDate ? formatDate(invoice.dueDate, organization?.date_format) : "",
    prestation: firstDescription.toLowerCase(),
    entreprise: organization?.name || "",
  };
};

const SendModal = ({
  open,
  onClose,
  invoice,
  client,
  organization,
  locale,
  createPdfBlob,
  onSent,
  preset,
}: Props) => {
  const isQuote = invoice?.kind === "quote";
  const emails = useMemo(() => clientEmails(client), [client]);
  const phone = client?.phone || "";

  const [channel, setChannel] = useState<Channel>("mail");
  const [recipients, setRecipients] = useState<string[]>([]);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [lastFile, setLastFile] = useState<string | null>(null);
  const [sentDirect, setSentDirect] = useState(false);

  // Pré-remplit tout à chaque ouverture
  useEffect(() => {
    if (!open) return;
    const templates = parseTemplates(organization?.message_templates);
    const values = templateValues(invoice, client, organization, locale);
    setSubject(renderTemplate(preset?.subject || (isQuote ? templates.quoteSubject : templates.invoiceSubject), values));
    setBody(renderTemplate(preset?.body || (isQuote ? templates.quoteBody : templates.invoiceBody), values));
    setRecipients(emails);
    setPhoneNumber(phone);
    setChannel(emails.length > 0 ? "direct" : phone ? "sms" : "direct");
    setLastFile(null);
    setSentDirect(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- seulement à l'ouverture

  const fileName = `${isQuote ? "Devis" : "Facture"} ${invoice?.number || ""}.pdf`;
  const isEmail = channel === "mail" || channel === "direct";
  const missingRecipient =
    isEmail ? recipients.length === 0 : phoneNumber.replace(/\D/g, "").length < 8;

  const handleSend = async () => {
    setSending(true);
    try {
      const blob = await createPdfBlob();
      if (!blob) throw new Error("Impossible de générer le PDF (client manquant ?)");
      if (channel === "direct") {
        const bad = recipients.filter((r) => !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i.test(r.trim()));
        if (bad.length) throw new Error(`Adresse invalide : ${bad.join(", ")}`);
        const res = await sendDirectEmail({ to: recipients, subject, text: body, pdf: blob, fileName });
        message.success(`E-mail envoyé à ${res.to.join(", ")} depuis ${res.from}.`);
        setSentDirect(true);
        onSent(channel);
        return;
      }
      const contents = Array.from(new Uint8Array(await blob.arrayBuffer()));
      const attachment = await invoke<string>("prepare_outgoing_file", { fileName, contents });

      if (channel === "mail") {
        const mode = await invoke<string>("open_mail_draft", {
          recipients,
          subject,
          body,
          attachment,
        });
        if (mode === "draft") {
          message.success("Brouillon prêt dans Mail : relis-le et clique sur Envoyer.");
        } else {
          message.info({
            content:
              "Mail est ouvert avec le PDF joint. Le texte est copié : colle-le (⌘V) dans le message, ajoute le destinataire, puis envoie.",
            duration: 12,
          });
        }
      } else if (channel === "sms") {
        await invoke("open_messages", { phone: phoneNumber, body, attachment });
        message.info({
          content:
            "Messages est ouvert sur la conversation. Le PDF est copié : colle-le (⌘V) puis envoie.",
          duration: 10,
        });
      } else {
        const mode = await invoke<string>("open_whatsapp", {
          phone: phoneNumber,
          body,
          attachment,
        });
        message.info({
          content:
            (mode === "web" ? "WhatsApp Web est ouvert dans ton navigateur. " : "WhatsApp est ouvert. ") +
            "Le PDF est copié : colle-le (⌘V) dans la conversation, puis envoie.",
          duration: 10,
        });
      }
      setLastFile(attachment);
      onSent(channel);
    } catch (error) {
      console.error("Send failed:", error);
      Modal.error({
        title: channel === "direct" ? "L'e-mail n'est pas parti" : "L'application n'a pas pu s'ouvrir",
        content: String(error),
      });
    } finally {
      setSending(false);
    }
  };

  const revealFile = async () => {
    if (!lastFile) return;
    try {
      await invoke("reveal_in_finder", { path: lastFile });
    } catch (error) {
      message.error(String(error));
    }
  };

  return (
    <Modal
      open={open}
      title={preset?.title || (isQuote ? "Envoyer le devis" : "Envoyer la facture")}
      onCancel={onClose}
      width={560}
      footer={[
        lastFile ? (
          <Button key="finder" type="link" onClick={revealFile} style={{ float: "left" }}>
            Afficher le PDF dans le Finder
          </Button>
        ) : null,
        <Button key="cancel" onClick={onClose}>
          {lastFile || sentDirect ? "Fermer" : "Annuler"}
        </Button>,
        <Button
          key="send"
          type="primary"
          loading={sending}
          disabled={(channel !== "mail" && missingRecipient) || !body.trim() || (channel === "direct" && (sentDirect || !subject.trim()))}
          onClick={handleSend}
        >
          {channel === "direct"
            ? sentDirect
              ? "Envoyé ✓"
              : "Envoyer l'e-mail"
            : channel === "mail"
            ? "Ouvrir dans Mail"
            : channel === "sms"
              ? "Ouvrir dans Messages"
              : "Ouvrir dans WhatsApp"}
        </Button>,
      ]}
    >
      <Form layout="vertical">
        <Form.Item label="Envoyer par">
          <Radio.Group
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            optionType="button"
            buttonStyle="solid"
          >
            <Radio.Button value="direct">
              <SendOutlined /> E-mail direct
            </Radio.Button>
            <Radio.Button value="mail">
              <MailOutlined /> Mail
            </Radio.Button>
            <Radio.Button value="whatsapp">
              <WhatsAppOutlined /> WhatsApp
            </Radio.Button>
            <Radio.Button value="sms">
              <MessageOutlined /> SMS
            </Radio.Button>
          </Radio.Group>
        </Form.Item>

        {isEmail ? (
          <>
            <Form.Item
              label="Destinataire"
              help={emails.length === 0 ? "Pas d'e-mail dans la fiche client : saisis-le ici." : undefined}
            >
              <Select
                mode="tags"
                value={recipients}
                onChange={setRecipients}
                tokenSeparators={[",", ";", " "]}
                placeholder="adresse@exemple.fr"
                open={false}
              />
            </Form.Item>
            <Form.Item label="Objet">
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </Form.Item>
          </>
        ) : (
          <Form.Item
            label="Numéro de téléphone"
            help={!phone ? "Pas de téléphone dans la fiche client : saisis-le ici." : undefined}
          >
            <Input
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="06 12 34 56 78"
            />
          </Form.Item>
        )}

        <Form.Item label="Message">
          <Input.TextArea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            autoSize={{ minRows: 5, maxRows: 12 }}
          />
        </Form.Item>

        <Alert
          type="info"
          showIcon
          message={
            channel === "direct"
              ? "Part tout de suite de contact@aquaprestigesttropez.com, avec le PDF joint et ta signature Gmail. Une copie est rangée dans « Envoyés » de Gmail."
              : channel === "mail"
              ? "Mail s'ouvre avec un brouillon complet (destinataire, objet, texte et PDF joint). Tu relis, puis tu cliques sur Envoyer dans Mail."
              : channel === "sms"
                ? "Messages s'ouvre sur la conversation avec le texte. Le PDF est copié : colle-le (⌘V) puis envoie. Vers un Android, le PDF part en MMS."
                : "WhatsApp s'ouvre sur la conversation avec le texte. Le PDF est copié : colle-le (⌘V) puis envoie."
          }
        />
      </Form>
    </Modal>
  );
};

export default SendModal;
