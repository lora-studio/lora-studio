import type {
  ActiveTasksResponse,
  AppSettingsResponse,
  AuthSessionResponse,
  BucketDistributionResponse,
  CatalogStatusResponse,
  DatasetAnalyticsResponse,
  DatasetItem,
  DatasetSummary,
  DuplicatesResponse,
  HardwareCapabilitiesResponse,
  HealthResponse,
  RemoteServerConfigResponse,
  SampleImage,
  SystemInfoResponse,
  TagFrequency,
  TrainingEngineStatusResponse,
  TrainingJob,
  TrainingMetricPoint,
  TrainingPreflightResponse,
  TrainingPresetsResponse,
  TrashListResponse,
} from "./types.js";

const NOW_ISO = "2026-12-30T04:30:00.000Z";
export const HERO_PROJECT_ID = "editorial-portrait-flux";
export const HERO_ITEM_ID = "item-01";
export const HERO_JOB_ID = "job-flux-editorial-01";

export const DEMO_HEALTH: HealthResponse = {
  status: "ok",
  version: "1.13.0",
  uptime_seconds: 1842,
  data_dir: "C:/LoRAStudioData",
  auth_required: false,
};

export const DEMO_AUTH_SESSION: AuthSessionResponse = {
  auth_required: false,
  authenticated: true,
  cookie_active: false,
};

export const DEMO_SETTINGS: AppSettingsResponse = {
  hf_token_configured: true,
  hf_token_source: "settings",
  hf_token_preview: "hf_••••••9f2a",
  hf_offline_first: true,
  hf_disable_hub_kernels: true,
  hide_unsupported_options: true,
  model_registry_url: "https://lora-studio.github.io/registry/index.json",
  model_registry_sync_enabled: true,
  hardware_reports_enabled: false,
  hardware_reports_api_url: "https://api.lora-studio.rodio.sh",
  trash_enabled: true,
  trash_retention_days: 30,
};

export const DEMO_REMOTE_CONFIG: RemoteServerConfigResponse = {
  enabled: false,
  url: null,
  name: null,
  token_configured: false,
  token_preview: null,
};

export const DEMO_SYSTEM_INFO: SystemInfoResponse = {
  gpus: [
    {
      index: 0,
      vendor: "nvidia",
      name: "NVIDIA GeForce RTX 4090",
      vram_total_mb: 24564,
      vram_used_mb: 16420,
      vram_free_mb: 8144,
      utilization_pct: 96,
      temperature_c: 64,
      power_watts: 342,
      compute_capability: "8.9",
      supports_bf16: true,
      supports_fp8: true,
      driver_version: "566.14",
      cuda_version: "12.6",
    },
  ],
  gpu_error: null,
  cpu: {
    physical_cores: 16,
    logical_cores: 32,
    usage_pct: 38,
  },
  memory: {
    total_mb: 65536,
    used_mb: 24820,
    available_mb: 40716,
    usage_pct: 37.9,
  },
  environment: {
    os_name: "Windows",
    os_version: "11",
    python_version: "3.14.0",
    is_wsl: false,
    torch_installed: true,
    torch_version: "2.6.0+cu126",
    torch_cuda_available: true,
    torch_rocm_available: false,
    torch_mps_available: false,
    transformers_installed: true,
    bitsandbytes_installed: true,
    mlx_vlm_installed: false,
    spandrel_installed: true,
    onnxruntime_installed: true,
    ai_toolkit_installed: true,
    ai_toolkit_ready: true,
    ai_toolkit_path: "C:/LoRAStudioData/engines/ai-toolkit",
    mflux_installed: false,
    mflux_ready: false,
    ffmpeg_available: true,
  },
  recommended_vram_tier: "24gb_plus",
  timestamp: NOW_ISO,
};

