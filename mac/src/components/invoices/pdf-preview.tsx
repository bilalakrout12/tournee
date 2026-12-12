import { useEffect, useRef, useState } from "react";
import { Spin } from "antd";
import { pdf } from "@react-pdf/renderer";
import { Document, Page } from "react-pdf";

import "src/utils/pdf-worker";

import "react-pdf/dist/esm/Page/AnnotationLayer.css";
import "react-pdf/dist/esm/Page/TextLayer.css";


/**
 * Aperçu d'un PDF react-pdf. Le document est régénéré quand `refreshKey` change
 * (avec un léger délai pour ne pas recalculer à chaque frappe).
 */
const PdfLivePreview = ({
  createDocument,
  refreshKey,
  maxWidth = 640,
}: {
  createDocument: () => React.ReactElement | null;
  refreshKey: string;
  maxWidth?: number;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [width, setWidth] = useState(maxWidth);

  useEffect(() => {
    const measure = () => {
      if (containerRef.current) {
        setWidth(Math.min(maxWidth, containerRef.current.offsetWidth));
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [maxWidth]);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const doc = createDocument();
        if (!doc) {
          setError("Rien à afficher pour l'instant.");
          return;
        }
        const blob = await pdf(doc).toBlob();
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setUrl(createdUrl);
        setError(null);
      } catch (err) {
        console.error("PDF preview error:", err);
        if (!cancelled) setError("Impossible de générer l'aperçu (police invalide ?).");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps -- régénère uniquement quand refreshKey change

  return (
    <div ref={containerRef} style={{ width: "100%", position: "relative" }}>
      {error && <div style={{ color: "#cf1322", padding: 16 }}>{error}</div>}
      {url && !error && (
        <div style={{ boxShadow: "0 1px 6px rgba(0,0,0,0.15)", display: "inline-block" }}>
          <Document file={url} loading={<Spin />}>
            <Page
              pageNumber={1}
              width={width}
              renderTextLayer={false}
              renderAnnotationLayer={false}
            />
          </Document>
        </div>
      )}
      {loading && (
        <div style={{ position: "absolute", top: 16, right: 16 }}>
          <Spin size="small" />
        </div>
      )}
    </div>
  );
};

export default PdfLivePreview;
