import { SkeletonRegion } from "@/components/SkeletonRegion";
import { Field, FieldContent, FieldGroup, FieldSeparator } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";

export function DiskSpaceBadgeSkeleton() {
  return (
    <SkeletonRegion
      label="Checking disk space..."
      className="min-h-[84px] space-y-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Skeleton className="size-3.5 rounded-sm" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-24 rounded-full" />
        </div>
        <Skeleton className="h-4 w-32" />
      </div>
      <Skeleton className="h-2.5 w-full rounded-full" />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-3.5 w-16" />
        <Skeleton className="h-3.5 w-18" />
      </div>
    </SkeletonRegion>
  );
}

export function HuggingFaceSettingsSkeleton() {
  return (
    <SkeletonRegion label="Loading Hugging Face settings...">
      <FieldGroup>
        <Field>
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 flex-1 rounded-lg" />
            <Skeleton className="h-7 w-16 rounded-lg" />
          </div>
          <div className="space-y-1.5 pt-0.5">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-2/5" />
          </div>
        </Field>

        <FieldSeparator />

        <Field orientation="horizontal" className="justify-between gap-4">
          <FieldContent>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-1 h-3.5 w-full" />
            <Skeleton className="h-3.5 w-3/4" />
          </FieldContent>
          <Skeleton className="h-[18px] w-8 shrink-0 rounded-full" />
        </Field>

        <Field orientation="horizontal" className="justify-between gap-4">
          <FieldContent>
            <Skeleton className="h-4 w-48" />
            <Skeleton className="mt-1 h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-2/3" />
          </FieldContent>
          <Skeleton className="h-[18px] w-8 shrink-0 rounded-full" />
        </Field>
      </FieldGroup>
    </SkeletonRegion>
  );
}

export function ModelCatalogSkeleton() {
  return (
    <SkeletonRegion label="Loading model catalog status...">
      <Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-4 w-40" />
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-7 w-24 rounded-lg" />
            <Skeleton className="h-7 w-28 rounded-lg" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <Skeleton className="h-[18px] w-20 rounded-full" />
          <Skeleton className="h-[18px] w-18 rounded-full" />
          <Skeleton className="h-[18px] w-18 rounded-full" />
          <Skeleton className="h-[18px] w-18 rounded-full" />
          <Skeleton className="h-[18px] w-16 rounded-full" />
          <Skeleton className="ml-auto h-3.5 w-28" />
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2">
          <div className="min-w-0 flex-1 space-y-1">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </div>
          <Skeleton className="h-[18px] w-8 shrink-0 rounded-full" />
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <Skeleton className="h-8 flex-1 rounded-lg" />
          <Skeleton className="h-7 w-14 rounded-lg" />
          <Skeleton className="h-7 w-14 rounded-lg" />
        </div>
        <Skeleton className="h-4 w-3/4" />
      </Field>
    </SkeletonRegion>
  );
}

export function ModelsRegistrySkeleton() {
  return (
    <SkeletonRegion label="Loading local model registry...">
      <FieldGroup>
        {/* ExternalModelFoldersField */}
        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3.5 w-80 max-w-full" />
              <Skeleton className="h-3.5 w-56 max-w-full" />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Skeleton className="h-7 w-28 rounded-lg" />
              <Skeleton className="h-7 w-20 rounded-lg" />
            </div>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <Skeleton className="h-8 flex-1 rounded-lg" />
            <Skeleton className="h-7 w-20 rounded-lg" />
            <Skeleton className="h-7 w-16 rounded-lg" />
          </div>
          <div className="mt-2 space-y-1.5">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-16 rounded-full" />
                    <Skeleton className="h-4 w-14 rounded-full" />
                  </div>
                  <Skeleton className="mt-1 h-3.5 w-3/4" />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Skeleton className="h-[18px] w-8 rounded-full" />
                  <Skeleton className="size-7 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </Field>

        <FieldSeparator />

        {/* IndexedModelsListField */}
        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-[18px] w-20 rounded-full" />
            </div>
          </div>
          <div className="space-y-1">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-2/3" />
          </div>
          <div className="mt-2 space-y-1.5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-4 w-52 max-w-full" />
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <Skeleton className="h-4 w-12 rounded-full" />
                    <Skeleton className="h-4 w-12 rounded-full" />
                    <Skeleton className="h-4 w-10 rounded-full" />
                    <Skeleton className="h-3.5 w-14" />
                  </div>
                </div>
                <Skeleton className="size-7 shrink-0 rounded-lg" />
              </div>
            ))}
          </div>
        </Field>
      </FieldGroup>
    </SkeletonRegion>
  );
}

