import { AlertCircle, FolderOpen } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ManagedModelsDirSkeleton } from "@/features/settings/SettingsSkeletons";
import { CompactDiskPill, DiskSpaceBadge } from "@/features/settings/models-storage/DiskSpaceBadge";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { canPickNativeFolder } from "@/lib/runtime/folder-picker";
import { useManagedModelsDir } from "./useManagedModelsDir";

interface ManagedModelsDirFieldProps {
  backendReady: boolean;
  onSaved?: () => void;
}

export function ManagedModelsDirField({ backendReady, onSaved }: ManagedModelsDirFieldProps) {
  const {
    managedModelsDir,
    effectiveHfHome,
    diskUsage,
    loading,
    error,
    managedInput,
    setManagedInput,
    savingManaged,
    managedDirty,
    probedDisk,
    probingDisk,
    handleBrowseManagedDir,
    handleSaveManagedDir,
    handleResetManagedDir,
  } = useManagedModelsDir({ backendReady, onSaved });

  const showBrowse = canPickNativeFolder();
  const isProbingSelected = managedDirty && Boolean(managedInput.trim());
  const controlsDisabled = !backendReady || loading || savingManaged;
  const showSkeleton = useDelayedPending(loading && !effectiveHfHome);

  return (
    <Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor="settings-managed-models-dir" className="text-xs font-medium">
          Managed Model Cache (HF_HOME)
        </FieldLabel>
        {backendReady && <CompactDiskPill disk={diskUsage} loading={loading} />}
      </div>

      {!backendReady ? (
        <FieldDescription className="text-xs">
          Connect to the local backend to configure the managed Hugging Face model cache folder.
        </FieldDescription>
      ) : loading && !effectiveHfHome ? (
        showSkeleton ? (
          <ManagedModelsDirSkeleton />
        ) : (
          <div className="min-h-[84px]" aria-hidden="true" />
        )
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            <Input
              id="settings-managed-models-dir"
              value={managedInput}
              disabled={controlsDisabled}
              onChange={(e) => setManagedInput(e.target.value)}
              placeholder={effectiveHfHome ?? "~/.cache/huggingface"}
              className="flex-1 font-mono text-xs"
              spellCheck={false}
            />
            {showBrowse && (
              <Button
                type="button"
                size="default"
                variant="outline"
                className="text-xs"
                disabled={controlsDisabled}
                onClick={() => void handleBrowseManagedDir()}
              >
                <FolderOpen className="size-3.5" />
                Browse
              </Button>
            )}
            <Button
              type="button"
              size="default"
              variant="outline"
              className="text-xs"
              disabled={controlsDisabled || !managedDirty}
              onClick={() => void handleSaveManagedDir()}
            >
              {savingManaged && <Spinner className="size-3.5" />}
              Save
            </Button>
            {managedModelsDir && (
              <Button
                type="button"
                size="default"
                variant="ghost"
                className="text-xs"
                disabled={controlsDisabled}
                onClick={() => void handleResetManagedDir()}
              >
                Reset
              </Button>
            )}
          </div>
          {isProbingSelected && (
            <DiskSpaceBadge disk={probedDisk} label="Selected drive" loading={probingDisk} />
          )}
          <FieldDescription className="text-xs leading-relaxed">
            Active cache:{" "}
            <code className="break-all">{effectiveHfHome ?? "~/.cache/huggingface"}</code>. Stored
            outside the app binary so weights persist across updates and stay shared with{" "}
            <code>diffusers</code> and <code>ai-toolkit</code>.
          </FieldDescription>
        </>
      )}

      {error && (
        <Alert variant="destructive" className="mt-2">
          <AlertCircle className="size-3.5" />
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
    </Field>
  );
}
