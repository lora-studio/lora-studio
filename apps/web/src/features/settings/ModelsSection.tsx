import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldGroup, FieldSeparator } from "@/components/ui/field";
import { ModelsRegistrySkeleton } from "@/features/settings/SettingsSkeletons";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { ExternalModelFoldersField } from "./models-storage/ExternalModelFoldersField";
import { IndexedModelsListField } from "./models-storage/IndexedModelsListField";
import { ModelCatalogField } from "./models-storage/ModelCatalogField";
import { useModelsStorage } from "./models-storage/useModelsStorage";

interface ModelsSectionProps {
  backendReady: boolean;
}

export function ModelsSection({ backendReady }: ModelsSectionProps) {
  const {
    storage,
    loading,
    error,
    newPathInput,
    setNewPathInput,
    addingPath,
    discovering,
    scanning,
    busyPathIds,
    handleBrowseExternalPath,
    handleAddPath,
    handleDiscover,
    handleRescan,
    handleTogglePath,
    handleRemovePath,
  } = useModelsStorage(backendReady);
  const showRegistrySkeleton = useDelayedPending(loading && !storage);

  if (!backendReady) {
    return (
      <Alert>
        <AlertCircle className="size-3.5" />
        <AlertDescription className="text-xs">
          Model catalog and local index become available once the local backend is connected.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <FieldGroup>
      {/* 1. Declarative Model Catalog & Community Registry (loads in parallel, no waterfall) */}
      <ModelCatalogField backendReady={backendReady} />

      <FieldSeparator />

      {loading && !storage ? (
        showRegistrySkeleton ? (
          <ModelsRegistrySkeleton />
        ) : null
      ) : (
        <>
          {/* 2. External Search Paths (Hybrid Virtual Registry — no symlinks) */}
          <ExternalModelFoldersField
            paths={storage?.paths ?? []}
            newPathInput={newPathInput}
            onNewPathInputChange={setNewPathInput}
            addingPath={addingPath}
            discovering={discovering}
            scanning={scanning}
            busyPathIds={busyPathIds}
            onDiscover={() => void handleDiscover()}
            onRescan={() => void handleRescan()}
            onAddPath={() => void handleAddPath()}
            onBrowsePath={() => void handleBrowseExternalPath()}
            onTogglePath={(pathId, enabled) => void handleTogglePath(pathId, enabled)}
            onRemovePath={(pathId) => void handleRemovePath(pathId)}
          />

          <FieldSeparator />

          {/* 3. Virtual Model Registry (Header-indexed models) */}
          <IndexedModelsListField
            models={storage?.models ?? []}
            totalModels={storage?.total_models ?? 0}
            totalSizeBytes={storage?.total_size_bytes ?? 0}
          />
        </>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-3.5" />
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
    </FieldGroup>
  );
}