export function StorageCleanupSkeleton() {
  return (
    <SkeletonRegion label="Scanning storage usage...">
      <FieldGroup>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-7 w-20 rounded-lg" />
          </div>
          <DiskSpaceBadgeSkeleton />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="rounded-lg border bg-muted/20 px-3 py-2.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="mt-0.5 h-5 w-20" />
              <Skeleton className="mt-0.5 h-3.5 w-16" />
            </div>
          ))}
        </div>

        <FieldSeparator />

        {/* QuickCleanCard */}
        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </div>
            <Skeleton className="h-7 w-32 rounded-lg" />
          </div>
          <div className="mt-2 divide-y rounded-lg border bg-muted/15">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Skeleton className="mt-0.5 size-4 shrink-0 rounded-sm" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3.5 w-4/5" />
                  </div>
                </div>
                <Skeleton className="h-4 w-12 shrink-0" />
              </div>
            ))}
          </div>
        </Field>

        <FieldSeparator />

        {/* JobArtifactsCleanCard */}
        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
            <Skeleton className="h-7 w-28 rounded-lg" />
          </div>
          <div className="mt-2 divide-y rounded-lg border bg-muted/15">
            {[0, 1].map((idx) => (
              <div key={idx} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Skeleton className="mt-0.5 size-4 shrink-0 rounded-sm" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <Skeleton className="h-4 w-48 max-w-full" />
                    <Skeleton className="h-3.5 w-5/6" />
                  </div>
                </div>
                <Skeleton className="h-4 w-12 shrink-0" />
              </div>
            ))}
          </div>
        </Field>

        <FieldSeparator />

        {/* CachedModelsCleanupCard */}
        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
            <Skeleton className="h-7 w-28 rounded-lg" />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {[0, 1, 2, 3].map((idx) => (
                <Skeleton key={idx} className="h-7 w-14 rounded-lg" />
              ))}
            </div>
            <Skeleton className="h-7 w-36 rounded-lg" />
          </div>
          <div className="mt-2 divide-y rounded-lg border bg-muted/15">
            <div className="flex items-center justify-between px-3 py-2">
              <Skeleton className="h-3.5 w-36" />
              <Skeleton className="h-3.5 w-8" />
            </div>
            {[0, 1].map((idx) => (
              <div key={idx} className="flex items-start justify-between gap-3 px-3 py-2">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Skeleton className="mt-0.5 size-4 shrink-0 rounded-sm" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <Skeleton className="h-4 w-52 max-w-full" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                </div>
                <Skeleton className="h-4 w-12 shrink-0" />
              </div>
            ))}
          </div>
        </Field>
      </FieldGroup>
    </SkeletonRegion>
  );
}

export function ManagedModelsDirSkeleton() {
  return (
    <SkeletonRegion label="Loading model cache location..." className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <Skeleton className="h-8 flex-1 rounded-lg" />
        <Skeleton className="h-7 w-20 rounded-lg" />
        <Skeleton className="h-7 w-14 rounded-lg" />
      </div>
      <DiskSpaceBadgeSkeleton />
      <div className="space-y-1">
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
    </SkeletonRegion>
  );
}

export function RemoteClientSkeleton({ showWsl2Card = false }: { showWsl2Card?: boolean }) {
  return (
    <SkeletonRegion label="Loading remote GPU configuration...">
      <FieldGroup>
        {showWsl2Card && (
          <>
            <div className="flex items-center gap-2 rounded-xl border bg-muted/20 px-3.5 py-2.5">
              <Skeleton className="size-3.5 shrink-0 rounded-sm" />
              <Skeleton className="size-3.5 shrink-0 rounded-sm" />
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-5 w-24 rounded-full" />
            </div>
            <FieldSeparator />
          </>
        )}

        <Field>
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-6 w-24 rounded-md" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 flex-1 rounded-lg" />
            <Skeleton className="h-7 w-16 rounded-lg" />
          </div>
          <div className="space-y-1">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-3/4" />
          </div>
        </Field>

        <FieldSeparator />

        <Field orientation="horizontal" className="items-center justify-between gap-4">
          <FieldContent>
            <Skeleton className="h-4 w-44" />
            <Skeleton className="mt-1 h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-2/3" />
          </FieldContent>
          <Skeleton className="h-[18px] w-8 shrink-0 rounded-full" />
        </Field>

        <FieldSeparator />

        <Field>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-full rounded-lg" />
          <div className="space-y-1">
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-2/5" />
          </div>
        </Field>

        <Field>
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-8 w-full rounded-lg" />
        </Field>

        <Field>
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <Skeleton className="h-8 w-full rounded-lg" />
          <div className="space-y-1">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-3/5" />
          </div>
        </Field>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Skeleton className="h-7 w-32 rounded-lg" />
          <Skeleton className="h-7 w-28 rounded-lg" />
        </div>
      </FieldGroup>
    </SkeletonRegion>
  );
}

export function RemoteHostSkeleton() {
  return (
    <SkeletonRegion label="Loading host access key settings...">
      <FieldGroup>
        <div className="space-y-1.5 rounded-lg border bg-muted/20 px-3 py-2.5">
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>

        <Field>
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 flex-1 rounded-lg" />
            <Skeleton className="h-7 w-20 rounded-lg" />
          </div>
        </Field>

        <FieldSeparator />

        <Field>
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-8 w-full rounded-lg" />
          <div className="space-y-1">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
        </Field>

        <Field>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-full rounded-lg" />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Skeleton className="h-6 w-28 rounded-md" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-7 w-28 rounded-lg" />
            <Skeleton className="h-7 w-36 rounded-lg" />
          </div>
        </div>

        <div className="space-y-1.5 rounded-lg border border-dashed bg-muted/15 px-3 py-2">
          <Skeleton className="h-3.5 w-56" />
          <Skeleton className="h-3.5 w-72 max-w-full" />
        </div>
      </FieldGroup>
    </SkeletonRegion>
  );
}
