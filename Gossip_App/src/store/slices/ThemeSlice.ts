import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface ColorScheme {
  rgbBackground: string;
  rgbText: string;
  rgbAccent: string;
}

export interface ColorStyleItem {
  id: string;
  name: string;
  color: string;
  lightColor: string;
  darkColor: string;
  onLightColor: string;
  onDarkColor: string;
  colors: ColorScheme;
}

export interface ThemeState {
  themeMode: string;
  themeColor: string;
  colors: ColorScheme;
  colorStyle: ColorStyleItem[];
}

export const COLOR_THEMES: ColorStyleItem[] = [
  {
    id: "cyan",
    name: "Glacier Cyan",
    color: "#22D3EE",
    darkColor: "#22D3EE",
    lightColor: "#0E7490",
    onDarkColor: "#061318",
    onLightColor: "#FFFFFF",
    colors: {
      rgbBackground: "165, 243, 252",
      rgbText: "8, 51, 68",
      rgbAccent: "34, 211, 238",
    },
  },
  {
    id: "blue",
    name: "Cobalt Blue",
    color: "#60A5FA",
    darkColor: "#60A5FA",
    lightColor: "#2563EB",
    onDarkColor: "#071324",
    onLightColor: "#FFFFFF",
    colors: {
      rgbBackground: "191, 219, 254",
      rgbText: "23, 37, 84",
      rgbAccent: "96, 165, 250",
    },
  },
  {
    id: "emerald",
    name: "Emerald Mint",
    color: "#34D399",
    darkColor: "#34D399",
    lightColor: "#047857",
    onDarkColor: "#051A12",
    onLightColor: "#FFFFFF",
    colors: {
      rgbBackground: "167, 243, 208",
      rgbText: "6, 78, 59",
      rgbAccent: "52, 211, 153",
    },
  },
  {
    id: "violet",
    name: "Violet Iris",
    color: "#A78BFA",
    darkColor: "#A78BFA",
    lightColor: "#7C3AED",
    onDarkColor: "#120B24",
    onLightColor: "#FFFFFF",
    colors: {
      rgbBackground: "221, 214, 254",
      rgbText: "46, 16, 101",
      rgbAccent: "167, 139, 250",
    },
  },
  {
    id: "rose",
    name: "Rose Coral",
    color: "#FB7185",
    darkColor: "#FB7185",
    lightColor: "#E11D48",
    onDarkColor: "#20080D",
    onLightColor: "#FFFFFF",
    colors: {
      rgbBackground: "254, 205, 211",
      rgbText: "76, 5, 25",
      rgbAccent: "251, 113, 133",
    },
  },
  {
    id: "amber",
    name: "Amber Gold",
    color: "#FBBF24",
    darkColor: "#FBBF24",
    lightColor: "#B45309",
    onDarkColor: "#1C1202",
    onLightColor: "#FFFFFF",
    colors: {
      rgbBackground: "253, 230, 138",
      rgbText: "69, 26, 3",
      rgbAccent: "251, 191, 36",
    },
  },
  {
    id: "graphite",
    name: "Graphite Mono",
    color: "#E4E4E7",
    darkColor: "#E4E4E7",
    lightColor: "#27272A",
    onDarkColor: "#09090B",
    onLightColor: "#FFFFFF",
    colors: {
      rgbBackground: "228, 228, 231",
      rgbText: "24, 24, 27",
      rgbAccent: "161, 161, 170",
    },
  },
];

const LEGACY_COLOR_MAP: Record<string, string> = {
  aqua: "cyan",
  blue: "blue",
  "#01bd2a": "emerald",
  green: "emerald",
  blueviolet: "violet",
  purple: "violet",
  red: "rose",
  hotpink: "rose",
  pink: "rose",
  yellow: "amber",
  grey: "graphite",
  gray: "graphite",
};

export function resolveThemePreset(
  value: string,
  presets: ColorStyleItem[] = COLOR_THEMES,
): ColorStyleItem {
  const normalized = value.trim().toLowerCase();
  const mappedId = LEGACY_COLOR_MAP[normalized] ?? normalized;
  return (
    presets.find(
      (item) =>
        item.id === mappedId ||
        item.darkColor.toLowerCase() === normalized ||
        item.lightColor.toLowerCase() === normalized ||
        item.color.toLowerCase() === normalized,
    ) ?? presets[0]
  );
}

const initialState: ThemeState = {
  themeMode: "black",
  themeColor: COLOR_THEMES[0].color,
  colors: COLOR_THEMES[0].colors,
  colorStyle: COLOR_THEMES,
};

const themeSlice = createSlice({
  name: "theme",
  initialState,
  reducers: {
    setThemeMode: (state, action: PayloadAction<string>) => {
      state.themeMode = action.payload;
    },
    setThemeColor: (state, action: PayloadAction<string>) => {
      const preset = resolveThemePreset(action.payload, state.colorStyle);
      state.themeColor = preset.color;
      state.colors = preset.colors;
    },
    setColors: (state, action: PayloadAction<ColorScheme>) => {
      state.colors = action.payload;
    },
  },
});

export const { setThemeMode, setThemeColor, setColors } = themeSlice.actions;
export default themeSlice.reducer;