export const DEMO_CAPABILITIES: HardwareCapabilitiesResponse = {
  hardware: {
    gpu_vendor: "nvidia",
    gpu_name: "NVIDIA GeForce RTX 4090",
    vram_total_mb: 24564,
    ram_total_mb: 65536,
    recommended_vram_tier: "24gb_plus",
    has_cuda: true,
    has_rocm: false,
    has_mps: false,
    has_mlx: false,
    supports_bf16: true,
    supports_fp8: true,
    cuda_version: "12.6",
    compute_capability: "8.9",
  },
  hide_unsupported_options: true,
  dataset: {},
  training: {},
};

export const DEMO_ACTIVE_TASKS: ActiveTasksResponse = {
  has_active_tasks: false,
  tasks: [],
};

export const DEMO_TRASH: TrashListResponse = {
  items: [],
  total_count: 0,
  total_size_bytes: 0,
  trash_enabled: true,
  retention_days: 30,
};

export const DEMO_PROJECTS: DatasetSummary[] = [
  {
    id: HERO_PROJECT_ID,
    name: "Editorial Portrait LoRA",
    description:
      "High-contrast studio portraits with sculpted key light, clean skin texture, and cinematic color grading.",
    trigger_word: "ohwx_editorial",
    target_resolution: 1024,
    modality: "image",
    item_count: 12,
    tagged_count: 12,
    excluded_count: 0,
    run_count: 1,
    artifact_count: 1,
    active_run_count: 1,
    pinned: true,
    pinned_at: "2026-12-29T18:00:00.000Z",
    created_at: "2026-12-20T12:00:00.000Z",
    updated_at: "2026-12-30T04:20:00.000Z",
  },
  {
    id: "cyberpunk-arch-sdxl",
    name: "Neo Architecture SDXL",
    description: "Brutalist concrete interiors illuminated by soft warm practical lighting.",
    trigger_word: "neo_arch",
    target_resolution: 1024,
    modality: "image",
    item_count: 34,
    tagged_count: 34,
    excluded_count: 2,
    run_count: 3,
    artifact_count: 2,
    active_run_count: 0,
    pinned: false,
    created_at: "2026-12-10T09:15:00.000Z",
    updated_at: "2026-12-28T21:10:00.000Z",
  },
  {
    id: "cinematic-motion-wan",
    name: "Cinematic Camera Pans",
    description: "Short slow-motion dolly clips curated for Wan 2.1 video LoRA training.",
    trigger_word: "cine_pan",
    target_resolution: 720,
    modality: "video",
    item_count: 18,
    tagged_count: 16,
    excluded_count: 0,
    run_count: 0,
    artifact_count: 0,
    active_run_count: 0,
    pinned: false,
    created_at: "2026-12-24T15:00:00.000Z",
    updated_at: "2026-12-29T11:45:00.000Z",
  },
];

interface ItemSpec {
  id: string;
  filename: string;
  width: number;
  height: number;
  bucket: string;
  loss: number;
  caption: string;
  tags: string[];
  blurScore: number;
  hasOriginal?: boolean;
  isLowRes?: boolean;
  isBlurry?: boolean;
}

