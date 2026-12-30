export type PromoFormat = "landscape" | "portrait" | "square";

export const PROMO_FPS = 60;

export const PROMO_THEME = {
  bg: "#07090f",
  bgDeep: "#040508",
  surface: "rgba(15, 20, 32, 0.78)",
  border: "rgba(255, 255, 255, 0.12)",
  borderBright: "rgba(16, 185, 129, 0.42)",
  text: "#f8fafc",
  textMuted: "#94a3b8",
  emerald: "#10b981",
  emeraldLight: "#34d399",
  indigo: "#6366f1",
  sky: "#38bdf8",
  amber: "#f59e0b",
  fontFamily:
    '"Geist Variable", "Geist", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
} as const;

export interface FormatLayout {
  width: number;
  height: number;
  windowWidth: number;
  windowHeight: number;
  windowOffsetY: number;
  maxZoom: number;
  captionPlacement: "overlay" | "header";
  paddingX: number;
}

export const FORMAT_LAYOUTS: Record<PromoFormat, FormatLayout> = {
  landscape: {
    width: 1920,
    height: 1080,
    windowWidth: 1620,
    windowHeight: 900,
    windowOffsetY: 36,
    maxZoom: 1.72,
    captionPlacement: "overlay",
    paddingX: 72,
  },
  portrait: {
    width: 1080,
    height: 1350,
    windowWidth: 968,
    windowHeight: 605,
    windowOffsetY: 120,
    maxZoom: 1.58,
    captionPlacement: "header",
    paddingX: 56,
  },
  square: {
    width: 1080,
    height: 1080,
    windowWidth: 968,
    windowHeight: 605,
    windowOffsetY: 96,
    maxZoom: 1.58,
    captionPlacement: "header",
    paddingX: 56,
  },
};

export const SCENE_DURATIONS_FRAMES = {
  intro: 105, // 1.75s
  projectsHub: 155, // 2.58s
  datasetGallery: 190, // 3.17s
  beforeAfter: 255, // 4.25s
  prepareBuckets: 175, // 2.92s
  trainingLive: 270, // 4.50s
  outro: 130, // 2.17s
} as const;

export const TOTAL_PROMO_FRAMES =
  SCENE_DURATIONS_FRAMES.intro +
  SCENE_DURATIONS_FRAMES.projectsHub +
  SCENE_DURATIONS_FRAMES.datasetGallery +
  SCENE_DURATIONS_FRAMES.beforeAfter +
  SCENE_DURATIONS_FRAMES.prepareBuckets +
  SCENE_DURATIONS_FRAMES.trainingLive +
  SCENE_DURATIONS_FRAMES.outro;
