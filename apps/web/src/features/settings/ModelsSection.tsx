import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldGroup, FieldSeparator } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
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

  if (loading && !storage) {
    return (
      <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
        <Spinner className="mr-2 size-4" />
        Loading model registry...
      </div>
    );
  }

  return (
    <FieldGroup>
      {/* 1. Declarative Model Catalog & Community Registry */}
      <ModelCatalogField backendReady={backendReady} />

      <FieldSeparator />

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

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-3.5" />
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
    </FieldGroup>
  );
}
