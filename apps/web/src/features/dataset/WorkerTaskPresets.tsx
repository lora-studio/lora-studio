import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export interface WorkerTaskPresetItem<TId extends string = string> {
  id: TId;
  label: string;
  hint: string;
  icon: LucideIcon;
}

interface WorkerTaskPresetsProps<TId extends string> {
  presets: readonly WorkerTaskPresetItem<TId>[];
  activePresetId: TId | null;
  onSelect: (id: TId) => void;
  disabled?: boolean;
  label?: string;
}

export function WorkerTaskPresets<TId extends string>({
  presets,
  activePresetId,
  onSelect,
  disabled = false,
  label = "Task Preset",
}: WorkerTaskPresetsProps<TId>) {
  const activePreset = presets.find((p) => p.id === activePresetId) ?? null;

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <ToggleGroup
        variant="outline"
        size="sm"
        spacing={1.5}
        aria-label="Task presets"
        value={activePresetId ? [activePresetId] : []}
        onValueChange={(next) => {
          const nextId = next[0] as TId | undefined;
          if (nextId) onSelect(nextId);
        }}
        className="w-full flex-wrap"
      >
        {presets.map((preset) => {
          const active = preset.id === activePresetId;
          const Icon = preset.icon;
          return (
            <ToggleGroupItem
              key={preset.id}
              value={preset.id}
              disabled={disabled}
              className={cn(
                "h-auto gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium",
                active
                  ? "border-primary/50 bg-primary/15 text-primary ring-1 ring-primary/30 hover:bg-primary/20 hover:text-primary aria-pressed:bg-primary/15 aria-pressed:text-primary"
                  : "border-border/80 bg-muted/30 text-muted-foreground hover:border-foreground/25 hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <Icon className="size-3 shrink-0" aria-hidden="true" />
              <span>{preset.label}</span>
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      {activePreset && (
        <p className="text-[11px] leading-snug text-muted-foreground">{activePreset.hint}</p>
      )}
    </div>
  );
}
