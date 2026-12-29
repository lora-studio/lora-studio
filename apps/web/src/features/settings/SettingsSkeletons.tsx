import { SkeletonRegion } from "@/components/SkeletonRegion";
import { FieldGroup, FieldSeparator } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";

export function DiskSpaceBadgeSkeleton() {
  return (
    <SkeletonRegion
      label="Checking disk space..."
      className="space-y-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Skeleton className="size-3.5 rounded-sm" />
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-4 w-24 rounded-full" />
        </div>
        <Skeleton className="h-3.5 w-32" />
      </div>
      <Skeleton className="h-2.5 w-full rounded-full" />
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3 w-18" />
      </div>
    </SkeletonRegion>
  );
}

export function HuggingFaceSettingsSkeleton() {
  return (
    <SkeletonRegion label="Loading Hugging Face settings...">
      <FieldGroup>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 flex-1 rounded-md" />
            <Skeleton className="h-8 w-16 rounded-md" />
          </div>
          <div className="space-y-1.5 pt-0.5">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>

        <FieldSeparator />

        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-3/4" />
          </div>
          <Skeleton className="h-5 w-9 shrink-0 rounded-full" />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-48" />
            <Skeleton className="h-3 w-11/12" />
          </div>
          <Skeleton className="h-5 w-9 shrink-0 rounded-full" />
        </div>
      </FieldGroup>
    </SkeletonRegion>
  );
}

export function ModelCatalogSkeleton() {
  return (
    <SkeletonRegion label="Loading model catalog status..." className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-4 w-40" />
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-8 w-24 rounded-md" />
          <Skeleton className="h-8 w-28 rounded-md" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <Skeleton className="h-5 w-20 rounded-full" />
        <Skeleton className="h-5 w-18 rounded-full" />
        <Skeleton className="h-5 w-18 rounded-full" />
        <Skeleton className="h-5 w-18 rounded-full" />
        <Skeleton className="h-5 w-16 rounded-full" />
        <Skeleton className="ml-auto h-3.5 w-28" />
      </div>
      <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="h-3 w-5/6" />
        </div>
        <Skeleton className="h-5 w-9 shrink-0 rounded-full" />
      </div>
      <div className="flex items-center gap-1.5">
        <Skeleton className="h-8 flex-1 rounded-md" />
        <Skeleton className="h-8 w-14 rounded-md" />
        <Skeleton className="h-8 w-14 rounded-md" />
      </div>
      <Skeleton className="h-3 w-2/3" />
    </SkeletonRegion>
  );
}

export function ModelsRegistrySkeleton() {
  return (
    <SkeletonRegion label="Loading local model registry..." className="space-y-4">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-4 w-36" />
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 w-28 rounded-md" />
            <Skeleton className="h-8 w-22 rounded-md" />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-8 flex-1 rounded-md" />
          <Skeleton className="h-8 w-20 rounded-md" />
          <Skeleton className="h-8 w-16 rounded-md" />
        </div>
        <div className="space-y-1.5 pt-1">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-3 w-3/4" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-9 rounded-full" />
                <Skeleton className="size-7 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <FieldSeparator />

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <div className="space-y-1.5">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-3 rounded-md border bg-background px-3 py-2"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function StorageCleanupSkeleton() {
  return (
    <SkeletonRegion label="Scanning storage usage...">
      <FieldGroup>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-7 w-20 rounded-md" />
          </div>
          <DiskSpaceBadgeSkeleton />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="space-y-1.5 rounded-lg border bg-muted/20 px-3 py-2.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>

        <FieldSeparator />

        <div className="space-y-2.5 rounded-lg border bg-muted/15 p-3">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-7 w-24 rounded-md" />
          </div>
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-8 w-full rounded-md" />
        </div>

        <FieldSeparator />

        <div className="space-y-2.5 rounded-lg border bg-muted/15 p-3">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-7 w-24 rounded-md" />
          </div>
          <Skeleton className="h-3 w-2/3" />
        </div>
      </FieldGroup>
    </SkeletonRegion>
  );
}

export function ManagedModelsDirSkeleton() {
  return (
    <SkeletonRegion label="Loading model cache location..." className="space-y-2.5">
      <div className="flex items-center gap-1.5">
        <Skeleton className="h-8 flex-1 rounded-md" />
        <Skeleton className="h-8 w-20 rounded-md" />
        <Skeleton className="h-8 w-14 rounded-md" />
      </div>
      <DiskSpaceBadgeSkeleton />
      <div className="space-y-1">
        <Skeleton className="h-3 w-5/6" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </SkeletonRegion>
  );
}

export function RemoteClientSkeleton() {
  return (
    <SkeletonRegion label="Loading remote GPU configuration...">
      <FieldGroup>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-6 w-24 rounded-md" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 flex-1 rounded-md" />
            <Skeleton className="h-8 w-16 rounded-md" />
          </div>
          <Skeleton className="h-3 w-4/5" />
        </div>

        <FieldSeparator />

        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-44" />
            <Skeleton className="h-3 w-5/6" />
          </div>
          <Skeleton className="h-5 w-9 shrink-0 rounded-full" />
        </div>

        <FieldSeparator />

        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-8 w-full rounded-md" />
        </div>

        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="h-8 w-full rounded-md" />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <Skeleton className="h-8 w-full rounded-md" />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Skeleton className="h-8 w-32 rounded-md" />
          <Skeleton className="h-8 w-28 rounded-md" />
        </div>
      </FieldGroup>
    </SkeletonRegion>
  );
}

export function RemoteHostSkeleton() {
  return (
    <SkeletonRegion label="Loading host access key settings...">
      <FieldGroup>
        <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 flex-1 rounded-md" />
            <Skeleton className="h-8 w-20 rounded-md" />
          </div>
        </div>

        <FieldSeparator />

        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-48" />
          <Skeleton className="h-8 w-full rounded-md" />
        </div>

        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-8 w-full rounded-md" />
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <Skeleton className="h-7 w-28 rounded-md" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-28 rounded-md" />
            <Skeleton className="h-8 w-36 rounded-md" />
          </div>
        </div>
      </FieldGroup>
    </SkeletonRegion>
  );
}
