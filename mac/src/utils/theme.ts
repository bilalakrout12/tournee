import { useEffect, useState } from "react";
import { theme, type ThemeConfig } from "antd";

// Même design que Tournée iPhone (1.7 « Agenda ») : fond blanc / noir pur, encre presque noire,
// panneaux gris clair, accent = encre, police Onest, rayons 12-14 px.
export const FONT = `"Onest", -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, Arial, sans-serif`;

const LIGHT = {
  bg: "#FFFFFF", surface: "#F4F5F7", surface2: "#ECEEF1", field: "#FFFFFF", fieldLine: "#DDE0E4",
  fill: "rgba(23,25,28,.06)", line: "#E8EAED", line2: "#D3D6DB", fg: "#17191C", muted: "#62666D", faint: "#A2A6AD",
  accent: "#17191C", accentFg: "#FFFFFF", ok: "#1E7A45", warn: "#9A5300", bad: "#C62828",
};
const DARK = {
  bg: "#000000", surface: "#141517", surface2: "#1D1F22", field: "#1D1F22", fieldLine: "#2C2F33",
  fill: "rgba(255,255,255,.08)", line: "#222427", line2: "#34373C", fg: "#F2F3F5", muted: "#9DA1A8", faint: "#5E626A",
  accent: "#F2F3F5", accentFg: "#000000", ok: "#5BD08A", warn: "#F2A541", bad: "#FF6B6B",
};

const darkQuery = () =>
  typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

export const useSystemDark = () => {
  const [dark, setDark] = useState(() => !!darkQuery()?.matches);
  useEffect(() => {
    const q = darkQuery();
    if (!q) return;
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return dark;
};

export const tourneeTheme = (dark: boolean): ThemeConfig => {
  const c = dark ? DARK : LIGHT;
  return {
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      fontFamily: FONT,
      fontSize: 14,
      colorPrimary: c.accent,
      colorInfo: c.accent,
      colorLink: c.fg,
      colorLinkHover: c.muted,
      colorSuccess: c.ok,
      colorWarning: c.warn,
      colorError: c.bad,
      colorText: c.fg,
      colorTextSecondary: c.muted,
      colorTextTertiary: c.faint,
      colorTextQuaternary: c.faint,
      colorBgBase: c.bg,
      colorBgLayout: c.bg,
      colorBgContainer: c.bg,
      colorBgElevated: dark ? "#1D1F22" : "#FFFFFF",
      colorFillSecondary: c.fill,
      colorFillTertiary: c.fill,
      colorFillQuaternary: dark ? "rgba(255,255,255,.04)" : "rgba(23,25,28,.03)",
      colorBorder: c.fieldLine,
      colorBorderSecondary: c.line,
      colorSplit: c.line,
      borderRadius: 12,
      borderRadiusLG: 14,
      borderRadiusSM: 8,
      borderRadiusXS: 6,
      controlHeight: 36,
      controlHeightLG: 44,
      controlHeightSM: 28,
      boxShadow: "none",
      boxShadowSecondary: dark ? "0 12px 40px rgba(0,0,0,.7)" : "0 12px 40px rgba(10,12,14,.14)",
      wireframe: false,
      motionDurationMid: "0.15s",
    },
    components: {
      Layout: { bodyBg: c.bg, headerBg: c.bg, siderBg: c.surface },
      Menu: {
        itemBg: "transparent",
        subMenuItemBg: "transparent",
        itemColor: c.fg,
        itemHoverBg: c.fill,
        itemHoverColor: c.fg,
        itemSelectedBg: dark ? "#2A2C30" : "#FFFFFF",
        itemSelectedColor: c.fg,
        itemActiveBg: c.fill,
        itemBorderRadius: 10,
        itemHeight: 36,
        itemMarginInline: 10,
        itemMarginBlock: 2,
        iconSize: 18,
        groupTitleColor: c.muted,
        groupTitleFontSize: 12,
        activeBarBorderWidth: 0,
      },
      Button: {
        fontWeight: 600,
        primaryShadow: "none",
        defaultShadow: "none",
        dangerShadow: "none",
        defaultBg: c.fill,
        defaultBorderColor: "transparent",
        defaultColor: c.fg,
        defaultHoverBg: dark ? "rgba(255,255,255,.12)" : "rgba(23,25,28,.1)",
        defaultHoverBorderColor: "transparent",
        defaultHoverColor: c.fg,
        defaultActiveBg: dark ? "rgba(255,255,255,.16)" : "rgba(23,25,28,.14)",
        defaultActiveBorderColor: "transparent",
        defaultActiveColor: c.fg,
        primaryColor: c.accentFg,
        textHoverBg: c.fill,
        paddingInline: 16,
      },
      Card: { colorBgContainer: c.surface, colorBorderSecondary: "transparent", headerFontSize: 17, headerFontSizeSM: 16, paddingLG: 20 },
      Table: {
        headerBg: "transparent",
        headerColor: c.muted,
        headerSplitColor: "transparent",
        headerSortActiveBg: "transparent",
        headerSortHoverBg: c.fill,
        rowHoverBg: c.surface,
        borderColor: c.line,
        cellPaddingBlock: 12,
        footerBg: "transparent",
      },
      Input: { activeShadow: "none", errorActiveShadow: "none", warningActiveShadow: "none", colorBgContainer: c.field },
      InputNumber: { activeShadow: "none", colorBgContainer: c.field },
      Select: { colorBgContainer: c.field, optionSelectedBg: c.fill, optionSelectedFontWeight: 600 },
      DatePicker: { activeShadow: "none", colorBgContainer: c.field },
      Modal: { contentBg: dark ? "#141517" : "#FFFFFF", headerBg: "transparent", titleFontSize: 20 },
      Tag: { defaultBg: c.fill, defaultColor: c.fg },
      Segmented: { itemSelectedBg: dark ? "#34373C" : "#FFFFFF", trackBg: c.fill },
      Statistic: { titleFontSize: 13, contentFontSize: 26 },
      Typography: { titleMarginBottom: 0, titleMarginTop: 0 },
      Tabs: { inkBarColor: c.fg, itemSelectedColor: c.fg, itemHoverColor: c.fg },
      Switch: { colorPrimary: c.ok, colorPrimaryHover: c.ok },
      Checkbox: { colorPrimary: c.accent },
      Dropdown: { borderRadiusLG: 12 },
    },
  };
};
