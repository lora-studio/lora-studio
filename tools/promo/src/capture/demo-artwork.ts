import fs from "node:fs";
import path from "node:path";

const CUSTOM_ASSETS_DIR = path.resolve(import.meta.dirname, "../../assets/custom");

interface Palette {
  bg1: string;
  bg2: string;
  accent1: string;
  accent2: string;
  rim: string;
  label: string;
}

const ITEM_PALETTES: Record<string, Palette> = {
  "item-01": {
    bg1: "#0f172a",
    bg2: "#312e81",
    accent1: "#f59e0b",
    accent2: "#10b981",
    rim: "#fde68a",
    label: "Editorial Studio 01",
  },
  "item-02": {
    bg1: "#111827",
    bg2: "#064e3b",
    accent1: "#34d399",
    accent2: "#38bdf8",
    rim: "#a7f3d0",
    label: "Neon Portrait 02",
  },
  "item-03": {
    bg1: "#1e1b4b",
    bg2: "#701a75",
    accent1: "#f472b6",
    accent2: "#fb923c",
    rim: "#fbcfe8",
    label: "Rim Light 03",
  },
  "item-04": {
    bg1: "#171717",
    bg2: "#451a03",
    accent1: "#fbbf24",
    accent2: "#ea580c",
    rim: "#fef3c7",
    label: "Golden Hour 04",
  },
  "item-05": {
    bg1: "#0c4a6e",
    bg2: "#0f172a",
    accent1: "#38bdf8",
    accent2: "#818cf8",
    rim: "#bae6fd",
    label: "Cool Studio 05",
  },
  "item-06": {
    bg1: "#14532d",
    bg2: "#09090b",
    accent1: "#4ade80",
    accent2: "#facc15",
    rim: "#dcfce7",
    label: "Botanical 06",
  },
  "item-07": {
    bg1: "#3b0764",
    bg2: "#09090b",
    accent1: "#c084fc",
    accent2: "#38bdf8",
    rim: "#e9d5ff",
    label: "Ultraviolet 07",
  },
  "item-08": {
    bg1: "#4c0519",
    bg2: "#18181b",
    accent1: "#fb7185",
    accent2: "#fbbf24",
    rim: "#ffe4e6",
    label: "Crimson Key 08",
  },
  "item-09": {
    bg1: "#1e293b",
    bg2: "#334155",
    accent1: "#94a3b8",
    accent2: "#e2e8f0",
    rim: "#f8fafc",
    label: "Silver Gelatin 09",
  },
  "item-10": {
    bg1: "#042f2e",
    bg2: "#134e4a",
    accent1: "#2dd4bf",
    accent2: "#818cf8",
    rim: "#ccfbf1",
    label: "Teal Cinema 10",
  },
  "item-11": {
    bg1: "#2e1065",
    bg2: "#1e293b",
    accent1: "#a78bfa",
    accent2: "#f472b6",
    rim: "#ddd6fe",
    label: "Soft Prism 11",
  },
  "item-12": {
    bg1: "#1c1917",
    bg2: "#292524",
    accent1: "#f97316",
    accent2: "#fde047",
    rim: "#fed7aa",
    label: "Warm Noir 12",
  },
};

function tryReadCustomOverride(filename: string): { contentType: string; body: Buffer } | null {
  const candidates = [
    { file: `${filename}.png`, type: "image/png" },
    { file: `${filename}.jpg`, type: "image/jpeg" },
    { file: `${filename}.webp`, type: "image/webp" },
  ];
  for (const c of candidates) {
    const full = path.join(CUSTOM_ASSETS_DIR, c.file);
    if (fs.existsSync(full)) {
      return { contentType: c.type, body: fs.readFileSync(full) };
    }
  }
  return null;
}