const ITEM_SPECS: ItemSpec[] = [
  {
    id: "item-01",
    filename: "editorial_studio_01.png",
    width: 1024,
    height: 1024,
    bucket: "1024x1024",
    loss: 0,
    caption:
      "ohwx_editorial, close-up studio portrait with sculpted amber rim light, crisp eye detail, shallow depth of field, medium format film grain, dark obsidian backdrop",
    tags: ["ohwx_editorial", "studio lighting", "rim light", "close-up", "editorial", "sharp focus"],
    blurScore: 412,
    hasOriginal: true,
  },
  {
    id: "item-02",
    filename: "neon_portrait_02.png",
    width: 896,
    height: 1152,
    bucket: "896x1152",
    loss: 2.1,
    caption:
      "ohwx_editorial, moody vertical portrait washed in emerald and cyan studio gels, clean specular highlights, 85mm lens",
    tags: ["ohwx_editorial", "emerald light", "vertical", "85mm", "studio lighting"],
    blurScore: 368,
  },
  {
    id: "item-03",
    filename: "rim_light_03.png",
    width: 1024,
    height: 1024,
    bucket: "1024x1024",
    loss: 0.4,
    caption:
      "ohwx_editorial, dramatic three-quarter portrait with magenta backlight and subtle atmospheric haze, sharp editorial grading",
    tags: ["ohwx_editorial", "rim light", "dramatic", "three-quarter", "editorial"],
    blurScore: 355,
  },
  {
    id: "item-04",
    filename: "golden_hour_04.png",
    width: 1152,
    height: 896,
    bucket: "1152x896",
    loss: 1.8,
    caption:
      "ohwx_editorial, wide cinematic frame lit by low golden tungsten key light, rich warm shadows, clean skin tones",
    tags: ["ohwx_editorial", "warm light", "cinematic", "horizontal", "editorial"],
    blurScore: 390,
  },
  {
    id: "item-05",
    filename: "cool_studio_05.png",
    width: 896,
    height: 1152,
    bucket: "896x1152",
    loss: 2.4,
    caption:
      "ohwx_editorial, clean high-fashion studio portrait with cool steel-blue fill light and soft gradient backdrop",
    tags: ["ohwx_editorial", "cool tones", "studio lighting", "vertical", "minimal"],
    blurScore: 342,
  },
  {
    id: "item-06",
    filename: "botanical_06.png",
    width: 1024,
    height: 1024,
    bucket: "1024x1024",
    loss: 0,
    caption:
      "ohwx_editorial, natural dappled studio light through foliage, deep emerald shadows, balanced highlight roll-off",
    tags: ["ohwx_editorial", "emerald light", "natural light", "sharp focus"],
    blurScore: 318,
  },
  {
    id: "item-07",
    filename: "ultraviolet_07.png",
    width: 896,
    height: 1152,
    bucket: "896x1152",
    loss: 3.1,
    caption:
      "ohwx_editorial, minimalist profile portrait illuminated by violet rim tube and cyan ambient fill",
    tags: ["ohwx_editorial", "rim light", "dramatic", "vertical"],
    blurScore: 298,
  },
  {
    id: "item-08",
    filename: "crimson_key_08.png",
    width: 1024,
    height: 1024,
    bucket: "1024x1024",
    loss: 0.9,
    caption:
      "ohwx_editorial, bold crimson directional key light against matte charcoal canvas, crisp editorial styling",
    tags: ["ohwx_editorial", "studio lighting", "dramatic", "sharp focus"],
    blurScore: 374,
  },
  {
    id: "item-09",
    filename: "silver_gelatin_09.png",
    width: 1152,
    height: 896,
    bucket: "1152x896",
    loss: 1.5,
    caption:
      "ohwx_editorial, monochrome high-contrast portrait with sculpted cheekbones and fine analog grain texture",
    tags: ["ohwx_editorial", "monochrome", "minimal", "horizontal"],
    blurScore: 405,
  },
  {
    id: "item-10",
    filename: "teal_cinema_10.png",
    width: 1024,
    height: 1024,
    bucket: "1024x1024",
    loss: 0.2,
    caption:
      "ohwx_editorial, teal-and-indigo color graded studio frame, crisp focus on subject, subtle lens falloff",
    tags: ["ohwx_editorial", "cool tones", "cinematic", "editorial"],
    blurScore: 361,
  },
  {
    id: "item-11",
    filename: "soft_prism_11.png",
    width: 768,
    height: 1024,
    bucket: "896x1152",
    loss: 13.4,
    caption:
      "ohwx_editorial, soft prismatic studio flare, dreamy pastel highlight transition, candidate for upscaling",
    tags: ["ohwx_editorial", "vertical", "soft light"],
    blurScore: 145,
    isLowRes: true,
  },
  {
    id: "item-12",
    filename: "warm_noir_12.png",
    width: 1024,
    height: 1024,
    bucket: "1024x1024",
    loss: 0,
    caption:
      "ohwx_editorial, low-key warm tungsten portrait with rich shadow depth and refined magazine composition",
    tags: ["ohwx_editorial", "warm light", "dramatic", "sharp focus"],
    blurScore: 329,
  },
];

