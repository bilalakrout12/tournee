import { Document, Image, Line, Page, Path, Rect, StyleSheet, Svg, Text, View, Circle } from "@react-pdf/renderer";

import "src/components/invoices/pdf"; // enregistre la police Montserrat
import { parseAppearance, pdfSafe, resolveFontFamily } from "src/utils/appearance";
import { PARAMS, longDate, periodLabel, rangeOf, shortDate, type ParamKey, type Season, type Thresholds } from "src/utils/season";

export type SeasonSections = { stats: boolean; curves: boolean; products: boolean; photos: boolean; detail: boolean };
export type SeasonPhoto = { date: string; src: string };

const nf = (n: number, digits: number) =>
  new Intl.NumberFormat("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const plural = (n: number, one: string) => `${one}${n > 1 ? "s" : ""}`;

const CW = 235; // largeur d'une courbe
const CH = 84;

/** Courbe d'un relevé sur la saison, zone idéale en fond */
const Curve = ({ season, th, param, color, soft, styles }: { season: Season; th: Thresholds; param: ParamKey; color: string; soft: string; styles: any }) => {
  const def = PARAMS.find((p) => p.key === param)!;
  const pts = season.visits.filter((v) => v.reads[param]).map((v) => ({ t: new Date(v.date).getTime(), y: v.reads[param]!.value }));
  if (pts.length < 2) return null;
  const zone = rangeOf(th, param);
  const lo = Math.min(zone.min, ...pts.map((p) => p.y));
  const hi = Math.max(zone.max, ...pts.map((p) => p.y));
  const margin = (hi - lo || 1) * 0.12;
  const min = Math.max(0, lo - margin);
  const max = hi + margin;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const X = (t: number) => 4 + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (CW - 8);
  const Y = (y: number) => CH - 4 - ((y - min) / (max - min)) * (CH - 8);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(" ");
  const first = season.visits.find((v) => v.reads[param])!.date;
  const last = [...season.visits].reverse().find((v) => v.reads[param])!.date;
  const unit = def.unit ? ` ${def.unit}` : "";
  return (
    <View style={{ width: CW }} wrap={false}>
      <View style={styles.between}>
        <Text style={styles.strong}>{def.label}</Text>
        <Text style={styles.small}>{pdfSafe(`zone idéale ${nf(zone.min, def.digits)} à ${nf(zone.max, def.digits)}${unit}`)}</Text>
      </View>
      <Svg width={CW} height={CH} viewBox={`0 0 ${CW} ${CH}`}>
        <Rect x={0} y={Y(zone.max)} width={CW} height={Math.max(1, Y(zone.min) - Y(zone.max))} fill={soft} />
        <Line x1={0} y1={CH - 0.5} x2={CW} y2={CH - 0.5} stroke="#C9CDD1" strokeWidth={0.5} />
        <Path d={d} stroke={color} strokeWidth={1.4} fill="none" />
        {pts.length <= 40 && pts.map((p, i) => <Circle key={i} cx={X(p.t)} cy={Y(p.y)} r={1.8} fill={color} />)}
      </Svg>
      <View style={styles.between}>
        <Text style={styles.small}>{longDate(first)}</Text>
        <Text style={styles.small}>{longDate(last)}</Text>
      </View>
    </View>
  );
};

const SeasonPDF = ({
  season,
  th,
  clientName,
  address,
  organization,
  logo,
  note,
  sections,
  photos,
}: {
  season: Season;
  th: Thresholds;
  clientName: string;
  address: string;
  organization: any;
  logo: string | null;
  note: string;
  sections: SeasonSections;
  photos: SeasonPhoto[];
}) => {
  const appearance = parseAppearance(organization?.pdf_appearance);
  const fontFamily = resolveFontFamily(appearance);
  const dark = appearance.titleColor && appearance.titleColor !== "#000000" ? appearance.titleColor : "#0F2A3D";
  const soft = "#E4EEF1";
  const styles = StyleSheet.create({
    page: { padding: 48, paddingBottom: 64, fontFamily, fontSize: 9.5, color: "#33414D", },
    between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    title: { fontSize: 23, fontWeight: 600, color: dark, lineHeight: 1.2 },
    sub: { fontSize: 11, color: "#5A636B", marginTop: 4 },
    h2: { fontSize: 11.5, fontWeight: 600, color: dark, marginBottom: 8 },
    block: { marginTop: 17 },
    strong: { fontWeight: 600, color: dark, fontSize: 9.5 },
    small: { fontSize: 8, lineHeight: 1.3, color: "#5A636B" },
    big: { fontSize: 20, fontWeight: 600, color: dark, lineHeight: 1.2 },
    th: { fontSize: 8, fontWeight: 600, color: dark, paddingVertical: 5 },
    td: { fontSize: 8.5, paddingVertical: 2.6 },
    row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#D5D9DC" },
    footer: { position: "absolute", bottom: 28, left: 48, right: 48, borderTopWidth: 0.5, borderTopColor: "#D5D9DC", paddingTop: 7, flexDirection: "row", justifyContent: "space-between" },
  });
  const total = season.passages + season.works;
  const rate = season.reads ? Math.round((season.ideal / season.reads) * 100) : null;
  const stats = [
    { n: String(total), t: plural(total, "passage"), d: season.works ? `dont ${season.works} ${plural(season.works, "intervention")}` : "d'entretien" },
    { n: String(season.reads), t: `${plural(season.reads, "mesure")} de l'eau`, d: "pH, chlore, TAC, stabilisant" },
    ...(rate !== null ? [{ n: `${rate} %`, t: "dans la zone idéale", d: season.corrected ? `${season.corrected} ${plural(season.corrected, "écart")} corrigé${season.corrected > 1 ? "s" : ""} sur place` : "" }] : []),
  ];
  const curves = (["ph", "cl"] as ParamKey[]).filter((k) => season.visits.filter((v) => v.reads[k]).length >= 2);
  const shown = PARAMS.filter((p) => season.visits.some((v) => v.reads[p.key]));

  return (
    <Document title={`Bilan de saison ${clientName}`} author={organization?.name || undefined}>
      <Page size="A4" style={styles.page}>
        <View style={styles.footer} fixed>
          <Text style={styles.small}>{[organization?.name, organization?.phone, organization?.email].filter(Boolean).join(" · ")}</Text>
        </View>
        <View style={[styles.between, { alignItems: "flex-start" }]}>
          <View style={{ flex: 1, paddingRight: 20 }}>
            <Text style={styles.title}>Bilan de saison</Text>
            <Text style={styles.sub}>{pdfSafe(periodLabel(season.from, season.to))}</Text>
          </View>
          {logo ? <Image src={logo} style={{ height: 56, maxWidth: 150, objectFit: "contain" }} /> : <Text style={styles.strong}>{organization?.name || ""}</Text>}
        </View>
        <View style={{ marginTop: 20 }}>
          <Text style={[styles.strong, { fontSize: 11 }]}>{clientName}</Text>
          {address ? <Text>{address.replace(/\s*\n+\s*/g, ", ")}</Text> : null}
        </View>
        {note.trim() ? <Text style={{ marginTop: 14, lineHeight: 1.4 }}>{pdfSafe(note.trim())}</Text> : null}

        {sections.stats && (
          <View style={[styles.block, { flexDirection: "row", gap: 24 }]} wrap={false}>
            {stats.map((s) => (
              <View key={s.t} style={{ flex: 1, borderTopWidth: 1, borderTopColor: dark, paddingTop: 8 }}>
                <Text style={styles.big}>{pdfSafe(s.n)}</Text>
                <Text style={styles.strong}>{s.t}</Text>
                {s.d ? <Text style={styles.small}>{s.d}</Text> : null}
              </View>
            ))}
          </View>
        )}

        {sections.curves && curves.length > 0 && (
          <View style={styles.block} wrap={false}>
            <Text style={styles.h2}>L'eau au fil de la saison</Text>
            <View style={styles.between}>
              {curves.map((k) => (
                <Curve key={k} season={season} th={th} param={k} color={dark} soft={soft} styles={styles} />
              ))}
            </View>
          </View>
        )}

        {sections.products && season.products.length > 0 && (
          <View style={styles.block}>
            <Text style={styles.h2}>Produits apportés</Text>
            {season.products.map((p) => (
              <View key={p.name} style={[styles.row, { justifyContent: "space-between" }]} wrap={false}>
                <Text style={styles.td}>{p.name}</Text>
                <Text style={styles.td}>{pdfSafe(p.text)}</Text>
              </View>
            ))}
          </View>
        )}

        {sections.photos && photos.length > 0 && (
          <View style={styles.block}>
            <View wrap={false}>
              <Text style={styles.h2}>Votre bassin en images</Text>
              <PhotoRow list={photos.slice(0, 3)} styles={styles} />
            </View>
            {photos.length > 3 && <PhotoRow list={photos.slice(3, 6)} styles={styles} />}
          </View>
        )}

        {sections.detail && season.visits.length > 0 && (
          <View style={styles.block} break={season.visits.length > 8 && (sections.stats || sections.curves || sections.products || sections.photos)}>
            <Text style={styles.h2} minPresenceAhead={60}>
              Détail des passages
            </Text>
            <View style={[styles.row, { borderBottomColor: dark, borderBottomWidth: 1 }]}>
              <Text style={[styles.th, { width: "15%" }]}>Date</Text>
              <Text style={[styles.th, { flex: 1 }]}>Prestation</Text>
              {shown.map((p) => (
                <Text key={p.key} style={[styles.th, { width: "14%", textAlign: "right" }]}>
                  {p.label}
                </Text>
              ))}
            </View>
            {season.visits.map((v) => (
              <View key={v.id} style={styles.row} wrap={false}>
                <Text style={[styles.td, { width: "15%" }]}>{shortDate(v.date)}</Text>
                <Text style={[styles.td, { flex: 1 }]}>{pdfSafe(v.label)}</Text>
                {shown.map((p) => (
                  <Text key={p.key} style={[styles.td, { width: "14%", textAlign: "right" }]}>
                    {v.reads[p.key] ? pdfSafe(nf(v.reads[p.key]!.value, p.digits)) : "–"}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        )}

      </Page>
    </Document>
  );
};

const PhotoRow = ({ list, styles }: { list: SeasonPhoto[]; styles: any }) => (
  <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }} wrap={false}>
    {list.map((p, i) => (
      <View key={i} style={{ width: 159 }}>
        <Image src={p.src} style={{ width: 159, height: 119, objectFit: "cover" }} />
        <Text style={[styles.small, { marginTop: 3 }]}>{longDate(p.date)}</Text>
      </View>
    ))}
  </View>
);

export default SeasonPDF;
