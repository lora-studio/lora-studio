import { Film, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { VideoPlayer } from "@/components/video-player";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import { resolveApiUrl, type SampleImage } from "@/lib/api";

export interface ExportPreviewSample {
  jobName: string;
  sample: SampleImage;
}

function isVideoSample(sample: SampleImage): boolean {
  if (sample.media_type === "video") return true;
  const low = sample.filename.toLowerCase();
  return low.endsWith(".mp4") || low.endsWith(".webm");
}

interface ExportRunSampleGridProps {
  jobName: string;
  samples: SampleImage[];
  onSelectSample: (preview: ExportPreviewSample) => void;
}

export function ExportRunSampleGrid({
  jobName,
  samples,
  onSelectSample,
}: ExportRunSampleGridProps) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {samples.slice(0, 8).map((sample) => {
        const isVideo = isVideoSample(sample);
        const src = resolveApiUrl(sample.url);
        return (
          <button
            key={sample.filename}
            type="button"
            onClick={() => onSelectSample({ jobName, sample })}
            className="group relative cursor-pointer overflow-hidden rounded-lg border border-border/80 bg-muted/30 text-left transition hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {isVideo ? (
              <>
                <video
                  src={src}
                  preload="metadata"
                  muted
                  playsInline
                  className="aspect-square w-full bg-black object-cover"
                />
                <div className="pointer-events-none absolute top-1.5 right-1.5">
                  <Badge className="h-4.5 gap-1 border-0 bg-black/75 px-1.5 text-[10px] text-white backdrop-blur-xs">
                    <Film className="size-2.5" aria-hidden="true" />
                    Video
                  </Badge>
                </div>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15 opacity-80 transition group-hover:opacity-100">
                  <span className="flex size-8 items-center justify-center rounded-full bg-black/65 text-white shadow">
                    <Play className="size-4 translate-x-0.5" aria-hidden="true" />
                  </span>
                </div>
              </>
            ) : (
              <img
                src={src}
                alt={`${jobName} sample${sample.step !== null && sample.step !== undefined ? ` step ${sample.step}` : ""}`}
                className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105"
                loading="lazy"
              />
            )}
            {sample.step !== null && sample.step !== undefined && (
              <span className="absolute right-1.5 bottom-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white backdrop-blur-xs">
                Step {sample.step}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface ExportSamplePreviewDialogProps {
  previewSample: ExportPreviewSample | null;
  onClose: () => void;
}

export function ExportSamplePreviewDialog({
  previewSample,
  onClose,
}: ExportSamplePreviewDialogProps) {
  const displayPreviewSample = useRetainedValue(previewSample);

  return (
    <Dialog
      open={Boolean(previewSample)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        {displayPreviewSample && (
          <>
            <DialogHeader>
              <DialogTitle className="truncate text-sm">{displayPreviewSample.jobName}</DialogTitle>
              <DialogDescription className="truncate text-xs tabular-nums">
                {displayPreviewSample.sample.filename}
                {displayPreviewSample.sample.step !== null &&
                displayPreviewSample.sample.step !== undefined
                  ? ` · Step ${displayPreviewSample.sample.step}`
                  : ""}
              </DialogDescription>
            </DialogHeader>
            {isVideoSample(displayPreviewSample.sample) ? (
              <VideoPlayer
                key={displayPreviewSample.sample.url}
                src={resolveApiUrl(displayPreviewSample.sample.url)}
                width={832}
                height={480}
                autoPlay
                defaultLoop
                videoClassName="max-h-[65vh]"
              />
            ) : (
              <div className="overflow-hidden rounded-lg border bg-muted/40 dark:bg-black/50">
                <img
                  src={resolveApiUrl(displayPreviewSample.sample.url)}
                  alt={displayPreviewSample.sample.filename}
                  className="max-h-[70dvh] w-full object-contain"
                />
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
