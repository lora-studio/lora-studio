import type { ModelChip } from "@/features/dataset/shared/modelOptionHelpers";
import type { DatasetModelOption, HardwareCapabilitiesResponse } from "@/lib/api";

export type DatasetModelTask = DatasetModelOption["tasks"][number];

export interface DatasetToolModelOption {
  value: string;
  name: string;
  label: string;
  chips: ModelChip[];
  group: string;
  description: string;
  engines: readonly string[];
  driver: string | null;
  offline: boolean;
  minVramGb: number;
}

export function mapDatasetModelToOption(model: DatasetModelOption): DatasetToolModelOption {
  const chips: ModelChip[] = (model.chips ?? []).map((chip) => ({
    label: chip.label,
    tone: chip.tone ?? "neutral",
  }));
  const chipSummary = chips.length > 0 ? ` (${chips.map((c) => c.label).join(" · ")})` : "";
  return {
    value: model.id,
    name: model.name,
    label: `${model.name}${chipSummary}`,
    chips,
    group: model.group ?? (model.offline ? "offline" : "other"),
    description: model.description,
    engines: model.engines ?? [],
    driver: model.runtime?.driver ?? null,
    offline: Boolean(model.offline),
    minVramGb: model.min_vram_gb ?? 0,
  };
}

export function getDatasetTaskModelOptions(
  capabilities: HardwareCapabilitiesResponse | null | undefined,
  task: DatasetModelTask,
  fallback: readonly DatasetToolModelOption[],
): DatasetToolModelOption[] {
  const raw = capabilities?.dataset.models;
  if (!raw || raw.length === 0) {
    return [...fallback];
  }
  const filtered = raw.filter((m) => m.tasks.includes(task));
  if (filtered.length === 0) {
    return [...fallback];
  }
  return filtered.map(mapDatasetModelToOption);
}

export function resolveGroupOrder<T extends { group: string }>(
  options: readonly T[],
  preferredOrder: readonly string[],
): string[] {
  const present = new Set(options.map((opt) => opt.group));
  const ordered: string[] = [];
  for (const group of preferredOrder) {
    if (present.has(group)) {
      ordered.push(group);
      present.delete(group);
    }
  }
  for (const extra of Array.from(present).sort()) {
    ordered.push(extra);
  }
  return ordered;
}

export function formatGroupLabel(
  group: string,
  knownLabels: Readonly<Record<string, string>>,
): string {
  const known = knownLabels[group];
  if (known) return known;
  return group
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
