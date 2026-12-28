import type { StorageCategoryId } from "@/lib/api";

export interface StorageCategoryStyle {
  barClass: string;
  dotClass: string;
  description: string;
}

export const STORAGE_CATEGORY_STYLES: Record<StorageCategoryId, StorageCategoryStyle> = {
  image_models: {
    barClass: "bg-cyan-500",
    dotClass: "bg-cyan-500",
    description: "Image LoRA base models (FLUX, SDXL, SD3.5, Qwen)",
  },
  video_models: {
    barClass: "bg-violet-500",
    dotClass: "bg-violet-500",
    description: "Video LoRA base models (Wan, LTX, Hunyuan)",
  },
  helper_models: {
    barClass: "bg-teal-500",
    dotClass: "bg-teal-500",
    description: "Captioning VLMs, taggers, upscalers, and detectors",
  },
  datasets_and_jobs: {
    barClass: "bg-primary",
    dotClass: "bg-primary",
    description: "Uploaded datasets, thumbnails, and training runs",
  },
  backend_and_engines: {
    barClass: "bg-sky-500",
    dotClass: "bg-sky-500",
    description: "Python backend, ML runtime, and training engines",
  },
  caches: {
    barClass: "bg-amber-500",
    dotClass: "bg-amber-500",
    description: "Managed uv/pip package caches and upscale previews",
  },
  other: {
    barClass: "bg-muted-foreground/30",
    dotClass: "bg-muted-foreground/35",
    description: "OS, apps, and other files outside LoRA Studio",
  },
};
