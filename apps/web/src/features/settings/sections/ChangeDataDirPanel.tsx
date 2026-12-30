import { AlertCircle, AlertTriangle, ArrowLeft, FolderOpen, HardDrive } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { DiskSpaceBadge } from "@/features/settings/models-storage/DiskSpaceBadge";
import { api, type DataDirMigrationPrepResponse, type DiskUsageInfo } from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import type {
  DataDirInfo,
  DataDirMigrationMode,
  DataDirMigrationProgress,
} from "@/lib/runtime/data-dir";
import { pickNativeFolder } from "@/lib/runtime/folder-picker";
import { DEFAULT_DATA_SUBFOLDER, isSamePath, resolveTargetDataDir } from "./data-dir-path";

interface ChangeDataDirPanelProps {
  dataDirInfo: DataDirInfo | null;
  prep: DataDirMigrationPrepResponse | null;
  preparing: boolean;
  migrating: boolean;
  progress: DataDirMigrationProgress | null;
  error: string | null;
  footerPortalTarget?: HTMLElement | null;
  onCustomFooterChange?: (active: boolean) => void;
  onCancel: () => void;
  onConfirm: (targetDir: string, mode: DataDirMigrationMode) => Promise<void>;
}

export function ChangeDataDirPanel({
  dataDirInfo,
  prep,
  preparing,
  migrating,
  progress,
  error,
  footerPortalTarget,
  onCustomFooterChange,
  onCancel,
  onConfirm,
}: ChangeDataDirPanelProps) {
  const [targetDir, setTargetDir] = useState("");
  const [createSubfolder, setCreateSubfolder] = useState(true);
  const [mode, setMode] = useState<DataDirMigrationMode>("move");
  const [targetDiskState, setTargetDiskState] = useState<{
    path: string;
    usage: DiskUsageInfo | null;
  } | null>(null);
  const [probingPath, setProbingPath] = useState<string | null>(null);

  const resolvedTarget = resolveTargetDataDir(targetDir, {
    createSubfolder,
    defaultDir: dataDirInfo?.defaultDir,
  });
  const effectiveTargetDir = resolvedTarget.resolvedPath;
  const targetDisk =
    effectiveTargetDir && targetDiskState?.path === effectiveTargetDir
      ? targetDiskState.usage
      : null;
  const probingTarget = Boolean(effectiveTargetDir) && probingPath === effectiveTargetDir;

  useEffect(() => {
    if (!effectiveTargetDir) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setProbingPath(effectiveTargetDir);
      api
        .probeDiskUsage({ path: effectiveTargetDir })
        .then((usage) => {
          if (active) setTargetDiskState({ path: effectiveTargetDir, usage });
        })
        .catch(() => {
          if (active) setTargetDiskState({ path: effectiveTargetDir, usage: null });
        })
        .finally(() => {
          if (active) {
            setProbingPath((current) => (current === effectiveTargetDir ? null : current));
          }
        });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [effectiveTargetDir]);

  useEffect(() => {
    if (!footerPortalTarget) return;
    onCustomFooterChange?.(true);
    return () => {
      onCustomFooterChange?.(false);
    };
  }, [footerPortalTarget, onCustomFooterChange]);

  const handleBrowse = async () => {
    const picked = await pickNativeFolder({
      title: "Select new LoRA Studio Data Directory",
      defaultPath: targetDir.trim() || dataDirInfo?.currentDir,
    });
    if (picked) {
      setTargetDir(picked);
      if (isSamePath(picked, dataDirInfo?.defaultDir)) {
        setCreateSubfolder(false);
      }
    }
  };

  const hasEnvs = Boolean(prep && (prep.has_ml_venv || prep.has_ai_toolkit || prep.has_mflux));
  const blockedByTasks = Boolean(prep && !prep.ready);
  const requiredBytes = mode === "move" ? (prep?.required_target_bytes ?? 0) : 0;
  const insufficientSpace =
    mode === "move" &&
    targetDisk !== null &&
    requiredBytes > 0 &&
    targetDisk.free_bytes < requiredBytes;
  const canConfirm =
    !preparing &&
    !migrating &&
    !blockedByTasks &&
    !insufficientSpace &&
    !resolvedTarget.resolvedIsDriveRoot &&
    effectiveTargetDir.length > 0;

  const footerStatusText = preparing
    ? "Checking active tasks and measuring data size..."
    : migrating
      ? (progress?.message ??
        (mode === "move" ? "Moving Data Directory..." : "Switching Data Directory..."))
      : blockedByTasks
        ? "Stop active tasks before changing Data Directory."
        : !effectiveTargetDir
          ? "Select a destination folder to continue."
          : resolvedTarget.resolvedIsDriveRoot
            ? `Choose a subfolder or enable the ${DEFAULT_DATA_SUBFOLDER} subfolder option.`
            : insufficientSpace
              ? "Not enough free space on the selected drive."
              : mode === "move"
                ? "Click Move & Restart to copy your data and apply."
                : "Click Switch & Restart to apply the new folder.";

  const footerActions = (
    <>
      <div className="min-w-0 truncate text-[11px] text-muted-foreground" title={footerStatusText}>
        {footerStatusText}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={migrating} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canConfirm}
          onClick={() => void onConfirm(effectiveTargetDir, mode)}
        >
          {migrating && <Spinner className="size-3.5" />}
          {mode === "move" ? "Move & Restart" : "Switch & Restart"}
        </Button>
      </div>
    </>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Button type="button" variant="ghost" size="xs" disabled={migrating} onClick={onCancel}>
          <ArrowLeft className="size-3.5" />
          Back to Locations
        </Button>
        <div>
          <h4 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <HardDrive className="size-4 text-primary" />
            Move Data Directory
          </h4>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Choose a folder on another drive for your database, datasets, thumbnails, training runs,
            and future ML environments.
          </p>
        </div>
      </div>

      {preparing ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
          <Spinner className="size-4" />
          Checking active tasks and measuring data size...
        </div>
      ) : (
        <div className="space-y-4">
          {blockedByTasks && prep && (
            <Alert variant="destructive">
              <AlertCircle className="size-3.5" />
              <AlertTitle className="text-xs">Active tasks in progress</AlertTitle>
              <AlertDescription className="text-xs">
                {prep.block_reason}
                {(prep.active_tasks?.length ?? 0) > 0 && (
                  <ul className="mt-1 list-disc pl-4">
                    {(prep.active_tasks ?? []).map((task) => (
                      <li key={`${task.kind}-${task.id}`}>
                        {task.label} ({task.detail})
                      </li>
                    ))}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="change-data-dir-input" className="text-xs">
                New Data Directory
              </Label>
              {dataDirInfo?.isCustom && (
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  disabled={migrating}
                  onClick={() => {
                    setTargetDir(dataDirInfo.defaultDir);
                    setCreateSubfolder(false);
                  }}
                >
                  Reset to Default
                </Button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                id="change-data-dir-input"
                value={targetDir}
                onChange={(e) => setTargetDir(e.target.value)}
                placeholder={createSubfolder ? "D:\\ or D:\\AI" : "D:\\LoRA-Studio"}
                className="flex-1 font-mono text-xs"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={effectiveTargetDir ? "change-data-dir-preview" : undefined}
                disabled={migrating}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={migrating}
                onClick={() => void handleBrowse()}
              >
                <FolderOpen className="size-3.5" />
                Browse…
              </Button>
            </div>
            <div className="flex items-start gap-2.5 pt-1">
              <Checkbox
                id="change-data-dir-subfolder"
                checked={createSubfolder && !resolvedTarget.isDefaultDir}
                disabled={migrating || resolvedTarget.isDefaultDir}
                onCheckedChange={(checked) => setCreateSubfolder(checked === true)}
                className="mt-0.5"
              />
              <div className="min-w-0 space-y-0.5">
                <Label
                  htmlFor="change-data-dir-subfolder"
                  className="block cursor-pointer text-xs font-medium leading-snug text-foreground"
                >
                  Create <code className="font-mono text-[11px]">{DEFAULT_DATA_SUBFOLDER}</code>{" "}
                  subfolder
                </Label>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {resolvedTarget.alreadyNamedSubfolder
                    ? `Selected folder is already named ${DEFAULT_DATA_SUBFOLDER} — no nested folder will be added.`
                    : "Keeps projects/ and system/ inside a dedicated folder instead of directly in the selected directory."}
                </p>
              </div>
            </div>
            {effectiveTargetDir && (
              <div
                id="change-data-dir-preview"
                className="space-y-1 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-[11px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-muted-foreground">
                  <span className="font-medium">Destination folder</span>
                  {resolvedTarget.subfolderAppended && (
                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                      Subfolder will be created
                    </Badge>
                  )}
                </div>
                <div className="break-all font-mono text-xs text-foreground">
                  {effectiveTargetDir}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {mode === "move"
                    ? "Stores projects/ and system/ inside this folder."
                    : "Uses projects/ and system/ inside this folder."}
                </div>
              </div>
            )}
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

          {(probingTarget || targetDisk) && (
            <DiskSpaceBadge disk={targetDisk} label="Target Drive" loading={probingTarget} />
          )}

          {insufficientSpace && targetDisk && (
            <Alert variant="destructive">
              <AlertCircle className="size-3.5" />
              <AlertDescription className="text-xs">
                Not enough free space on this drive ({formatFileSize(targetDisk.free_bytes)} free,{" "}
                {formatFileSize(requiredBytes)} required including buffer).
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label className="text-xs">Migration Mode</Label>
            <RadioGroup
              value={mode}
              disabled={migrating}
              aria-label="Migration Mode"
              onValueChange={(next) => {
                if (next === "move") {
                  setMode("move");
                  setCreateSubfolder(!isSamePath(targetDir, dataDirInfo?.defaultDir));
                } else if (next === "switch") {
                  setMode("switch");
                  setCreateSubfolder(false);
                }
              }}
              className="grid gap-2"
            >
              <label
                className={`rounded-lg border p-2.5 text-left text-xs transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring ${
                  migrating ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                } ${
                  mode === "move"
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-muted/40"
                }`}
              >
                <RadioGroupItem value="move" className="sr-only" />
                <div className="font-medium">
                  Move existing data (Recommended)
                  {prep && (prep.estimated_copy_bytes ?? 0) > 0
                    ? ` · ${formatFileSize(prep.estimated_copy_bytes ?? 0)}`
                    : ""}
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  Copies your database, datasets, thumbnails, and training runs to the new folder.
                </div>
              </label>
              <label
                className={`rounded-lg border p-2.5 text-left text-xs transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring ${
                  migrating ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                } ${
                  mode === "switch"
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-muted/40"
                }`}
              >
                <RadioGroupItem value="switch" className="sr-only" />
                <div className="font-medium">Switch without copying</div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  Starts fresh or connects to an existing LoRA Studio folder at that path.
                </div>
              </label>
            </RadioGroup>
          </div>

          {hasEnvs && (
            <Alert>
              <AlertTriangle className="size-3.5 text-amber-500" />
              <AlertDescription className="text-xs">
                Python ML environments (<code>ml-venv</code>, <code>ai-toolkit</code> /{" "}
                <code>mflux</code>) are bound to their original paths and are not copied. You can
                reinstall them on the new drive after switching. Your projects, captions, settings,
                and LoRA outputs are preserved.
              </AlertDescription>
            </Alert>
          )}

          {dataDirInfo?.isDevMode && (
            <Alert>
              <AlertDescription className="text-xs">
                Development mode detected: restart your local backend with the new{" "}
                <code>LORA_STUDIO_DATA_DIR</code> after switching.
              </AlertDescription>
            </Alert>
          )}

          {progress && (
            <div className="space-y-1.5 rounded-lg border bg-muted/25 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{progress.message}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {progress.percent}%
                </span>
              </div>
              <Progress value={progress.percent} className="[&_[data-slot=progress-track]]:h-1.5" />
              {progress.phase === "copying" && progress.totalBytes > 0 && (
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {formatFileSize(progress.copiedBytes)} / {formatFileSize(progress.totalBytes)}
                </div>
              )}
            </div>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertCircle className="size-3.5" />
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {footerPortalTarget ? (
        createPortal(footerActions, footerPortalTarget)
      ) : (
        <div className="flex items-center justify-between gap-2 border-t pt-3">{footerActions}</div>
      )}
    </div>
  );
}