function buildEditorialSvg(
  palette: Palette,
  width: number,
  height: number,
  options: { isOriginal?: boolean; badge?: string; stepProgress?: number } = {},
): string {
  const cx = Math.round(width * 0.5);
  const cy = Math.round(height * 0.44);
  const headR = Math.round(Math.min(width, height) * 0.145);
  const shoulderW = Math.round(Math.min(width, height) * 0.46);
  const shoulderY = cy + Math.round(headR * 1.15);
  const blurFilter = options.isOriginal
    ? `<filter id="soft" x="-10%" y="-10%" width="120%" height="120%">
         <feGaussianBlur stdDeviation="5.5" />
         <feColorMatrix type="saturate" values="0.45" />
       </filter>`
    : options.stepProgress !== undefined && options.stepProgress < 1
      ? `<filter id="soft" x="-10%" y="-10%" width="120%" height="120%">
           <feGaussianBlur stdDeviation="${((1 - options.stepProgress) * 14).toFixed(1)}" />
           <feColorMatrix type="saturate" values="${(0.3 + options.stepProgress * 0.8).toFixed(2)}" />
         </filter>`
      : "";

  const groupFilter = blurFilter ? `filter="url(#soft)"` : "";
  const badgeText = options.badge ?? (options.isOriginal ? "RAW 512px" : "ENHANCED 1024px");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg1}" />
      <stop offset="100%" stop-color="${palette.bg2}" />
    </linearGradient>
    <radialGradient id="glow1" cx="0.28" cy="0.24" r="0.65">
      <stop offset="0%" stop-color="${palette.accent1}" stop-opacity="${options.isOriginal ? "0.28" : "0.55"}" />
      <stop offset="100%" stop-color="${palette.accent1}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glow2" cx="0.78" cy="0.74" r="0.62">
      <stop offset="0%" stop-color="${palette.accent2}" stop-opacity="${options.isOriginal ? "0.2" : "0.48"}" />
      <stop offset="100%" stop-color="${palette.accent2}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="subject" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.rim}" stop-opacity="0.96" />
      <stop offset="55%" stop-color="${palette.accent1}" stop-opacity="0.78" />
      <stop offset="100%" stop-color="${palette.bg1}" stop-opacity="0.98" />
    </linearGradient>
    <linearGradient id="suit" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1f2937" />
      <stop offset="100%" stop-color="#09090b" />
    </linearGradient>
    ${blurFilter}
  </defs>

  <g ${groupFilter}>
    <rect width="${width}" height="${height}" fill="url(#bg)" />
    <rect width="${width}" height="${height}" fill="url(#glow1)" />
    <rect width="${width}" height="${height}" fill="url(#glow2)" />

    <circle cx="${Math.round(width * 0.2)}" cy="${Math.round(height * 0.22)}" r="${Math.round(headR * 1.9)}" fill="none" stroke="${palette.rim}" stroke-opacity="0.16" stroke-width="2" />
    <circle cx="${Math.round(width * 0.8)}" cy="${Math.round(height * 0.72)}" r="${Math.round(headR * 2.2)}" fill="none" stroke="${palette.accent2}" stroke-opacity="0.18" stroke-width="2" />
    <path d="M0 ${Math.round(height * 0.74)} Q ${cx} ${Math.round(height * 0.6)} ${width} ${Math.round(height * 0.78)} L${width} ${height} L0 ${height} Z" fill="#000" fill-opacity="0.24" />

    <!-- Editorial portrait silhouette with sculpted studio key/rim lighting -->
    <ellipse cx="${cx}" cy="${cy}" rx="${Math.round(headR * 1.15)}" ry="${Math.round(headR * 1.25)}" fill="${palette.accent1}" fill-opacity="0.22" />
    <path d="M${cx - shoulderW} ${height} C${cx - shoulderW} ${shoulderY + 20}, ${cx - headR * 1.1} ${shoulderY}, ${cx} ${shoulderY} C${cx + headR * 1.1} ${shoulderY}, ${cx + shoulderW} ${shoulderY + 20}, ${cx + shoulderW} ${height} Z" fill="url(#suit)" stroke="${palette.rim}" stroke-opacity="${options.isOriginal ? "0.18" : "0.52"}" stroke-width="2.5" />
    <rect x="${cx - Math.round(headR * 0.26)}" y="${cy + Math.round(headR * 0.75)}" width="${Math.round(headR * 0.52)}" height="${Math.round(headR * 0.65)}" rx="18" fill="url(#subject)" />
    <ellipse cx="${cx}" cy="${cy}" rx="${Math.round(headR * 0.84)}" ry="${headR}" fill="url(#subject)" stroke="${palette.rim}" stroke-opacity="${options.isOriginal ? "0.2" : "0.65"}" stroke-width="2" />
    <path d="M${cx - Math.round(headR * 0.82)} ${cy - Math.round(headR * 0.12)} C${cx - Math.round(headR * 0.9)} ${cy - Math.round(headR * 1.1)}, ${cx + Math.round(headR * 0.95)} ${cy - Math.round(headR * 1.1)}, ${cx + Math.round(headR * 0.86)} ${cy - Math.round(headR * 0.16)} C${cx + Math.round(headR * 0.48)} ${cy - Math.round(headR * 0.65)}, ${cx - Math.round(headR * 0.36)} ${cy - Math.round(headR * 0.6)}, ${cx - Math.round(headR * 0.82)} ${cy - Math.round(headR * 0.12)} Z" fill="#09090b" fill-opacity="0.88" />
    ${
      options.isOriginal
        ? ""
        : `<path d="M${cx - Math.round(headR * 0.76)} ${cy - Math.round(headR * 0.1)} C${cx - Math.round(headR * 0.65)} ${cy + Math.round(headR * 0.65)}, ${cx - Math.round(headR * 0.1)} ${cy + Math.round(headR * 0.95)}, ${cx} ${cy + Math.round(headR * 0.98)}" fill="none" stroke="${palette.rim}" stroke-opacity="0.85" stroke-width="4" stroke-linecap="round" />
           <g stroke="${palette.rim}" stroke-opacity="0.32" stroke-width="1.2">
             <line x1="56" y1="56" x2="104" y2="56" />
             <line x1="56" y1="56" x2="56" y2="104" />
             <line x1="${width - 56}" y1="${height - 56}" x2="${width - 104}" y2="${height - 56}" />
             <line x1="${width - 56}" y1="${height - 56}" x2="${width - 56}" y2="${height - 104}" />
           </g>`
    }
  </g>

  ${
    options.isOriginal
      ? `<rect width="${width}" height="${height}" fill="#09090b" fill-opacity="0.18" />`
      : ""
  }

  <rect x="44" y="${height - 96}" width="268" height="44" rx="22" fill="#09090b" fill-opacity="0.58" stroke="#ffffff" stroke-opacity="0.18" />
  <circle cx="72" cy="${height - 74}" r="6" fill="${options.isOriginal ? "#94a3b8" : palette.accent2}" />
  <text x="90" y="${height - 68}" fill="#f8fafc" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="600" letter-spacing="0.06em">${badgeText}</text>
