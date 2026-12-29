import { SkeletonRegion } from "@/components/SkeletonRegion";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import type { GalleryDisplayMode } from "@/features/dataset/gallery/galleryTypes";

export function ProjectsGridSkeleton() {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <SkeletonRegion
        label="Loading projects..."
        className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Skeleton className="h-7 w-24" />
              <Skeleton className="h-5 w-8 rounded-full" />
            </div>
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="size-7 rounded-lg" />
            <Skeleton className="h-7 w-36 rounded-lg" />
            <Skeleton className="h-7 w-28 rounded-lg" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-64 max-w-full rounded-lg" />
          <Skeleton className="h-8 w-44 rounded-lg" />
          <Skeleton className="h-8 w-36 rounded-lg" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <Card key={idx} size="sm">
              <CardHeader className="space-y-2 pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Skeleton className="h-5 w-16 rounded-full" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Skeleton className="size-6 rounded-md" />
                    <Skeleton className="size-6 rounded-md" />
                  </div>
                </div>
                <div className="space-y-1">
                  <Skeleton className="h-4.5 w-3/5" />
                  <Skeleton className="h-3.5 w-2/5" />
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-0">
                <div className="grid grid-cols-4 gap-1">
                  {[0, 1, 2, 3].map((stageIdx) => (
                    <div key={stageIdx} className="space-y-1">
                      <Skeleton className="h-1 w-full rounded-full" />
                      <Skeleton className="h-2.5 w-9" />
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-3.5 w-36" />
                  <Skeleton className="h-4.5 w-18 rounded-full" />
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2">
                  <Skeleton className="h-3 w-12" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </SkeletonRegion>
    </ScrollArea>
  );
}

interface DatasetGallerySkeletonProps {
  modality?: "image" | "video";
  tileSize: number;
  displayMode?: GalleryDisplayMode;
}

export function DatasetGallerySkeleton({
  modality = "image",
  tileSize,
  displayMode = "caption",
}: DatasetGallerySkeletonProps) {
  const minWidth = Math.max(modality === "video" ? 190 : 130, tileSize);
  const ratio = modality === "video" ? 16 / 9 : 1;

  return (
    <SkeletonRegion
      label="Loading dataset items..."
      className="h-full overflow-hidden p-3 sm:p-4 [scrollbar-gutter:stable]"
    >
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${minWidth}px, 1fr))` }}
      >
        {Array.from({ length: 12 }, (_, idx) => (
          <div key={idx} className="flex flex-col">
            <div className="w-full overflow-hidden rounded-md ring-1 ring-inset ring-foreground/10">
              <AspectRatio ratio={ratio} className="w-full">
                <Skeleton className="size-full rounded-none" />
              </AspectRatio>
            </div>
            {displayMode !== "media" && (
              <div className="px-0.5 pt-1.5">
                <Skeleton className="h-[15px] w-3/4" />
                {displayMode === "caption" && <Skeleton className="mt-1 h-[14px] w-1/2" />}
              </div>
            )}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function DatasetPrepareSkeleton() {
  return (
    <SkeletonRegion label="Loading dataset analytics..." className="space-y-5">
      {/* GuidedPipelineCard */}
      <Card size="sm">
        <CardContent className="space-y-3 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Skeleton className="size-4 rounded-sm" />
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-5 w-14 rounded-full" />
              <Skeleton className="h-5 w-18 rounded-full" />
            </div>
            <Skeleton className="h-6 w-24 rounded-md" />
          </div>
          <Skeleton className="h-1.5 w-full rounded-full" />
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="space-y-1.5 rounded-lg border px-3 py-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Top KPI Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <Card key={idx} size="sm">
            <CardContent className="space-y-1.5">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-3.5 w-36 max-w-full" />
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Distribution Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((cardIdx) => (
          <Card key={cardIdx}>
            <CardHeader>
              <Skeleton className="h-4 w-44" />
            </CardHeader>
            <CardContent className="space-y-3">
              {[0, 1, 2].map((rowIdx) => (
                <div key={rowIdx} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3.5 w-16" />
                  </div>
                  <Skeleton className="h-2 w-full rounded-full" />
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Aspect Ratio Buckets */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-6 w-28 rounded-md" />
        </CardHeader>
        <CardContent className="space-y-2.5">
          {[0, 1, 2].map((rowIdx) => (
            <div key={rowIdx} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3.5 w-16" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
          ))}
        </CardContent>
      </Card>
    </SkeletonRegion>
  );
}

export function DatasetWorkspaceSkeleton() {
  return (
    <SkeletonRegion label="Loading workspace..." className="flex h-full min-h-0 flex-col">
      {/* DatasetToolbar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/80 px-3 sm:px-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-24 rounded-lg" />
          <Skeleton className="h-7 w-44 rounded-lg" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-20 rounded-lg" />
          <Skeleton className="size-7 rounded-lg" />
        </div>
      </div>

      {/* DatasetSubbar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/20 px-3 sm:px-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-44 rounded-lg" />
          <Skeleton className="h-7 w-20 rounded-lg" />
          <Skeleton className="h-7 w-20 rounded-lg" />
        </div>
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-7 w-24 rounded-lg" />
          <Skeleton className="size-7 rounded-lg" />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-hidden">
          <DatasetGallerySkeleton modality="image" tileSize={205} displayMode="caption" />
        </div>
        <div className="hidden w-80 shrink-0 flex-col gap-3 border-l bg-card/40 p-4 xl:flex">
          <Skeleton className="h-8 w-full rounded-lg" />
          <Skeleton className="aspect-square w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function PhotoDetailSkeleton({ isVideo = false }: { isVideo?: boolean }) {
  return (
    <SkeletonRegion label="Loading media item..." className="flex h-full min-h-0 flex-col">
      {/* PhotoDetailTopBar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/80 px-3 sm:px-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-20 rounded-lg" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-7 w-20 rounded-lg" />
          <Skeleton className="h-7 w-20 rounded-lg" />
          <Skeleton className="size-7 rounded-lg" />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Stage column */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Stage Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-background/70 px-3 py-1.5">
            <Skeleton className="h-7 w-32 rounded-lg" />
            <Skeleton className="h-7 w-28 rounded-lg" />
          </div>

          {/* Stage Canvas */}
          <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/10 p-6">
            <Skeleton
              className={
                isVideo
                  ? "aspect-video w-full max-w-2xl rounded-lg"
                  : "aspect-[4/3] w-full max-w-2xl rounded-lg"
              }
            />
          </div>

          {/* Filmstrip */}
          <div className="flex h-16 shrink-0 items-center gap-1 overflow-hidden border-t border-border/70 bg-background/85 px-2">
            {Array.from({ length: 10 }, (_, idx) => {
              const isCurrent = idx === 4;
              const thumbClass = isVideo
                ? isCurrent
                  ? "mx-2 h-11 w-16 rounded-md"
                  : "h-10 w-14 rounded-[4px]"
                : isCurrent
                  ? "mx-2 size-11 rounded-md"
                  : "h-10 w-9 rounded-[4px]";
              return <Skeleton key={idx} className={`${thumbClass} shrink-0`} />;
            })}
          </div>
        </div>

        {/* Right Inspector */}
        <div className="hidden w-80 shrink-0 flex-col gap-3 border-l p-4 lg:flex">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-28 w-full rounded-lg" />
          <Skeleton className="h-4 w-32" />
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-5/6" />
            <Skeleton className="h-3.5 w-2/3" />
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
}
