import { AlertTriangle, Eye, EyeOff, Images, Maximize2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { VideoPlayer, type VideoTrimRange } from "@/components/video-player";
import { InlineItemFilename } from "@/features/dataset/shared/InlineItemFilename";
import { type DatasetItem, resolveApiUrl } from "@/lib/api";
import { formatDurationSec, formatFileSize, formatFps } from "@/lib/format";
import { VideoTrimControls } from "./VideoTrimControls";

interface VideoInspectorSectionProps {
  activeItem: DatasetItem;
  imageRevision: number;
  onExpandPlayer: (item: DatasetItem) => void;
  onRenameItem: (itemId: string, filename: string) => Promise<boolean>;
  onToggleExclude: (item: DatasetItem) => Promise<void>;
  onSaveVideoTrim: (itemId: string, startSec: number, endSec: number) => Promise<void>;
  onResetVideoTrim: (itemId: string) => Promise<void>;
  onApplyVideoTrim: (itemId: string, startSec: number, endSec: number) => Promise<void>;
  onRevertVideoOriginal: (itemId: string) => Promise<void>;
  onExtractKeyframes: (item: DatasetItem) => void;
}

export function VideoInspectorSection({
  activeItem,
  imageRevision,
  onExpandPlayer,
  onRenameItem,
  onToggleExclude,
  onSaveVideoTrim,
  onResetVideoTrim,
  onApplyVideoTrim,
  onRevertVideoOriginal,
  onExtractKeyframes,
}: VideoInspectorSectionProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [loopTrim, setLoopTrim] = useState(false);
  const itemTrimKey = `${activeItem.id}:${activeItem.trim_start_sec ?? 0}:${activeItem.trim_end_sec ?? activeItem.duration_sec ?? 0}:${activeItem.duration_sec ?? 0}`;
  const savedRange: VideoTrimRange = {
    start: activeItem.trim_start_sec ?? 0,
    end: activeItem.trim_end_sec ?? activeItem.duration_sec ?? 0,
  };
  const draftRangeRef = useRef<VideoTrimRange>(savedRange);
  const [draftOverride, setDraftOverride] = useState<{
    key: string;
    range: VideoTrimRange;
  } | null>(null);
  const draftRange = draftOverride?.key === itemTrimKey ? draftOverride.range : savedRange;

  useEffect(() => {
    draftRangeRef.current = {
      start: activeItem.trim_start_sec ?? 0,
      end: activeItem.trim_end_sec ?? activeItem.duration_sec ?? 0,
    };
  }, [activeItem.id, activeItem.trim_start_sec, activeItem.trim_end_sec, activeItem.duration_sec]);

  const handleDraftRangeChange = useCallback(
    (start: number, end: number) => {
      const nextRange: VideoTrimRange = { start, end };
      draftRangeRef.current = nextRange;
      setDraftOverride({ key: itemTrimKey, range: nextRange });
    },
    [itemTrimKey],
  );

  const revisionQuery = imageRevision > 0 ? `?v=${imageRevision}` : "";
  const posterSrc = `${resolveApiUrl(activeItem.thumb_url)}${revisionQuery}`;
  const mediaSrc = activeItem.media_url
    ? `${resolveApiUrl(activeItem.media_url)}${revisionQuery}`
    : undefined;

  const displayFrames = activeItem.effective_frame_count ?? activeItem.frame_count;
  const isExcluded = activeItem.status === "excluded";
  const hasBadges = isExcluded || activeItem.is_low_res;

  return (
    <div className="space-y-3.5">
      {mediaSrc && (
        <VideoPlayer
          key={mediaSrc}
          videoRef={videoRef}
          src={mediaSrc}
          poster={posterSrc}
          width={activeItem.width}
          height={activeItem.height}
          fps={activeItem.fps}
          frameCount={activeItem.frame_count}
          durationHint={activeItem.duration_sec}
          trimRange={draftRange}
          compact
          videoClassName="max-h-48"
          onTimeUpdate={(el) => {
            if (!loopTrim || el.paused) return;
            const { start, end } = draftRangeRef.current;
            if (end > start && (el.currentTime < start || el.currentTime >= end)) {
              el.currentTime = start;
            }
          }}
        />
      )}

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
          </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5 rounded-lg border border-border/60 bg-muted/25 px-3 py-2.5 text-[11px]">
        <dt className="text-muted-foreground">Resolution</dt>
        <dd className="text-right font-medium tabular-nums">
          {activeItem.width}×{activeItem.height}
        </dd>
        <dt className="text-muted-foreground">Duration</dt>
        <dd className="text-right tabular-nums">
          {formatDurationSec(activeItem.effective_duration_sec ?? activeItem.duration_sec)}
        </dd>
        <dt className="text-muted-foreground">FPS</dt>
        <dd className="text-right tabular-nums">{formatFps(activeItem.fps)}</dd>
        {displayFrames !== null && displayFrames !== undefined && displayFrames > 0 && (
          <>
            <dt className="text-muted-foreground">Frames</dt>
            <dd className="text-right tabular-nums">{displayFrames}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Bucket</dt>
        <dd className="text-right tabular-nums">{activeItem.bucket_label}</dd>
        <dt className="text-muted-foreground">File Size</dt>
        <dd className="text-right tabular-nums">{formatFileSize(activeItem.file_size)}</dd>
      </dl>

      <VideoTrimControls
        key={`${activeItem.id}:${activeItem.trim_start_sec ?? 0}:${activeItem.trim_end_sec ?? activeItem.duration_sec ?? 0}:${activeItem.duration_sec ?? 0}`}
        activeItem={activeItem}
        videoRef={videoRef}
        loopTrim={loopTrim}
        onLoopTrimChange={setLoopTrim}
        onDraftRangeChange={handleDraftRangeChange}
        onSaveTrim={onSaveVideoTrim}
        onResetTrim={onResetVideoTrim}
        onApplyTrim={onApplyVideoTrim}
        onRevertOriginal={onRevertVideoOriginal}
      />

      <div className="space-y-1.5">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-full"
          onClick={() => onExpandPlayer(activeItem)}
        >
          <Maximize2 className="size-3.5" />
          Open Video Editor
        </Button>
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onExtractKeyframes(activeItem)}
          >
            <Images className="size-3.5" />
            Keyframes
          </Button>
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
        </div>
      </div>
    </div>
  );
}
