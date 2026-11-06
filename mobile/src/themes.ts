import type { Theme } from "./engine";

export interface Palette {
  bg: string;
  idle: string;
  idleInk: string;
  live: string;
  liveInk: string;
  rail: string;
  railInk: string;
  danger: string;
  onDanger: string;
  sheet: string;
  sheetInk: string;
  line: string;
  muted: string;
  field: string;
  accent: string;
  scrim: string;
  dark: boolean;
}

const ON_DANGER = "#fff7ef";

const WOOD: Palette = {
  bg: "#e7d8bb", idle: "#e2d1af", idleInk: "#7b6646", live: "#f1c26a", liveInk: "#2a1c0c",
  rail: "#2b231b", railInk: "#f3e8d2", danger: "#b8361f", onDanger: ON_DANGER, sheet: "#fbf6ec", sheetInk: "#2b2117",
  line: "#e3d6bd", muted: "#85735a", field: "#ffffff", accent: "#9a5a14", scrim: "rgba(30, 20, 10, 0.45)", dark: false,
};
const DARK: Palette = {
  bg: "#101416", idle: "#161c1f", idleInk: "#6f7d83", live: "#22323a", liveInk: "#f2ede3",
  rail: "#07090a", railInk: "#d9dfe1", danger: "#e0533a", onDanger: ON_DANGER, sheet: "#171d20", sheetInk: "#e7ecee",
  line: "#263035", muted: "#8b989e", field: "#0f1416", accent: "#e8b45d", scrim: "rgba(0, 0, 0, 0.6)", dark: true,
};
const SAKURA: Palette = {
  bg: "#f6e3e6", idle: "#f3dde1", idleInk: "#93626c", live: "#f2a7b6", liveInk: "#3a1720",
  rail: "#3a1f27", railInk: "#fbe9ec", danger: "#b3263b", onDanger: ON_DANGER, sheet: "#fff7f8", sheetInk: "#3a1f27",
  line: "#f0d6db", muted: "#93727a", field: "#ffffff", accent: "#b0405a", scrim: WOOD.scrim, dark: false,
};
const OCEAN: Palette = {
  bg: "#0d2230", idle: "#102a3a", idleInk: "#6d93a8", live: "#1d5b78", liveInk: "#eaf6fb",
  rail: "#061520", railInk: "#cfe6f0", danger: "#f06449", onDanger: ON_DANGER, sheet: "#0f2533", sheetInk: "#e2f0f6",
  line: "#1b3a4c", muted: "#7fa2b4", field: "#0a1c28", accent: "#5cc8e6", scrim: DARK.scrim, dark: true,
};
const CONTRAST: Palette = {
  bg: "#000000", idle: "#000000", idleInk: "#9a9a9a", live: "#ffe500", liveInk: "#000000",
  rail: "#000000", railInk: "#ffffff", danger: "#ff3b30", onDanger: ON_DANGER, sheet: "#000000", sheetInk: "#ffffff",
  line: "#444444", muted: "#bdbdbd", field: "#111111", accent: "#ffe500", scrim: DARK.scrim, dark: true,
};
const LIGHT: Palette = {
  bg: "#f4f5f3", idle: "#eceeeb", idleInk: "#7c837f", live: "#ffffff", liveInk: "#141816",
  rail: "#1b1f1d", railInk: "#eef1ef", danger: "#c7372a", onDanger: ON_DANGER, sheet: "#ffffff", sheetInk: "#1b1f1d",
  line: "#e4e7e4", muted: "#6f7772", field: "#f7f8f7", accent: "#2b6e57", scrim: WOOD.scrim, dark: false,
};

export function paletteFor(theme: Theme, deviceIsDark: boolean): Palette {
  switch (theme) {
    case "wood": return WOOD;
    case "sakura": return SAKURA;
    case "ocean": return OCEAN;
    case "contrast": return CONTRAST;
    case "light": return LIGHT;
    case "dark": return DARK;
    default: return deviceIsDark ? DARK : WOOD;
  }
}

/** A #rrggbb colour at the given opacity. */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export const FONT = {
  ui: "BricolageGrotesque_400Regular",
  uiSemi: "BricolageGrotesque_600SemiBold",
  uiBold: "BricolageGrotesque_800ExtraBold",
  digits: "ChivoMono_700Bold",
  digitsMedium: "ChivoMono_500Medium",
} as const;