</svg>`;
}

export function getDatasetArtwork(
  itemId: string,
  width: number,
  height: number,
  variant: "enhanced" | "original" | "thumb",
): { contentType: string; body: Buffer } {
  const customKey = variant === "original" ? `${itemId}-original` : itemId;
  const override = tryReadCustomOverride(customKey);
  if (override) return override;

  const palette = ITEM_PALETTES[itemId] ?? ITEM_PALETTES["item-01"];
  const w = variant === "thumb" ? Math.round(width / 2) : width;
  const h = variant === "thumb" ? Math.round(height / 2) : height;
  const svg = buildEditorialSvg(palette, w, h, {
    isOriginal: variant === "original",
    badge: variant === "original" ? "BEFORE · 512px" : palette.label.toUpperCase(),
  });
  return { contentType: "image/svg+xml", body: Buffer.from(svg, "utf8") };
}

export function getTrainingSampleArtwork(filename: string): { contentType: string; body: Buffer } {
  const baseName = filename.replace(/\.(png|jpg|jpeg|webp)$/i, "");
  const override = tryReadCustomOverride(baseName);
  if (override) return override;

  const match = /step[_-]?(\d+)/i.exec(filename);
  const step = match ? Number(match[1]) : 250;
  const progress = Math.max(0.15, Math.min(1, step / 1000));
  const palette = ITEM_PALETTES["item-01"];
  const svg = buildEditorialSvg(palette, 768, 768, {
    stepProgress: progress,
    badge: `STEP ${step} · ${Math.round(progress * 100)}%`,
  });
  return { contentType: "image/svg+xml", body: Buffer.from(svg, "utf8") };
}
