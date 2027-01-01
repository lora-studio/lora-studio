import { cn } from "cn";
import {
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PresetEditorDialog, type PresetMetaDraft } from "./PresetEditorDialog";

export interface WorkerTaskPresetItem<TId extends string = string> {
  id: TId;
  label: string;
  hint: string;
  icon: LucideIcon;
  isCustom?: boolean;
  isBuiltinOverride?: boolean;
}

interface WorkerTaskPresetsProps<TId extends string> {
  presets: readonly WorkerTaskPresetItem<TId>[];
  activePresetId: TId | null;
  onSelect: (id: TId) => void;
  disabled?: boolean;
  label?: string;
  isModified?: boolean;
  saving?: boolean;
  onSaveActive?: () => Promise<void> | void;
  onRevertActive?: () => void;
  onSaveAsNew?: (meta: PresetMetaDraft) => Promise<void> | void;
  onRenameActive?: (meta: PresetMetaDraft) => Promise<void> | void;
  onResetActiveToDefault?: () => Promise<void> | void;
  onDeleteActive?: () => Promise<void> | void;
}

export function WorkerTaskPresets<TId extends string>({
  presets,
  activePresetId,
  onSelect,
  disabled = false,
  label = "Presets",
  isModified = false,
  saving = false,
  onSaveActive,
  onRevertActive,
  onSaveAsNew,
  onRenameActive,
  onResetActiveToDefault,
  onDeleteActive,
}: WorkerTaskPresetsProps<TId>) {
  const [editorMode, setEditorMode] = useState<"create" | "edit" | null>(null);
  const activePreset = presets.find((p) => p.id === activePresetId) ?? null;

  const hasActions = Boolean(
    onSaveActive ||
    onSaveAsNew ||
    (activePreset &&
      (onRenameActive || onRevertActive || onResetActiveToDefault || onDeleteActive)),
  );
  const showMenu = Boolean(
    activePreset &&
    (onRenameActive ||
      (isModified && onRevertActive) ||
      (activePreset.isBuiltinOverride && onResetActiveToDefault) ||
      (activePreset.isCustom && onDeleteActive)),
  );

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          {activePreset && isModified && (
            <Badge
              variant="outline"
              className="h-4 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
            >
              Modified
            </Badge>
          )}
        </div>

        {hasActions && (
          <div className="flex items-center gap-1">
            {activePreset && isModified && onSaveActive && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={disabled || saving}
                onClick={() => void onSaveActive()}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                {saving ? <Spinner className="size-3" /> : <Save className="size-3" />}
                Save
              </Button>
            )}
            {onSaveAsNew && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={disabled || saving}
                onClick={() => setEditorMode("create")}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                <Plus className="size-3" />
                Save New
              </Button>
            )}
            {showMenu && activePreset && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={disabled || saving}
                      aria-label="Preset actions"
                      className="size-6"
                    />
                  }
                >
                  <MoreHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {isModified && onRevertActive && (
                    <DropdownMenuItem onClick={onRevertActive}>
                      <Undo2 className="size-3.5" />
                      Revert changes
                    </DropdownMenuItem>
                  )}
                  {onRenameActive && (
                    <DropdownMenuItem onClick={() => setEditorMode("edit")}>
                      <Pencil className="size-3.5" />
                      Edit name &amp; hint...
                    </DropdownMenuItem>
                  )}
                  {activePreset.isBuiltinOverride && onResetActiveToDefault && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => void onResetActiveToDefault()}>
                        <RotateCcw className="size-3.5" />
                        Reset to default
                      </DropdownMenuItem>
                    </>
                  )}
                  {activePreset.isCustom && onDeleteActive && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => void onDeleteActive()}>
                        <Trash2 className="size-3.5" />
                        Delete preset
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>

      <ToggleGroup
        variant="outline"
        size="sm"
        spacing={1.5}
        aria-label={label}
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
              {preset.isBuiltinOverride && (
                <span
                  aria-label="Customized"
                  title="Customized built-in preset"
                  className="size-1.5 shrink-0 rounded-full bg-amber-500"
                />
              )}
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>

      {activePreset?.hint && (
        <p className="text-[11px] leading-snug text-muted-foreground">{activePreset.hint}</p>
      )}

      {editorMode && (
        <PresetEditorDialog
          open
          mode={editorMode}
          saving={saving}
          initialName={editorMode === "edit" && activePreset ? activePreset.label : ""}
          initialDescription={editorMode === "edit" && activePreset ? activePreset.hint : ""}
          onClose={() => setEditorMode(null)}
          onSubmit={async (meta) => {
            if (editorMode === "create" && onSaveAsNew) {
              await onSaveAsNew(meta);
            } else if (editorMode === "edit" && onRenameActive) {
              await onRenameActive(meta);
            }
          }}
        />
      )}
    </div>
  );
}