export const DEMO_ITEMS: DatasetItem[] = ITEM_SPECS.map((spec, idx) => ({
  id: spec.id,
  dataset_id: HERO_PROJECT_ID,
  source_path: `C:/LoRAStudioData/datasets/${HERO_PROJECT_ID}/${spec.filename}`,
  original_path: spec.hasOriginal
    ? `C:/LoRAStudioData/datasets/${HERO_PROJECT_ID}/.originals/${spec.filename}`
    : null,
  has_original_backup: Boolean(spec.hasOriginal),
  filename: spec.filename,
  width: spec.width,
  height: spec.height,
  effective_width: spec.width,
  effective_height: spec.height,
  aspect_ratio: Number((spec.width / spec.height).toFixed(3)),
  bucket_label: spec.bucket,
  caption: spec.caption,
  include_trigger: true,
  tags: spec.tags,
  crop: null,
  has_thumb: true,
  thumb_url: `/api/datasets/${HERO_PROJECT_ID}/items/${spec.id}/thumb`,
  image_url: `/api/datasets/${HERO_PROJECT_ID}/items/${spec.id}/image`,
  original_url: spec.hasOriginal
    ? `/api/datasets/${HERO_PROJECT_ID}/items/${spec.id}/original`
    : null,
  media_type: "image",
  is_trimmed: false,
  has_sprite: false,
  status: "tagged",
  file_size: 1_450_000 + idx * 85_000,
  crop_loss_pct: spec.loss,
  is_low_res: Boolean(spec.isLowRes),
  blur_score: spec.blurScore,
  is_blurry: Boolean(spec.isBlurry),
  dhash: `a1b2c3d4e5f600${String(idx).padStart(2, "0")}`,
  sha256: `sha256-demo-${spec.id}`,
  created_at: NOW_ISO,
}));

export const DEMO_TAGS: TagFrequency[] = [
  { tag: "ohwx_editorial", count: 12, percentage: 100 },
  { tag: "studio lighting", count: 6, percentage: 50 },
  { tag: "editorial", count: 5, percentage: 41.7 },
  { tag: "dramatic", count: 4, percentage: 33.3 },
  { tag: "vertical", count: 4, percentage: 33.3 },
  { tag: "sharp focus", count: 4, percentage: 33.3 },
  { tag: "rim light", count: 3, percentage: 25 },
  { tag: "cinematic", count: 2, percentage: 16.7 },
];

export const DEMO_BUCKETS: BucketDistributionResponse = {
  target_resolution: 1024,
  total_items: DEMO_ITEMS.length,
  high_crop_loss_count: 1,
  buckets: [
    {
      label: "1024x1024",
      width: 1024,
      height: 1024,
      aspect_ratio: 1,
      count: 6,
      avg_crop_loss_pct: 0.3,
    },
    {
      label: "896x1152",
      width: 896,
      height: 1152,
      aspect_ratio: 0.778,
      count: 4,
      avg_crop_loss_pct: 5.5,
    },
    {
      label: "1152x896",
      width: 1152,
      height: 896,
      aspect_ratio: 1.286,
      count: 2,
      avg_crop_loss_pct: 1.7,
    },
  ],
  assignments: DEMO_ITEMS.map((item) => ({
    item_id: item.id,
    filename: item.filename,
    bucket_label: item.bucket_label,
    bucket_width: item.width,
    bucket_height: item.height,
    crop_loss_pct: item.crop_loss_pct,
  })),
};

