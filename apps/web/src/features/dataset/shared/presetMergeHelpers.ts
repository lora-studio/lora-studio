import { SlidersHorizontal } from "lucide-react";
import type { UserPreset } from "@/lib/api";
import type { WorkerTaskPresetItem } from "./WorkerTaskPresets";

/**
 * Pure helper to merge built-in task presets with user-saved overrides and custom presets.
 */
export function mergeTaskPresets<
  TBuiltin extends WorkerTaskPresetItem<string>,
  TCustom extends TBuiltin,
>(
  builtins: readonly TBuiltin[],
  userPresets: readonly UserPreset[],
  options: {
    applyOverride: (builtin: TBuiltin, userPreset: UserPreset) => TBuiltin;
    buildCustom: (userPreset: UserPreset, defaultIcon: typeof SlidersHorizontal) => TCustom;
  },
): Array<TBuiltin | TCustom> {
  const overrideMap = new Map<string, UserPreset>();
  const customRows: UserPreset[] = [];

  for (const row of userPresets) {
    if (row.is_builtin_override) {
      overrideMap.set(row.id, row);
    } else {
      customRows.push(row);
    }
  }

  const mergedBuiltins: TBuiltin[] = builtins.map((builtin) => {
    const override = overrideMap.get(builtin.id);
    if (!override) return builtin;
    const patched = options.applyOverride(builtin, override);
    return {
      ...patched,
      label: override.name || builtin.label,
      hint: override.description || builtin.hint,
      isBuiltinOverride: true,
      isCustom: false,
    };
  });

  const mergedCustoms: TCustom[] = customRows.map((row) => {
    const built = options.buildCustom(row, SlidersHorizontal);
    return {
      ...built,
      id: row.id,
      label: row.name,
      hint: row.description,
      isCustom: true,
      isBuiltinOverride: false,
    };
  });

  return [...mergedBuiltins, ...mergedCustoms];
}

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function pickString(obj: Record<string, unknown>, key: string): string | undefined {
  const v = obj[key];
  return typeof v === "string" ? v : undefined;
}

export function pickNullableString(
  obj: Record<string, unknown>,
  key: string,
): string | null | undefined {
  const v = obj[key];
  if (v === null) return null;
  return typeof v === "string" ? v : undefined;
}

export function pickNumber(obj: Record<string, unknown>, key: string): number | undefined {
  const v = obj[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function pickNullableNumber(
  obj: Record<string, unknown>,
  key: string,
): number | null | undefined {
  const v = obj[key];
  if (v === null) return null;
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function pickBoolean(obj: Record<string, unknown>, key: string): boolean | undefined {
  const v = obj[key];
  return typeof v === "boolean" ? v : undefined;
}

export function pickStringArray(obj: Record<string, unknown>, key: string): string[] | undefined {
  const v = obj[key];
  if (!Array.isArray(v)) return undefined;
  return v.filter((item): item is string => typeof item === "string");
}

export function sameStringArray(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  return left.every((val, idx) => val === right[idx]);
}
