import {
  AlertTriangle,
  Copy,
  Crop,
  Eye,
  EyeOff,
  Maximize2,
  MousePointerClick,
  RotateCcw,
  Scaling,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { InlineItemFilename } from "@/features/dataset/shared/InlineItemFilename";
import { type DatasetItem, resolveApiUrl } from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import { InspectorCaptionEditor } from "./InspectorCaptionEditor";
import { VideoInspectorSection } from "./VideoInspectorSection";

interface InspectorItemTabProps {
  activeItem: DatasetItem | null;
  triggerWord: string;
  imageRevision: number;
  captionDraft?: string;
  onCaptionDraftChange: (itemId: string, nextCaption: string, savedCaption: string) => void;
  onRevertCaptionDraft: (itemId: string) => void;
  onOpenPhoto: (itemId: string, mode?: "view" | "crop") => void;
  onUpscaleItem?: (itemId: string) => void;
  onToggleExclude: (item: DatasetItem) => Promise<void>;
  onRevertOriginal: (itemId: string) => Promise<void>;
  onSaveCaption: (itemId: string, caption: string) => Promise<boolean | void>;
  onRenameItem: (itemId: string, filename: string) => Promise<boolean>;
  onToggleIncludeTrigger: (itemId: string, includeTrigger: boolean) => Promise<void>;
  onSaveVideoTrim: (itemId: string, startSec: number, endSec: number) => Promise<void>;
  onResetVideoTrim: (itemId: string) => Promise<void>;
  onApplyVideoTrim: (itemId: string, startSec: number, endSec: number) => Promise<void>;
  onRevertVideoOriginal: (itemId: string) => Promise<void>;
  onExtractKeyframes: (item: DatasetItem) => void;
}

export function InspectorItemTab({
  activeItem,
  triggerWord,
  imageRevision,
  captionDraft,
  onCaptionDraftChange,
  onRevertCaptionDraft,
  onOpenPhoto,
  onUpscaleItem,
  onToggleExclude,
  onRevertOriginal,
  onSaveCaption,
  onRenameItem,
  onToggleIncludeTrigger,
  onSaveVideoTrim,
  onResetVideoTrim,
  onApplyVideoTrim,
  onRevertVideoOriginal,
  onExtractKeyframes,
}: InspectorItemTabProps) {
  if (!activeItem) {
    return (
      <Empty className="rounded-lg border border-dashed border-border/70 px-4 py-8">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MousePointerClick />
          </EmptyMedia>
          <EmptyTitle className="text-sm">No item selected</EmptyTitle>
          <EmptyDescription className="text-xs">
            Select a photo or video clip to inspect details and edit captions, or double-click to
            open the full editor.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  if (activeItem.media_type === "video") {
    return (
      <div className="space-y-4">
        <VideoInspectorSection
          activeItem={activeItem}
          imageRevision={imageRevision}
          onExpandPlayer={(item) => onOpenPhoto(item.id, "view")}
          onRenameItem={onRenameItem}
          onToggleExclude={onToggleExclude}
          onSaveVideoTrim={onSaveVideoTrim}
          onResetVideoTrim={onResetVideoTrim}
          onApplyVideoTrim={onApplyVideoTrim}
          onRevertVideoOriginal={onRevertVideoOriginal}
          onExtractKeyframes={onExtractKeyframes}
        />
        <Separator />
        <InspectorCaptionEditor
          key={activeItem.id}
          item={activeItem}
          triggerWord={triggerWord}
          draftValue={captionDraft}
          onDraftChange={(next) => onCaptionDraftChange(activeItem.id, next, activeItem.caption)}
          onRevertDraft={() => onRevertCaptionDraft(activeItem.id)}
          onSaveCaption={onSaveCaption}
          onToggleIncludeTrigger={onToggleIncludeTrigger}
        />
      </div>
    );
  }

  const isExcluded = activeItem.status === "excluded";
  const hasBadges = isExcluded || activeItem.is_low_res || activeItem.is_blurry;

  return (
    <div className="space-y-3.5">
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <button
              type="button"
              onClick={() => onOpenPhoto(activeItem.id)}
              className="group relative flex aspect-4/3 max-h-44 w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-zinc-950/60"
            />
          }
        >
          <img
            src={`${resolveApiUrl(activeItem.thumb_url)}${
              imageRevision > 0 ? `?v=${imageRevision}` : ""
            }`}
            alt={activeItem.filename}
            draggable={false}
            className={`size-full object-contain transition duration-150 group-hover:scale-[1.02] ${
              isExcluded ? "opacity-60 grayscale-[0.4]" : ""
            }`}
          />
          {isExcluded && (
            <Badge className="pointer-events-none absolute top-2 left-2 h-5 gap-1 border-0 bg-zinc-900/85 px-1.5 text-[10px] text-zinc-100">
              <EyeOff className="size-2.5" aria-hidden="true" />
              Excluded
            </Badge>
          )}
          <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-medium text-white opacity-0 backdrop-blur-xs transition group-hover:opacity-100">
            <Maximize2 className="size-3" aria-hidden="true" />
            Open Editor
          </span>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-48">
          <ContextMenuItem onClick={() => onOpenPhoto(activeItem.id, "view")}>
            <Maximize2 />
            Open Photo Editor
          </ContextMenuItem>
          <ContextMenuItem onClick={() => onOpenPhoto(activeItem.id, "crop")}>
            <Crop />
            {activeItem.crop ? "Edit Crop in Editor" : "Crop in Editor"}
          </ContextMenuItem>
          {onUpscaleItem && (
            <ContextMenuItem onClick={() => onUpscaleItem(activeItem.id)}>
              <Scaling />
              Upscale &amp; Compare
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem
            disabled={!activeItem.caption.trim()}
            onClick={() => {
              void navigator.clipboard.writeText(activeItem.caption);
              toast.success("Caption copied");
            }}
          >
            <Copy />
            Copy Caption
          </ContextMenuItem>
          <ContextMenuItem onClick={() => void onToggleExclude(activeItem)}>
            {isExcluded ? <Eye /> : <EyeOff />}
            {isExcluded ? "Include in Training" : "Exclude from Training"}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <div className="space-y-2">
        <InlineItemFilename
          key={activeItem.id}
          filename={activeItem.filename}
          onRename={(next) => onRenameItem(activeItem.id, next)}
          className="text-xs"
        />
        {hasBadges && (
          <div className="flex flex-wrap gap-1">
            {isExcluded && (
              <Badge
                variant="outline"
                className="h-5 border-border bg-muted/60 px-1.5 text-[10px] text-muted-foreground"
              >
                <EyeOff className="size-2.5" aria-hidden="true" />
                Excluded
              </Badge>
            )}
            {activeItem.is_low_res && (
              <Badge
                variant="outline"
                className="h-5 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
              >
                <AlertTriangle className="size-2.5" aria-hidden="true" />
                Low Resolution
              </Badge>
            )}
            {activeItem.is_blurry && (
              <Badge
                variant="outline"
                className="h-5 border-rose-500/40 bg-rose-500/10 px-1.5 text-[10px] text-rose-700 dark:text-rose-300"
              >
                <AlertTriangle className="size-2.5" aria-hidden="true" />
                Soft / Blurry
              </Badge>
            )}
          </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5 rounded-lg border border-border/60 bg-muted/25 px-3 py-2.5 text-[11px]">
        <dt className="text-muted-foreground">Resolution</dt>
        <dd className="text-right font-medium tabular-nums">
          {activeItem.width}×{activeItem.height}
        </dd>
        {activeItem.crop && (
          <>
            <dt className="text-muted-foreground">Crop</dt>
            <dd className="text-right font-medium tabular-nums">
              {activeItem.effective_width}×{activeItem.effective_height}
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">Bucket</dt>
        <dd className="text-right tabular-nums">{activeItem.bucket_label}</dd>
        <dt className="text-muted-foreground">File Size</dt>
        <dd className="text-right tabular-nums">{formatFileSize(activeItem.file_size)}</dd>
        <dt className="text-muted-foreground">Crop Loss</dt>
        <dd
          className={`text-right tabular-nums ${
            activeItem.crop_loss_pct >= 15
              ? "font-medium text-amber-600 dark:text-amber-400"
              : "text-foreground"
          }`}
        >
          {activeItem.crop_loss_pct}%
        </dd>
        {activeItem.blur_score !== null && activeItem.blur_score !== undefined && (
          <>
            <dt className="text-muted-foreground">Sharpness</dt>
            <dd
              className={`text-right tabular-nums ${
                activeItem.is_blurry
                  ? "font-medium text-rose-600 dark:text-rose-400"
                  : "text-foreground"
              }`}
            >
              {Math.round(activeItem.blur_score)}
            </dd>
          </>
        )}
      </dl>

      <div className="space-y-1.5">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-full"
          onClick={() => onOpenPhoto(activeItem.id, "view")}
        >
          <Maximize2 className="size-3.5" />
          Open Photo Editor
        </Button>
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenPhoto(activeItem.id, "crop")}
          >
            <Crop className="size-3.5" />
            {activeItem.crop ? "Edit Crop" : "Crop"}
          </Button>
          {onUpscaleItem ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              title="Upscale & Compare"
              onClick={() => onUpscaleItem(activeItem.id)}
            >
              <Scaling className="size-3.5" />
              Upscale
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={
                isExcluded
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                  : undefined
              }
              onClick={() => void onToggleExclude(activeItem)}
            >
              {isExcluded ? (
                <>
                  <Eye className="size-3.5" /> Include
                </>
              ) : (
                <>
                  <EyeOff className="size-3.5" /> Exclude
                </>
              )}
            </Button>
          )}
        </div>
        {onUpscaleItem && (
          <div className={activeItem.has_original_backup ? "grid grid-cols-2 gap-1.5" : undefined}>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={
                activeItem.has_original_backup
                  ? `min-w-0 ${
                      isExcluded
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                        : ""
                    }`
                  : `w-full ${
                      isExcluded
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                        : ""
                    }`
              }
              onClick={() => void onToggleExclude(activeItem)}
            >
              {isExcluded ? (
                <>
                  <Eye className="size-3.5" /> Include
                </>
              ) : (
                <>
                  <EyeOff className="size-3.5" /> Exclude
                </>
              )}
            </Button>
            {activeItem.has_original_backup && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-w-0"
                title="Revert to original image backup"
                onClick={() => void onRevertOriginal(activeItem.id)}
              >
                <RotateCcw className="size-3.5" />
                Revert
              </Button>
            )}
          </div>
        )}
        {!onUpscaleItem && activeItem.has_original_backup && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full"
            title="Revert to original image backup"
            onClick={() => void onRevertOriginal(activeItem.id)}
          >
            <RotateCcw className="size-3.5" />
            Revert Original
          </Button>
        )}
      </div>

      <Separator />

      <InspectorCaptionEditor
        key={activeItem.id}
        item={activeItem}
        triggerWord={triggerWord}
        draftValue={captionDraft}
        onDraftChange={(next) => onCaptionDraftChange(activeItem.id, next, activeItem.caption)}
        onRevertDraft={() => onRevertCaptionDraft(activeItem.id)}
        onSaveCaption={onSaveCaption}
        onToggleIncludeTrigger={onToggleIncludeTrigger}
      />
    </div>
  );
}
