import { cn } from "cn";
import {
  AlertTriangle,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  HardDrive,
  RefreshCw,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type {
  BaseModelOption,
  IndexedModelInfo,
  TrainingConfig,
  TrainingPreflightResponse,
} from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import {
  formatCompactPath,
  formatIndexedLabel,
  isHfCachePath,
  isPreflightCurrentForBaseModel,
  isStrongModelMatch,
  isWeightFilePath,
  splitMatchingIndexedModels,
} from "./localCheckpointHelpers";
import { useLocalModelAutoDetect } from "./useLocalModelAutoDetect";

const DEFAULT_OVERRIDE_SENTINEL = "__default__";

interface LocalCheckpointFieldProps {
  modality: "image" | "video";
  config: TrainingConfig;
  setConfig: Dispatch<SetStateAction<TrainingConfig>>;
  selectedBaseModel?: BaseModelOption;
  indexedModels: IndexedModelInfo[];
  preflight?: TrainingPreflightResponse | null;
  onModelStorageUpdated?: (models: IndexedModelInfo[]) => void;
  onOpenSettings?: (scope: SettingsScope) => void;
}

export function LocalCheckpointField({
  modality,
  config,
  setConfig,
  selectedBaseModel,
  indexedModels,
  preflight = null,
  onModelStorageUpdated,
  onOpenSettings,
}: LocalCheckpointFieldProps) {
  const [expanded, setExpanded] = useState(false);
  const [pathInput, setPathInput] = useState("");
  const [prevModelId, setPrevModelId] = useState<string | undefined>(selectedBaseModel?.id);

  const isRemote = config.engine === "remote";
  const customPath = config.custom_model_path?.trim() ?? "";
  const hasCustomOverride = customPath.length > 0;
  const isPreflightCurrent = isPreflightCurrentForBaseModel(
    preflight,
    selectedBaseModel,
    config.custom_model_path,
  );
  const modelStatus = isPreflightCurrent ? preflight?.model_status : undefined;
  const isCachedLocally = Boolean(modelStatus?.cached_locally && modelStatus.local_path);
  const modelNotDownloaded =
    !isRemote && isPreflightCurrent && !isCachedLocally && !hasCustomOverride;

  const handleSelectCustomPath = useCallback(
    (nextPath: string | undefined) => {
      setConfig((c) => ({ ...c, custom_model_path: nextPath }));
      setExpanded(false);
      setPathInput("");
    },
    [setConfig],
  );

  const autoDetect = useLocalModelAutoDetect({
    modelNotDownloaded,
    selectedBaseModel,
    onModelStorageUpdated,
    onSelectCustomPath: (path) => handleSelectCustomPath(path),
  });

  if (selectedBaseModel?.id !== prevModelId) {
    setPrevModelId(selectedBaseModel?.id);
    setExpanded(false);
    setPathInput("");
    autoDetect.setPathError(null);
  }

  const { compatible, fallbackUnknown } = useMemo(
    () => splitMatchingIndexedModels(indexedModels, modality, selectedBaseModel),
    [indexedModels, modality, selectedBaseModel],
  );
  const allSelectable = useMemo(
    () => [...compatible, ...fallbackUnknown],
    [compatible, fallbackUnknown],
  );

  if (isRemote) return null;

  if (!isPreflightCurrent && !hasCustomOverride && !autoDetect.discovering) {
    return null;
  }

  if (autoDetect.discovering && !hasCustomOverride && !isCachedLocally) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        <Spinner className="size-3.5 shrink-0" />
        <span>Scanning local model folders (ComfyUI, Forge, HF cache)...</span>
      </div>
    );
  }

  const currentValue = customPath || DEFAULT_OVERRIDE_SENTINEL;
  const matchedOverride = hasCustomOverride
    ? allSelectable.find((m) => m.path === customPath)
    : undefined;
  const overrideMissing =
    hasCustomOverride &&
    isPreflightCurrent &&
    Boolean(preflight?.checks?.some((c) => c.id === "model_weights" && c.status === "blocker"));

  const renderExpandedPanel = (showTopDivider = true) => (
    <CollapsibleContent
      className={cn(
        "space-y-2.5",
        showTopDivider ? "mt-2.5 border-t border-border/50 pt-2.5" : "pt-2.5",
      )}
    >
      {allSelectable.length > 0 && (
        <Select
          value={currentValue}
          onValueChange={(value) => {
            if (!value) return;
            handleSelectCustomPath(value === DEFAULT_OVERRIDE_SENTINEL ? undefined : value);
          }}
        >
          <SelectTrigger id="train-local-override" className="h-8 w-full text-xs">
            <SelectValue>
              {currentValue === DEFAULT_OVERRIDE_SENTINEL
                ? "Default (Hugging Face / Auto Cache)"
                : matchedOverride
                  ? formatIndexedLabel(matchedOverride)
                  : formatCompactPath(currentValue, 60)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_OVERRIDE_SENTINEL}>
              Default (Hugging Face / Auto Cache)
            </SelectItem>
            {allSelectable.map((m) => (
              <SelectItem key={m.id} value={m.path}>
                {formatIndexedLabel(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <Input
            id="train-local-path-input"
            type="text"
            value={pathInput}
            onChange={(e) => {
              setPathInput(e.target.value);
              if (autoDetect.pathError) autoDetect.setPathError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void autoDetect.handleSubmitLocalPath(pathInput);
              }
            }}
            placeholder="Path to .safetensors file or models folder (e.g. D:\ComfyUI\models)"
            className="h-8 flex-1 font-mono text-xs"
            spellCheck={false}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={autoDetect.addingPath || autoDetect.discovering || !pathInput.trim()}
            onClick={() => void autoDetect.handleSubmitLocalPath(pathInput)}
          >
            {autoDetect.addingPath ? (
              <Spinner className="size-3.5" />
            ) : isWeightFilePath(pathInput) ? null : (
              <FolderPlus className="size-3.5" />
            )}
            {isWeightFilePath(pathInput) ? "Use" : "Add & Scan"}
          </Button>
        </div>

        {autoDetect.pathError && (
          <p className="text-[11px] leading-snug text-destructive">{autoDetect.pathError}</p>
        )}

        <p className="text-[11px] text-muted-foreground">
          Point to a <code>.safetensors</code> file / Diffusers folder, or add a folder to scan and
          remember.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
          disabled={autoDetect.discovering || autoDetect.addingPath}
          onClick={() => void autoDetect.handleRescan()}
        >
          {autoDetect.discovering ? (
            <Spinner className="size-3" />
          ) : (
            <RefreshCw className="size-3" />
          )}
          Auto-detect &amp; Scan
        </Button>

        {onOpenSettings && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            onClick={() => onOpenSettings("models")}
          >
            <FolderOpen className="size-3" />
            Manage Folders
          </Button>
        )}
      </div>
    </CollapsibleContent>
  );

  // State 4: Active local model (explicit override or cached/discovered Diffusers folder)
  if (hasCustomOverride || (isCachedLocally && modelStatus?.local_path)) {
    const activePath = hasCustomOverride ? customPath : (modelStatus?.local_path ?? "");
    const statusLabel = overrideMissing
      ? "Local checkpoint not found"
      : hasCustomOverride
        ? "Using local checkpoint"
        : isHfCachePath(activePath)
          ? "Using local cache"
          : "Found locally";

    return (
      <Collapsible
        open={expanded}
        onOpenChange={setExpanded}
        className={cn(
          "mt-3 rounded-lg border px-3 py-2",
          overrideMissing
            ? "border-destructive/40 bg-destructive/5"
            : "border-emerald-500/25 bg-emerald-500/5",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            {overrideMissing ? (
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive" />
            ) : (
              <HardDrive className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-foreground">
                <span>{statusLabel}</span>
                {matchedOverride && (
                  <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                    {matchedOverride.filename} · {formatFileSize(matchedOverride.size_bytes)}
                  </Badge>
                )}
              </div>
              <p
                className="truncate font-mono text-[11px] text-muted-foreground"
                title={activePath}
              >
                {formatCompactPath(activePath)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {hasCustomOverride && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => handleSelectCustomPath(undefined)}
              >
                Reset
              </Button>
            )}
            <CollapsibleTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                />
              }
            >
              <ChevronRight
                className={cn(
                  "size-3 shrink-0 motion-safe:transition-transform",
                  expanded && "rotate-90",
                )}
                aria-hidden="true"
              />
              {hasCustomOverride ? "Change" : "Override"}
            </CollapsibleTrigger>
          </div>
        </div>

        {renderExpandedPanel()}
      </Collapsible>
    );
  }

  // State 5: Not in HF cache, compatible local checkpoint(s) found in indexed folders
  if (compatible.length > 0) {
    const topMatch = compatible[0];
    const highlightSingle =
      compatible.length === 1 || isStrongModelMatch(topMatch, selectedBaseModel);
    const archLabel = selectedBaseModel?.arch ? selectedBaseModel.arch.toUpperCase() : "compatible";

    return (
      <Collapsible
        open={expanded}
        onOpenChange={setExpanded}
        className="mt-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <HardDrive className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1 space-y-0.5">
              {highlightSingle ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground">
                  <span className="text-muted-foreground">Found locally:</span>
                  <span className="truncate font-medium">{topMatch.filename}</span>
                  <span className="text-[11px] text-muted-foreground">
                    ({formatFileSize(topMatch.size_bytes)})
                  </span>
                </div>
              ) : (
                <div className="text-xs font-medium text-foreground">
                  Found {compatible.length} local {archLabel} checkpoints
                </div>
              )}
              <p
                className="truncate font-mono text-[11px] text-muted-foreground"
                title={topMatch.path}
              >
                {formatCompactPath(topMatch.path)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {highlightSingle && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                className="h-6 px-2 text-[11px]"
                onClick={() => handleSelectCustomPath(topMatch.path)}
              >
                Use
              </Button>
            )}
            <CollapsibleTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                />
              }
            >
              <ChevronRight
                className={cn(
                  "size-3 shrink-0 motion-safe:transition-transform",
                  expanded && "rotate-90",
                )}
                aria-hidden="true"
              />
              {highlightSingle
                ? compatible.length > 1
                  ? `+${compatible.length - 1} more`
                  : "Other"
                : "Choose"}
            </CollapsibleTrigger>
          </div>
        </div>

        {renderExpandedPanel()}
      </Collapsible>
    );
  }

  // State 6: Not found locally — quiet, collapsed-by-default disclosure
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} className="mt-3">
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed border-border/60 px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:border-border hover:bg-muted/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
        }
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 motion-safe:transition-transform",
              expanded && "rotate-90",
            )}
            aria-hidden="true"
          />
          <span className="truncate">Already have this model locally?</span>
        </span>
        {!expanded && <span className="shrink-0 text-[11px] text-muted-foreground/80">Locate</span>}
      </CollapsibleTrigger>

      {expanded && (
        <div className="mt-2 rounded-lg border border-border/60 bg-muted/20 px-3 pb-2.5">
          {renderExpandedPanel(false)}
        </div>
      )}
    </Collapsible>
  );
}