export const DEMO_ANALYTICS: DatasetAnalyticsResponse = {
  dataset_id: HERO_PROJECT_ID,
  modality: "image",
  total_items: DEMO_ITEMS.length,
  active_items: DEMO_ITEMS.length,
  excluded_items: 0,
  blur_threshold: 85,
  blurry_count: 0,
  blurry_item_ids: [],
  high_crop_loss_count: 1,
  duplicate_groups_count: 1,
  duplicate_items_count: 2,
  orientations: [
    { label: "square", count: 6, percentage: 50 },
    { label: "portrait", count: 4, percentage: 33.3 },
    { label: "landscape", count: 2, percentage: 16.7 },
  ],
  framings: [
    { label: "close_up", count: 4, percentage: 33.3 },
    { label: "portrait", count: 6, percentage: 50 },
    { label: "upper_body", count: 2, percentage: 16.7 },
  ],
  captions: {
    captioned_count: 12,
    uncaptioned_count: 0,
    trigger_disabled_count: 0,
    filler_phrase_count: 0,
    over_clip_limit_count: 0,
    avg_words: 19.4,
    min_words: 14,
    max_words: 24,
    avg_clip_tokens: 28,
  },
  resolution: {
    target_resolution: 1024,
    low_res_threshold: 768,
    low_res_count: 1,
    min_short_side: 768,
    median_short_side: 1024,
    max_short_side: 1152,
    low_res_item_ids: ["item-11"],
  },
  video: null,
  warnings: [
    {
      code: "low_res_items",
      severity: "warning",
      title: "1 image below target resolution",
      detail: "Upscale soft_prism_11.png to match the 1024px training target.",
      count: 1,
    },
  ],
};

export const DEMO_DUPLICATES: DuplicatesResponse = {
  threshold: 8,
  total_groups: 1,
  total_duplicate_items: 2,
  groups: [
    {
      group_id: "dup-1",
      match_type: "similar",
      recommended_keep_id: "item-01",
      items: [
        {
          item_id: "item-01",
          filename: "editorial_studio_01.png",
          width: 1024,
          height: 1024,
          blur_score: 412,
          file_size: 1_450_000,
          status: "tagged",
          thumb_url: `/api/datasets/${HERO_PROJECT_ID}/items/item-01/thumb`,
          distance: 0,
          is_exact: false,
        },
        {
          item_id: "item-03",
          filename: "rim_light_03.png",
          width: 1024,
          height: 1024,
          blur_score: 355,
          file_size: 1_620_000,
          status: "tagged",
          thumb_url: `/api/datasets/${HERO_PROJECT_ID}/items/item-03/thumb`,
          distance: 5,
          is_exact: false,
        },
      ],
    },
  ],
};

const ENGINE_HEALTH = {
  engine: "ai-toolkit" as const,
  installed: true,
  ready: true,
  is_managed: true,
  engine_path: "C:/LoRAStudioData/engines/ai-toolkit",
  python_path: "C:/LoRAStudioData/engines/ai-toolkit/.venv/Scripts/python.exe",
  uses_dedicated_venv: true,
  git_commit: "a4b8f12",
  git_available: true,
  uv_available: true,
  torch_installed: true,
  torch_version: "2.6.0+cu126",
  torch_cuda_available: true,
  torch_rocm_available: false,
  diffusers_installed: true,
  transformers_installed: true,
  peft_installed: true,
  accelerate_installed: true,
  bitsandbytes_installed: true,
  missing_packages: [],
};

export const DEMO_ENGINE_STATUS: TrainingEngineStatusResponse = {
  health: ENGINE_HEALTH,
  install: {
    status: "ready",
    stage: "ready",
    progress: 100,
    message: "Engine ready",
    error: null,
  },
};

export const DEMO_CATALOG_STATUS: CatalogStatusResponse = {
  schema_version: 1,
  registry_url: "https://lora-studio.github.io/registry/index.json",
  sync_enabled: true,
  bundled_count: 14,
  remote_count: 0,
  custom_count: 0,
  total_count: 14,
  remote_presets_count: 0,
  custom_presets_count: 0,
  total_presets_count: 0,
  custom_dir: "C:/LoRAStudioData/catalog/custom",
  custom_packs: [],
};

