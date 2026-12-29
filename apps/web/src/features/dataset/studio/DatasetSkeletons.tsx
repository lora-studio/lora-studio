import { SkeletonRegion } from "@/components/SkeletonRegion";
import { Skeleton } from "@/components/ui/skeleton";
import type { GalleryAspectMode } from "@/features/dataset/gallery/galleryTypes";

export function ProjectsGridSkeleton() {
  return (
    <SkeletonRegion
      label="Loading projects..."
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 p-6 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-5 w-8 rounded-full" />
          </div>
          <Skeleton className="h-3.5 w-72 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="size-8 rounded-md" />
          <Skeleton className="h-8 w-36 rounded-md" />
          <Skeleton className="h-8 w-28 rounded-md" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-8 w-64 max-w-full rounded-md" />
        <Skeleton className="h-8 w-44 rounded-md" />
        <Skeleton className="h-8 w-36 rounded-md" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="overflow-hidden rounded-xl border bg-card">
            <Skeleton className="aspect-[16/9] w-full rounded-none" />
            <div className="space-y-2.5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-4 w-14 rounded-full" />
              </div>
              <Skeleton className="h-3 w-2/5" />
              <div className="flex items-center justify-between gap-2 pt-1">
                <Skeleton className="h-5 w-24 rounded-full" />
                <Skeleton className="h-7 w-16 rounded-md" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

interface DatasetGallerySkeletonProps {
  tileSize: number;
  aspectMode: GalleryAspectMode;
}

export function DatasetGallerySkeleton({ tileSize, aspectMode }: DatasetGallerySkeletonProps) {
  const minWidth = Math.max(120, tileSize);
  const mediaAspectClass = aspectMode === "square" ? "aspect-square" : "aspect-[4/3]";

  return (
    <SkeletonRegion label="Loading dataset items..." className="h-full overflow-hidden p-3 sm:p-4">
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${minWidth}px, 1fr))` }}
      >
        {Array.from({ length: 12 }, (_, idx) => (
          <div key={idx} className="overflow-hidden rounded-lg border bg-card">
            <Skeleton className={`${mediaAspectClass} w-full rounded-none`} />
            <div className="space-y-1.5 p-2">
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-2.5 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function DatasetPrepareSkeleton() {
  return (
    <SkeletonRegion label="Loading dataset analytics..." className="space-y-4">
      <div className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-64 max-w-full" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-28 rounded-md" />
            <Skeleton className="h-8 w-28 rounded-md" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-5 w-14" />
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-52 w-full rounded-lg" />
        </div>
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-52 w-full rounded-lg" />
        </div>
      </div>

      <div className="space-y-2.5 rounded-xl border bg-card p-4">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
      </div>
    </SkeletonRegion>
  );
}

export function DatasetWorkspaceSkeleton() {
  return (
    <SkeletonRegion label="Loading workspace..." className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="h-7 w-24 rounded-md" />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-hidden">
          <DatasetGallerySkeleton tileSize={180} aspectMode="square" />
        </div>
        <div className="hidden w-80 shrink-0 flex-col gap-3 border-l bg-muted/10 p-4 lg:flex">
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="aspect-square w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-md" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function PhotoDetailSkeleton() {
  return (
    <SkeletonRegion label="Loading media item..." className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-7 w-20 rounded-md" />
          <Skeleton className="h-7 w-20 rounded-md" />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 items-center justify-center bg-muted/10 p-6">
          <Skeleton className="aspect-[4/3] w-full max-w-2xl rounded-lg" />
        </div>
        <div className="hidden w-80 shrink-0 flex-col gap-3 border-l p-4 md:flex">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-28 w-full rounded-md" />
          <Skeleton className="h-4 w-32" />
          <div className="space-y-2">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      </div>
      <div className="flex h-16 shrink-0 items-center gap-2 overflow-hidden border-t px-4">
        {Array.from({ length: 10 }, (_, idx) => (
          <Skeleton key={idx} className="size-11 shrink-0 rounded-md" />
        ))}
      </div>
    </SkeletonRegion>
  );
}
