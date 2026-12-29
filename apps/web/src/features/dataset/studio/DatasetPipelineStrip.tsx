import {
  Copy,
  Crop,
  Filter,
  Maximize2,
  RefreshCw,
  ScanSearch,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PipelineStrip } from "@/features/dataset/shared/PipelineStrip";
import type { DatasetPipelineStepId, DatasetPipelineSummary } from "./datasetPipeline";

interface DatasetPipelineStripProps {
  pipeline: DatasetPipelineSummary;
  disabled: boolean;
  onRunStep: (stepId: DatasetPipelineStepId) => void;
  onOpenDuplicates: () => void;
  onFilterGallery: (filter: string) => void;
  onRescanQuality: () => void;
}

function renderStepIcon(stepId: DatasetPipelineStepId, className: string) {
  if (stepId === "clean") return <ScanSearch className={className} aria-hidden="true" />;
  if (stepId === "crop") return <Crop className={className} aria-hidden="true" />;
  if (stepId === "upscale") return <Maximize2 className={className} aria-hidden="true" />;
  return <Sparkles className={className} aria-hidden="true" />;
}

export function DatasetPipelineStrip({
  pipeline,
  disabled,
  onRunStep,
  onOpenDuplicates,
  onFilterGallery,
  onRescanQuality,
}: DatasetPipelineStripProps) {
  const hasQualityAttention = pipeline.duplicateGroupsCount > 0 || pipeline.blurryCount > 0;

  const renderQualityMenuItems = () => (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="text-[11px]">Dataset Quality &amp; Triage</DropdownMenuLabel>
      <DropdownMenuItem onClick={onOpenDuplicates}>
        <Copy className="size-4 text-muted-foreground" />
        <div className="min-w-0">
          <div className="text-xs font-medium">
            Find Duplicates
            {pipeline.duplicateGroupsCount > 0 ? ` (${pipeline.duplicateGroupsCount} grp)` : ""}
          </div>
          <div className="text-[11px] text-muted-foreground">
            Exact SHA-256 &amp; perceptual dHash
          </div>
        </div>
      </DropdownMenuItem>
      {pipeline.blurryCount > 0 && (
        <DropdownMenuItem onClick={() => onFilterGallery("blurry")}>
          <Filter className="size-4 text-rose-500" />
          <div className="min-w-0">
            <div className="text-xs font-medium">Review Soft / Blurry ({pipeline.blurryCount})</div>
            <div className="text-[11px] text-muted-foreground">
              Filter gallery to exclude blurry frames
            </div>
          </div>
        </DropdownMenuItem>
      )}
      {pipeline.lowResCount > 0 && (
        <DropdownMenuItem onClick={() => onFilterGallery("low_res")}>
          <Filter className="size-4 text-amber-500" />
          <div className="min-w-0">
            <div className="text-xs font-medium">Review Low-Res ({pipeline.lowResCount})</div>
            <div className="text-[11px] text-muted-foreground">
              Exclude unwanted shots before upscaling
            </div>
          </div>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={onRescanQuality}>
        <RefreshCw className="size-4 text-muted-foreground" />
        <div className="min-w-0">
          <div className="text-xs font-medium">Scan Quality &amp; Sharpness</div>
          <div className="text-[11px] text-muted-foreground">
            Recompute blur &amp; duplicate hashes
          </div>
        </div>
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );

  return (
    <PipelineStrip
      pipeline={pipeline}
      disabled={disabled}
      ariaLabel="Dataset preparation pipeline"
      menuLabel="Prepare Pipeline"
      renderStepIcon={renderStepIcon}
      onRunStep={onRunStep}
      wideExtraSlot={
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                disabled={disabled}
                aria-label="Dataset quality tools"
                title="Dataset quality tools"
                className="relative h-7 w-7"
              />
            }
          >
            <Wrench className="size-3.5" aria-hidden="true" />
            {hasQualityAttention && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 size-1.5 rounded-full bg-amber-500"
              />
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="w-64">
            {renderQualityMenuItems()}
          </DropdownMenuContent>
        </DropdownMenu>
      }
      narrowExtraMenuItems={
        <>
          <DropdownMenuSeparator />
          {renderQualityMenuItems()}
        </>
      }
    />
  );
}