export const DEMO_TRAINING_PRESETS: TrainingPresetsResponse = {
  gpu_vendor: "nvidia",
  detected_gpu: "NVIDIA GeForce RTX 4090",
  detected_vram_mb: 24564,
  recommended_tier: "24gb_plus",
  supports_bf16: true,
  supports_fp8: true,
  ai_toolkit_installed: true,
  ai_toolkit_path: "C:/LoRAStudioData/engines/ai-toolkit",
  engine_health: ENGINE_HEALTH,
  models: [
    {
      schema_version: 1,
      id: "flux-dev",
      name: "FLUX.1 [dev]",
      hf_repo: "black-forest-labs/FLUX.1-dev",
      arch: "flux",
      modality: "image",
      group: "flux",
      domain: "photorealism",
      memory_class: "heavy",
      supports_in_training_sampling: true,
      default_quantize: true,
      recommended_captioner: "vlm",
      captioner_hint: "Detailed natural language prompts recommended",
      min_vram_gb: 12,
      min_ram_gb: 16,
      approx_size_gb: 23.8,
      gated: true,
      default_steps: 1000,
      default_lr: 0.0001,
      default_resolution: [1024],
      description: "Rectified flow transformer tuned for photorealistic portraits and typography.",
    },
  ],
  presets: [],
  community_presets: [],
};

export const DEMO_PREFLIGHT: TrainingPreflightResponse = {
  can_start: true,
  model_status: {
    hf_repo: "black-forest-labs/FLUX.1-dev",
    cached_locally: true,
    gated: true,
    hf_token_configured: true,
    approx_size_gb: 23.8,
  },
  active_dataset_images: 12,
  captioned_dataset_images: 12,
  free_disk_gb: 284,
  checks: [
    {
      id: "engine",
      status: "ok",
      title: "Training engine ready",
      detail: "ai-toolkit isolated venv verified with CUDA 12.6",
    },
    {
      id: "dataset",
      status: "ok",
      title: "Dataset ready",
      detail: "12 active images, 12 captioned",
    },
  ],
};

function generateLossValue(step: number): number {
  const t = Math.min(1, step / 1000);
  const decay = 0.34 * Math.exp(-3.1 * t) + 0.036;
  const ripple = Math.sin(step * 0.045) * 0.011 + Math.cos(step * 0.09) * 0.006;
  return Number(Math.max(0.031, decay + ripple).toFixed(4));
}

function buildMetrics(upToStep: number, stepInc = 25): TrainingMetricPoint[] {
  const points: TrainingMetricPoint[] = [];
  for (let s = 25; s <= upToStep; s += stepInc) {
    points.push({
      step: s,
      loss: generateLossValue(s),
      learning_rate: 0.0001,
      steps_per_sec: 1.85,
      timestamp: NOW_ISO,
    });
  }
  return points;
}

function makeSample(step: number): SampleImage {
  const filename = `step_${String(step).padStart(6, "0")}.png`;
  return {
    filename,
    step,
    url: `/api/training/jobs/${HERO_JOB_ID}/samples/${filename}`,
    media_type: "image",
    created_at: NOW_ISO,
  };
}

