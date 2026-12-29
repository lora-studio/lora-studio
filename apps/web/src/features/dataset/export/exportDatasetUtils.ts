import type { DatasetExportRequest, DatasetItem, DatasetSummary } from "@/lib/api";

export type ExportTarget = "zip" | "folder";
export type ExportFormat = NonNullable<DatasetExportRequest["format"]>;
export type ExportImageFormat = NonNullable<DatasetExportRequest["image_format"]>;

export const FORMAT_OPTIONS: Array<{ value: ExportFormat; label: string; hint: string }> = [
  {
    value: "flat",
    label: "Flat (ai-toolkit / OneTrainer / SimpleTuner)",
    hint: "image.png + image.txt sidecar pairs in the root folder.",
  },
  {
    value: "kohya",
    label: "Kohya_ss ({repeats}_{concept}/)",
    hint: "Places images and .txt captions inside a repeats_concept subfolder.",
  },
  {
    value: "huggingface",
    label: "HuggingFace ImageFolder (metadata.jsonl)",
    hint: "Exports images alongside a metadata.jsonl manifest.",
  },
];

export const IMAGE_FORMAT_OPTIONS: Array<{ value: ExportImageFormat; label: string }> = [
  { value: "original", label: "Original (keep format, re-encode if cropped)" },
  { value: "png", label: "PNG (lossless)" },
  { value: "jpg", label: "JPEG (95% quality)" },
  { value: "webp", label: "WebP (95% quality)" },
];

export const MAX_RES_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "none", label: "Keep original size" },
  { value: "2048", label: "Max 2048px long side" },
  { value: "1536", label: "Max 1536px long side" },
  { value: "1024", label: "Max 1024px long side" },
];

const CYRILLIC_MAP: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  і: "i",
  ї: "yi",
  є: "ye",
  ґ: "g",
};

const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function slugifyPreview(name: string, fallback = "dataset"): string {
  const translit = name
    .trim()
    .split("")
    .map((ch) => {
      const low = ch.toLowerCase();
      if (low in CYRILLIC_MAP) {
        const mapped = CYRILLIC_MAP[low];
        return ch === ch.toUpperCase() && mapped
          ? mapped[0].toUpperCase() + mapped.slice(1)
          : mapped;
      }
      return ch;
    })
    .join("");
  const cleaned = translit
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .replace(/_{2,}/g, "_");
  if (!cleaned) return fallback;
  if (WINDOWS_RESERVED_NAME_RE.test(cleaned.split(".")[0])) {
    return `${cleaned}_export`;
  }
  return cleaned;
}

export function countMatchingExportItems(
  items: DatasetItem[],
  opts: {
    onlySelected: boolean;
    selectedSet: Set<string>;
    includeExcluded: boolean;
    onlyTagged: boolean;
  },
): number {
  let list = items;
  if (opts.onlySelected && opts.selectedSet.size > 0) {
    list = list.filter((it) => opts.selectedSet.has(it.id));
  }
  if (!opts.includeExcluded) {
    list = list.filter((it) => it.status !== "excluded");
  }
  if (opts.onlyTagged) {
    list = list.filter((it) => it.caption.trim() !== "");
  }
  return list.length;
}

export function countCroppedExportItems(items: DatasetItem[], includeExcluded: boolean): number {
  return items.filter((it) => Boolean(it.crop) && (includeExcluded || it.status !== "excluded"))
    .length;
}

export function buildDefaultExportName(
  dataset: DatasetSummary,
  matchingCount: number,
  format: ExportFormat,
  exportDateStr: string,
): string {
  const dsSlug = slugifyPreview(dataset.name, slugifyPreview(dataset.trigger_word, dataset.id));
  const parts = [dsSlug];
  if (dataset.trigger_word.trim()) {
    const trigSlug = slugifyPreview(dataset.trigger_word, "");
    if (trigSlug && !dsSlug.toLowerCase().includes(trigSlug.toLowerCase())) {
      parts.push(trigSlug);
    }
  }
  parts.push(`${matchingCount}img`, format, exportDateStr);
  return parts.join("_");
}

export function resolveExportBaseName(customName: string, defaultName: string): string {
  if (!customName.trim()) return defaultName;
  const raw = customName.trim().replace(/\.zip$/i, "");
  return slugifyPreview(raw, "dataset_export");
}

function slugifyFolderName(name: string, fallback = "dataset", { lowercase = false } = {}): string {
  const translit = name
    .trim()
    .split("")
    .map((ch) => {
      const low = ch.toLowerCase();
      if (low in CYRILLIC_MAP) {
        const mapped = CYRILLIC_MAP[low];
        return ch === ch.toUpperCase() && mapped
          ? mapped[0].toUpperCase() + mapped.slice(1)
          : mapped;
      }
      return ch;
    })
    .join("");
  let cleaned = translit
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  if (cleaned.length > 48) {
    cleaned = cleaned.slice(0, 48).replace(/[._-]+$/, "");
  }
  if (lowercase) cleaned = cleaned.toLowerCase();
  if (!cleaned) return fallback;
  if (WINDOWS_RESERVED_NAME_RE.test(cleaned.split(".")[0])) {
    return `${cleaned}_export`;
  }
  return cleaned;
}

export function buildDefaultFolderName(dataset: DatasetSummary): string {
  const fallback = slugifyFolderName(dataset.trigger_word, dataset.id, { lowercase: true });
  return slugifyFolderName(dataset.name, fallback, { lowercase: true });
}

export function resolveExportFolderName(customName: string, defaultFolderName: string): string {
  if (!customName.trim()) return defaultFolderName;
  const raw = customName.trim().replace(/\.zip$/i, "");
  return slugifyFolderName(raw, "dataset-export");
}

export function joinExportFolderPath(parentDir: string, folderName: string): string {
  const sep = parentDir.includes("\\") ? "\\" : "/";
  const trimmed = parentDir.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return `/${folderName}`;
  return `${trimmed}${sep}${folderName}`;
}

export function buildPreviewLayout({
  dataset,
  format,
  imageFormat,
  includeManifest,
  kohyaRepeats,
  renameSequential,
}: {
  dataset: DatasetSummary;
  format: ExportFormat;
  imageFormat: ExportImageFormat;
  includeManifest: boolean;
  kohyaRepeats: number;
  renameSequential: boolean;
}): string {
  const ext = imageFormat === "original" ? "png" : imageFormat;
  const stem = renameSequential ? "0001" : "photo_01";
  const manifestSuffix = includeManifest ? " + lora_studio_manifest.json" : "";
  if (format === "kohya") {
    const folder = `${Math.max(1, kohyaRepeats)}_${slugifyPreview(dataset.trigger_word || dataset.name, "concept")}`;
    return `${folder}/${stem}.${ext} + ${stem}.txt${manifestSuffix}`;
  }
  if (format === "huggingface") {
    return `${stem}.${ext} + metadata.jsonl${manifestSuffix}`;
  }
  return `${stem}.${ext} + ${stem}.txt${manifestSuffix}`;
}
