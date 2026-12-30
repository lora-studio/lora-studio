export type PromoFormat = "landscape" | "portrait" | "square";

export const PROMO_FPS = 60;

export const PROMO_THEME = {
  studioTop: "#1A1A1E",
  studioMid: "#141417",
  studioBottom: "#0F0F12",
  introBg: "#09090B",
  windowBg: "#09090B",
  windowChromeBg: "#141417",
  windowBorder: "rgba(255, 255, 255, 0.12)",
  text: "#FAFAFA",
  textSecondary: "#E4E4E7",
  textMuted: "#A1A1AA",
  textDim: "#71717A",
  dash: "#52525B",
  fontSans:
    '"Geist Variable", "Geist", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontMono: '"Geist Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
} as const;

export interface FormatLayout {
  width: number;
  height: number;
  /** Total window frame width (content matches 16:10 capture ratio). */
  windowWidth: number;
  /** Total window frame height including 28px chrome bar. */
  windowHeight: number;
  windowTop: number;
  captionTop: number;
  maxZoom: number;
  captionFontSize: number;
}

export const CHROME_HEIGHT = 28;

export const FORMAT_LAYOUTS: Record<PromoFormat, FormatLayout> = {
  landscape: {
    width: 1920,
    height: 1080,
    // Content area: 1408 x 880 (exact 16:10) | side margin: 256px (13.3% each)
    windowWidth: 1408,
    windowHeight: 880 + CHROME_HEIGHT,
    windowTop: 104,
    captionTop: 46,
    maxZoom: 1.35,
    captionFontSize: 18,
  },
  portrait: {
    width: 1080,
    height: 1350,
    // Content area: 928 x 580 (exact 16:10) | side margin: 76px (7.0% each)
    windowWidth: 928,
    windowHeight: 580 + CHROME_HEIGHT,
    windowTop: 396,
    captionTop: 326,
    maxZoom: 1.35,
    captionFontSize: 22,
  },
  square: {
    width: 1080,
    height: 1080,
    // Content area: 928 x 580 (exact 16:10) | side margin: 76px (7.0% each)
    windowWidth: 928,
    windowHeight: 580 + CHROME_HEIGHT,
    windowTop: 266,
    captionTop: 202,
    maxZoom: 1.35,
    captionFontSize: 21,
  },
};

export const SCENE_DURATIONS_FRAMES = {
  intro: 72, // 1.2s at 60 FPS
  projectsHub: 155, // 2.58s
  datasetGallery: 190, // 3.17s
  beforeAfter: 255, // 4.25s
  prepareBuckets: 175, // 2.92s
  trainingLive: 270, // 4.50s
  outro: 96, // 1.6s
} as const;

export const TOTAL_PROMO_FRAMES =
  SCENE_DURATIONS_FRAMES.intro +
  SCENE_DURATIONS_FRAMES.projectsHub +
  SCENE_DURATIONS_FRAMES.datasetGallery +
  SCENE_DURATIONS_FRAMES.beforeAfter +
  SCENE_DURATIONS_FRAMES.prepareBuckets +
  SCENE_DURATIONS_FRAMES.trainingLive +
  SCENE_DURATIONS_FRAMES.outro;