export function buildTrainingJob(options: { final?: boolean } = {}): TrainingJob {
  const isFinal = Boolean(options.final);
  const currentStep = isFinal ? 950 : 200;
  const metrics = buildMetrics(currentStep, 25);
  const samples = isFinal
    ? [makeSample(250), makeSample(500), makeSample(750), makeSample(950)]
    : [makeSample(250)];

  return {
    id: HERO_JOB_ID,
    dataset_id: HERO_PROJECT_ID,
    name: "Editorial Portrait · FLUX v1",
    engine: "ai-toolkit",
    base_model: "flux-dev",
    status: "running",
    config: {
      dataset_id: HERO_PROJECT_ID,
      name: "Editorial Portrait · FLUX v1",
      base_model: "flux-dev",
      trigger_word: "ohwx_editorial",
      lora_rank: 16,
      lora_alpha: 16,
      steps: 1000,
      learning_rate: 0.0001,
      batch_size: 1,
      gradient_accumulation: 1,
      resolution: [1024],
      optimizer: "adamw8bit",
      dtype: "bf16",
      quantize: true,
      low_vram: false,
      gradient_checkpointing: true,
      cache_text_embeddings: true,
      preview_mode: "during",
      sample_every: 250,
      save_every: 250,
      sample_prompts: ["ohwx_editorial, close-up studio portrait with sculpted rim light"],
      seed: 42,
      video_num_frames: 49,
      video_fps: 16,
      shrink_video_to_frames: true,
      video_cache_latents: true,
      sample_num_frames: 41,
      sample_fps: 16,
      engine: "ai-toolkit",
      dry_run: false,
    },
    yaml_config: "job: extension\nconfig:\n  name: editorial_portrait_flux_v1\n  steps: 1000\n",
    work_dir: "C:/LoRAStudioData/jobs/job-flux-editorial-01",
    current_step: currentStep,
    total_steps: 1000,
    last_loss: metrics[metrics.length - 1]?.loss ?? 0.25,
    steps_per_sec: 1.85,
    eta_seconds: Math.round((1000 - currentStep) / 1.85),
    peak_vram_mb: 16420,
    peak_ram_mb: 24820,
    phase: "training",
    has_artifact: false,
    has_log: true,
    metrics,
    samples,
    checkpoints: isFinal
      ? [
          {
            id: "cp-500",
            filename: "editorial_flux_step_000500.safetensors",
            step: 500,
            size_bytes: 176_000_000,
            is_final: false,
            created_at: NOW_ISO,
            download_url: `/api/training/jobs/${HERO_JOB_ID}/checkpoints/cp-500/download`,
          },
          {
            id: "cp-750",
            filename: "editorial_flux_step_000750.safetensors",
            step: 750,
            size_bytes: 176_000_000,
            is_final: false,
            created_at: NOW_ISO,
            download_url: `/api/training/jobs/${HERO_JOB_ID}/checkpoints/cp-750/download`,
          },
        ]
      : [],
    created_at: NOW_ISO,
    started_at: NOW_ISO,
  };
}

export const INITIAL_TRAINING_LOGS = [
  "[LoRA Studio] Loaded FLUX.1 [dev] (bf16 + fp8 weights) on NVIDIA GeForce RTX 4090",
  "[LoRA Studio] Cached latents & text embeddings for 12 images (1024px buckets)",
  "step 200/1000 | loss: 0.2284 | lr: 1.00e-4 | 1.85 it/s | VRAM: 16.4 GB",
];

export interface TrainingStreamFrame {
  type: "metric" | "log" | "sample";
  metric?: TrainingMetricPoint;
  sample?: SampleImage;
  line?: string;
  current_step?: number;
  total_steps?: number;
  steps_per_sec?: number;
}

export function buildLiveTrainingStreamFrames(): TrainingStreamFrame[] {
  const frames: TrainingStreamFrame[] = [];
  for (let step = 225; step <= 950; step += 25) {
    const loss = generateLossValue(step);
    frames.push({
      type: "metric",
      current_step: step,
      total_steps: 1000,
      steps_per_sec: Number((1.78 + (step % 100) * 0.002).toFixed(2)),
      metric: {
        step,
        loss,
        learning_rate: 0.0001,
        steps_per_sec: 1.85,
        timestamp: NOW_ISO,
      },
    });
    if (step % 100 === 0 || step === 950) {
      frames.push({
        type: "log",
        line: `step ${step}/1000 | loss: ${loss.toFixed(4)} | lr: 1.00e-4 | 1.85 it/s | VRAM: 16.4 GB`,
      });
    }
    if (step === 500 || step === 750 || step === 950) {
      frames.push({
        type: "sample",
        sample: makeSample(step),
      });
    }
  }
  return frames;
}
