import { Columns2, LayoutGrid, Search, SlidersHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { CompareViewMode } from "@/features/dataset/compare/ImageCompareCanvas";
import type { LoupeMagnification } from "@/features/dataset/compare/ImageCompareLoupe";

interface CompareControlsBarProps {
  viewMode: CompareViewMode;
  onViewModeChange: (mode: CompareViewMode) => void;
  showGridMode?: boolean;
  gridSourcesCount?: number;
  loupeEnabled: boolean;
  onToggleLoupe: () => void;
  loupeZoom: LoupeMagnification;
  onLoupeZoomChange: (zoom: LoupeMagnification) => void;
  zoom: number;
  onAdjustZoom: (delta: number) => void;
  onZoomInStep: () => void;
  onResetZoom: () => void;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
}

const LOUPE_LEVELS: readonly LoupeMagnification[] = [2, 4, 6];

/**
 * Shared controls strip for switching Slider / Side-by-Side / All Grid mode, Loupe zoom, and stage zoom.
 */
export function CompareControlsBar({
  viewMode,
  onViewModeChange,
  showGridMode = false,
  gridSourcesCount,
  loupeEnabled,
  onToggleLoupe,
  loupeZoom,
  onLoupeZoomChange,
  zoom,
  onAdjustZoom,
  onZoomInStep,
  onResetZoom,
  leftSlot,
  rightSlot,
}: CompareControlsBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-background/85 px-3 py-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {leftSlot}
        <ToggleGroup
          variant="outline"
          size="sm"
          spacing={0}
          value={[viewMode]}
          onValueChange={(vals) => {
            const next = vals[0] as CompareViewMode | undefined;
            if (next) onViewModeChange(next);
          }}
        >
          <ToggleGroupItem value="slider" className="text-[11px]">
            <SlidersHorizontal className="size-3" />
            Slider
          </ToggleGroupItem>
          <ToggleGroupItem value="side-by-side" className="text-[11px]">
            <Columns2 className="size-3" />
            Side by Side
          </ToggleGroupItem>
          {showGridMode && (
            <ToggleGroupItem value="grid" className="text-[11px]">
              <LayoutGrid className="size-3" />
              All{gridSourcesCount && gridSourcesCount > 0 ? ` (${gridSourcesCount})` : ""}
            </ToggleGroupItem>
          )}
        </ToggleGroup>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={loupeEnabled ? "secondary" : "outline"}
            aria-pressed={loupeEnabled}
            onClick={onToggleLoupe}
            className="px-2 text-[11px]"
          >
            <Search className="size-3" />
            Loupe
          </Button>
          {loupeEnabled && (
            <ButtonGroup>
              {LOUPE_LEVELS.map((level) => (
                <Button
                  key={level}
                  type="button"
                  size="sm"
                  variant={loupeZoom === level ? "secondary" : "outline"}
                  onClick={() => onLoupeZoomChange(level)}
                  className="px-2 text-[11px] tabular-nums"
                >
                  {level}×
                </Button>
              ))}
            </ButtonGroup>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {rightSlot}
        <ButtonGroup>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="Zoom out"
            onClick={() => onAdjustZoom(-0.25)}
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <ButtonGroupText className="h-7 bg-background px-2 text-[11px] tabular-nums text-muted-foreground">
            {Math.round(zoom * 100)}%
          </ButtonGroupText>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="Zoom in"
            onClick={onZoomInStep}
          >
            <ZoomIn className="size-3.5" />
          </Button>
        </ButtonGroup>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={onResetZoom}
          className="px-2 text-[11px]"
        >
          Fit
        </Button>
      </div>
    </div>
  );
}
