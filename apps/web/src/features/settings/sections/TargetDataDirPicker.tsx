import { AlertCircle, FolderOpen, Pencil } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DataDirMigrationMode } from "@/lib/runtime/data-dir";
import { DEFAULT_DATA_SUBFOLDER, type ResolvedTargetDataDir } from "./data-dir-path";

interface TargetDataDirPickerProps {
  targetDir: string;
  onTargetDirChange: (next: string) => void;
  resolvedTarget: ResolvedTargetDataDir;
  createSubfolder: boolean;
  onCreateSubfolderChange: (next: boolean) => void;
  mode: DataDirMigrationMode;
  isCustom: boolean;
  defaultDir?: string;
  disabled: boolean;
  onBrowse: () => Promise<void>;
  onResetToDefault: () => void;
}

export function TargetDataDirPicker({
  targetDir,
  onTargetDirChange,
  resolvedTarget,
  createSubfolder,
  onCreateSubfolderChange,
  mode,
  isCustom,
  defaultDir,
  disabled,
  onBrowse,
  onResetToDefault,
}: TargetDataDirPickerProps) {
  const [manualEdit, setManualEdit] = useState(false);

  const renderDestinationPath = () => {
    const full = resolvedTarget.resolvedPath;
    if (resolvedTarget.subfolderAppended && full.endsWith(DEFAULT_DATA_SUBFOLDER)) {
      const prefix = full.slice(0, full.length - DEFAULT_DATA_SUBFOLDER.length);
      return (
        <>
          <span className="text-foreground">{prefix}</span>
          <span className="font-semibold text-primary">{DEFAULT_DATA_SUBFOLDER}</span>
        </>
      );
    }
    return <span className="text-foreground">{full}</span>;
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={manualEdit ? "change-data-dir-input" : undefined} className="text-xs">
          New Data Directory
        </Label>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            onClick={() => setManualEdit((prev) => !prev)}
          >
            {!manualEdit && <Pencil className="size-3" />}
            {manualEdit ? "Done" : "Enter path"}
          </Button>
          {isCustom && defaultDir && (
            <Button
              type="button"
              variant="link"
              size="xs"
              disabled={disabled}
              onClick={() => {
                setManualEdit(false);
                onResetToDefault();
              }}
            >
              Reset to Default
            </Button>
          )}
        </div>
      </div>

      {manualEdit ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Input
              id="change-data-dir-input"
              value={targetDir}
              onChange={(e) => onTargetDirChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  setManualEdit(false);
                }
              }}
              placeholder={createSubfolder ? "D:\\ or D:\\AI" : "D:\\LoRA-Studio"}
              className="flex-1 font-mono text-xs"
              autoFocus
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={resolvedTarget.resolvedPath ? "change-data-dir-preview" : undefined}
              disabled={disabled}
            />
            <Button
              type="button"
              variant="outline"
              size="default"
              className="text-xs"
              disabled={disabled}
              onClick={() => {
                setManualEdit(false);
                void onBrowse();
              }}
            >
              <FolderOpen className="size-3.5" />
              Browse…
            </Button>
          </div>
          {resolvedTarget.resolvedPath && (
            <p
              id="change-data-dir-preview"
              className="break-all font-mono text-[11px] text-muted-foreground"
            >
              Destination: {renderDestinationPath()}
            </p>
          )}
        </div>
      ) : !resolvedTarget.resolvedPath ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void onBrowse()}
          className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-muted/15 px-3 py-3 text-left transition-colors outline-none hover:border-primary/50 hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground">
              <FolderOpen className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-medium text-foreground">Choose destination folder…</div>
              <div className="text-[11px] text-muted-foreground">
                {createSubfolder
                  ? `Pick any drive or folder — ${DEFAULT_DATA_SUBFOLDER} will be created inside.`
                  : "Pick an empty folder or an existing LoRA Studio directory."}
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded-md border bg-background px-2.5 py-1 text-xs font-medium text-foreground">
            Browse…
          </span>
        </button>
      ) : (
        <div
          id="change-data-dir-preview"
          className="space-y-1.5 rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5 text-[11px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
              <FolderOpen className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="font-medium">Destination folder</span>
              {resolvedTarget.subfolderAppended && (
                <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                  + {DEFAULT_DATA_SUBFOLDER}
                </Badge>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={disabled}
              onClick={() => void onBrowse()}
            >
              Change…
            </Button>
          </div>
          <div className="break-all font-mono text-xs">{renderDestinationPath()}</div>
          <div className="text-[10px] text-muted-foreground">
            {mode === "move"
              ? "Stores projects/ and system/ inside this folder."
              : "Uses projects/ and system/ inside this folder."}
          </div>
        </div>
      )}

      <div className="flex items-start gap-2.5 pt-1">
        <Checkbox
          id="change-data-dir-subfolder"
          checked={createSubfolder && !resolvedTarget.isDefaultDir}
          disabled={disabled || resolvedTarget.isDefaultDir}
          onCheckedChange={(checked) => onCreateSubfolderChange(checked === true)}
          className="mt-0.5"
        />
        <div className="min-w-0 space-y-0.5">
          <Label
            htmlFor="change-data-dir-subfolder"
            className="block cursor-pointer text-xs font-medium leading-snug text-foreground"
          >
            Create <code className="font-mono text-[11px]">{DEFAULT_DATA_SUBFOLDER}</code> subfolder
          </Label>
          <p className="text-[11px] leading-snug text-muted-foreground">
            {resolvedTarget.alreadyNamedSubfolder
              ? `Selected folder is already named ${DEFAULT_DATA_SUBFOLDER} — no nested folder will be added.`
              : "Keeps projects/ and system/ inside a dedicated folder instead of directly in the selected directory."}
          </p>
        </div>
      </div>

      {resolvedTarget.resolvedIsDriveRoot && (
        <Alert variant="destructive">
          <AlertCircle className="size-3.5" />
          <AlertDescription className="text-xs">
            Cannot use a drive or filesystem root directly. Enable &apos;Create{" "}
            {DEFAULT_DATA_SUBFOLDER} subfolder&apos; or enter a subfolder name.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
