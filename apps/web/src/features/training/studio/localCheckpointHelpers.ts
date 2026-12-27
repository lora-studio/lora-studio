import type { BaseModelOption, IndexedModelInfo, TrainingPreflightResponse } from "@/lib/api";
import { isIndexedModelCompatibleWithModality } from "./trainingConfigHelpers";

const WEIGHT_EXTENSIONS = [".safetensors", ".ckpt", ".pt", ".bin"] as const;

const GENERIC_MODEL_TOKENS = new Set([
  "base",
  "model",
  "models",
  "diffusion",
  "stable",
  "image",
  "video",
  "diffusers",
  "fp16",
  "fp8",
  "bf16",
  "early",
  "release",
  "community",
  "checkpoints",
  "checkpoint",
]);

export function formatBytesGb(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function formatIndexedLabel(m: IndexedModelInfo): string {
  const arch =
    m.architecture && m.architecture !== "unknown" ? m.architecture.toUpperCase() : "MODEL";
  const prec = m.precision && m.precision !== "unknown" ? ` · ${m.precision.toUpperCase()}` : "";
  return `${m.filename} (${arch}${prec} · ${formatBytesGb(m.size_bytes)})`;
}

export function isHfCachePath(localPath: string): boolean {
  const lower = localPath.toLowerCase();
  return lower.includes("huggingface") || lower.includes("models--");
}

export function isWeightFilePath(rawPath: string): boolean {
  const lower = rawPath.trim().toLowerCase();
  return WEIGHT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function normalizeComparablePath(rawPath: string): string {
  return rawPath.trim().replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
}

export function formatCompactPath(fullPath: string, maxLen = 72): string {
  const trimmed = fullPath.trim();
  if (trimmed.length <= maxLen) return trimmed;

  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 4) return trimmed;

  const prefix = trimmed.startsWith("/") ? `/${parts[0]}` : `${parts[0]}${sep}${parts[1]}`;
  const tail = parts.slice(-2).join(sep);
  const compact = `${prefix}${sep}...${sep}${tail}`;
  return compact.length < trimmed.length ? compact : trimmed;
}

function normalizeModelText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.(safetensors|ckpt|pt|bin)$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function isStrongModelMatch(model: IndexedModelInfo, baseModel?: BaseModelOption): boolean {
  if (!baseModel) return false;

  if (
    model.hf_repo &&
    baseModel.hf_repo &&
    model.hf_repo.trim().toLowerCase() === baseModel.hf_repo.trim().toLowerCase()
  ) {
    return true;
  }

  const normalizedName = normalizeModelText(model.filename);
  if (!normalizedName) return false;
  const compactName = normalizedName.replaceAll(" ", "");
  const paddedName = ` ${normalizedName} `;
  const id = baseModel.id.toLowerCase();

  switch (id) {
    case "sdxl":
      return (
        normalizedName.includes("sd xl base") ||
        normalizedName.includes("sdxl base") ||
        normalizedName.includes("stable diffusion xl base")
      );
    case "juggernaut-xl":
      return normalizedName.includes("juggernaut");
    case "pony-v6-xl":
      return normalizedName.includes("pony");
    case "illustrious-xl":
      return normalizedName.includes("illustrious");
    case "realvis-xl":
      return normalizedName.includes("realvis");
    case "flux-dev":
    case "flux-dev-fp8":
      return paddedName.includes(" flux ") && paddedName.includes(" dev ");
    case "flux-schnell":
      return paddedName.includes(" flux ") && normalizedName.includes("schnell");
    case "sd35-medium":
      return (
        (normalizedName.includes("3 5") || compactName.includes("35")) &&
        normalizedName.includes("medium")
      );
    case "sd35-large":
      return (
        (normalizedName.includes("3 5") || compactName.includes("35")) &&
        normalizedName.includes("large")
      );
    case "sd15":
      return (
        normalizedName.includes("v1 5") ||
        compactName.includes("sd15") ||
        normalizedName.includes("sd 1 5")
      );
    default: {
      const repoName = baseModel.hf_repo.includes("/")
        ? baseModel.hf_repo.split("/")[1]
        : baseModel.hf_repo;
      const tokens = new Set(
        `${normalizeModelText(baseModel.id)} ${normalizeModelText(repoName)}`
          .split(" ")
          .filter((t) => t.length >= 4 && !GENERIC_MODEL_TOKENS.has(t)),
      );
      if (tokens.size === 0) return false;
      for (const token of tokens) {
        if (normalizedName.includes(token)) return true;
      }
      return false;
    }
  }
}

export function splitMatchingIndexedModels(
  indexedModels: IndexedModelInfo[],
  modality: "image" | "video",
  selectedBaseModel?: BaseModelOption,
): { compatible: IndexedModelInfo[]; fallbackUnknown: IndexedModelInfo[] } {
  const targetArch = selectedBaseModel?.arch;
  const compatible: IndexedModelInfo[] = [];
  const fallbackUnknown: IndexedModelInfo[] = [];

  for (const model of indexedModels) {
    if (!isIndexedModelCompatibleWithModality(model.architecture, modality)) continue;
    if (model.architecture === "unknown") {
      fallbackUnknown.push(model);
      continue;
    }
    const matchesArch =
      !targetArch ||
      model.architecture === targetArch ||
      (targetArch === "wan21" && model.architecture === "wan");
    if (matchesArch) {
      compatible.push(model);
    }
  }

  compatible.sort((a, b) => {
    const aStrong = isStrongModelMatch(a, selectedBaseModel) ? 1 : 0;
    const bStrong = isStrongModelMatch(b, selectedBaseModel) ? 1 : 0;
    if (aStrong !== bStrong) return bStrong - aStrong;

    const aPrimary = a.format === "diffusers" || a.component === "checkpoint" ? 1 : 0;
    const bPrimary = b.format === "diffusers" || b.component === "checkpoint" ? 1 : 0;
    if (aPrimary !== bPrimary) return bPrimary - aPrimary;

    return b.size_bytes - a.size_bytes;
  });

  fallbackUnknown.sort((a, b) => b.size_bytes - a.size_bytes);

  return { compatible, fallbackUnknown };
}

export function isPreflightCurrentForBaseModel(
  preflight: TrainingPreflightResponse | null | undefined,
  selectedBaseModel: BaseModelOption | undefined,
  customModelPath: string | null | undefined,
): boolean {
  if (!preflight || !selectedBaseModel) return false;
  if (customModelPath?.trim()) return true;
  return preflight.model_status.hf_repo.toLowerCase() === selectedBaseModel.hf_repo.toLowerCase();
}
