import { Check, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ItemVariant, UpscalePreviewCandidate } from "@/lib/api";
import { formatFileSize } from "@/lib/format";

interface UpscaleVariantStripProps {
  originalWidth: number;
  originalHeight: number;
  originalFileSize: number;
  activeVariantId: string | null;
  selectedSourceId: string | null;
  savedVariants: readonly ItemVariant[];
  pendingCandidates: readonly UpscalePreviewCandidate[];
  modelLabelMap: Map<string, string>;
  busyVariantId: string | null;
  isRunning: boolean;
  onSelectSource: (sourceId: string) => void;
  onDeleteVariant: (variantId: string) => void;
  onPruneInactive: () => void;
}

/**
 * Horizontal strip displaying Original, all persisted upscale variants,
 * and any in-flight/failed preview candidates from the current session.
 */
export function UpscaleVariantStrip({
  originalWidth,
  originalHeight,
  originalFileSize,
  activeVariantId,
  selectedSourceId,
  savedVariants,
  pendingCandidates,
  modelLabelMap,
  busyVariantId,
  isRunning,
  onSelectSource,
  onDeleteVariant,
  onPruneInactive,
}: UpscaleVariantStripProps) {
  const inactiveCount = savedVariants.filter((v) => v.id !== activeVariantId).length;
  const isOriginalActive = activeVariantId === null;
  const isOriginalSelected = selectedSourceId === "original";

  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-border bg-background/85 px-3 py-2">
      <button
        type="button"
        onClick={() => onSelectSource("original")}
        className={`flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
          isOriginalSelected
            ? "border-primary bg-primary/10 text-foreground"
            : "border-border bg-background hover:bg-muted/60"
        }`}
      >
        {isOriginalSelected && <Check className="size-3.5 text-primary" />}
        <div>
          <div className="flex items-center gap-1.5 font-medium">
            <span>Original</span>
            {isOriginalActive && (
              <Badge
                variant="secondary"
                className="h-4 bg-emerald-500/15 px-1 text-[9px] text-emerald-700 dark:text-emerald-300"
              >
                Active
              </Badge>
            )}
          </div>
          <div className="text-[10px] text-muted-foreground tabular-nums">
            {originalWidth}×{originalHeight} · {formatFileSize(originalFileSize)}
          </div>
        </div>
      </button>

      {savedVariants.map((variant) => {
        const isSelected = selectedSourceId === variant.id;
        const isActive = variant.id === activeVariantId;
        const isBusy = busyVariantId === variant.id;
        const label = modelLabelMap.get(variant.model) ?? variant.model;
        return (
          <div
            key={variant.id}
            className={`group flex shrink-0 items-center gap-1 rounded-lg border pr-1 text-xs transition-colors ${
              isSelected
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border bg-background hover:bg-muted/60"
            }`}
          >
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onSelectSource(variant.id)}
              className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left disabled:cursor-default"
            >
              {isBusy ? (
                <Spinner className="size-3 text-primary" />
              ) : isSelected ? (
                <Check className="size-3.5 text-primary" />
              ) : null}
              <div>
                <div className="flex items-center gap-1.5 font-medium">
                  <span>
                    {label} · {variant.scale}×
                  </span>
                  {isActive && (
                    <Badge
                      variant="secondary"
                      className="h-4 bg-emerald-500/15 px-1 text-[9px] text-emerald-700 dark:text-emerald-300"
                    >
                      Active
                    </Badge>
                  )}
                </div>
                <div className="text-[10px] text-muted-foreground tabular-nums">
                  {variant.width}×{variant.height} · {formatFileSize(variant.file_size)}
                  {variant.elapsed_ms ? ` · ${(variant.elapsed_ms / 1000).toFixed(1)}s` : ""}
                </div>
              </div>
            </button>
            {!isRunning && (
              <button
                type="button"
                disabled={isBusy || busyVariantId !== null}
                aria-label={`Delete ${label} ${variant.scale}× variant`}
                title="Delete saved variant"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteVariant(variant.id);
                }}
                className="flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground opacity-60 transition-colors hover:bg-destructive/15 hover:text-destructive hover:opacity-100 disabled:pointer-events-none disabled:opacity-40"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        );
      })}

      {pendingCandidates.map((cand) => {
        const label = modelLabelMap.get(cand.model) ?? cand.model;
        const statusText = cand.error || cand.message || cand.status;
        return (
          <div
            key={`pending-${cand.model}`}
            className="flex shrink-0 items-center gap-2 rounded-lg border border-border/50 bg-muted/20 px-2.5 py-1.5 text-left text-xs opacity-75"
          >
            {cand.status === "running" && <Spinner className="size-3 text-primary" />}
            <div>
              <div className="font-medium">{label}</div>
              <div
                className="max-w-44 truncate text-[10px] text-muted-foreground"
                title={statusText}
              >
                {statusText}
              </div>
            </div>
          </div>
        );
      })}

      {inactiveCount > 1 && !isRunning && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busyVariantId !== null}
          onClick={onPruneInactive}
          className="ml-auto shrink-0 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          {busyVariantId === "__prune__" ? (
            <Spinner className="size-3" />
          ) : (
            <Trash2 className="size-3" />
          )}
          Clean unused ({inactiveCount})
        </Button>
      )}
    </div>
  );
}
