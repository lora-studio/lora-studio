import { FolderOpen } from "lucide-react";
import { Field, FieldGroup, FieldSeparator, FieldTitle } from "@/components/ui/field";
import { ChangeDataDirDialog } from "@/features/settings/sections/ChangeDataDirDialog";
import { DataDirCard } from "@/features/settings/sections/DataDirCard";
import { TrashSettingsField } from "@/features/settings/sections/TrashSettingsField";
import { useDataDirSettings } from "@/features/settings/sections/useDataDirSettings";
import type { AppSettingsResponse, HealthResponse } from "@/lib/api";
import type { DataDirMigrationMode } from "@/lib/runtime/data-dir";
import { ManagedModelsDirField } from "./ManagedModelsDirField";

interface StorageLocationsTabProps {
  backendReady: boolean;
  health: HealthResponse | null;
  settings: AppSettingsResponse | null;
  onSettingsChange: (updated: AppSettingsResponse) => void;
  onLocationsChanged?: () => void;
}

export function StorageLocationsTab({
  backendReady,
  health,
  settings,
  onSettingsChange,
  onLocationsChanged,
}: StorageLocationsTabProps) {
  const dataDir = useDataDirSettings({ health, backendReady });

  const handleConfirmMigration = async (targetDir: string, mode: DataDirMigrationMode) => {
    await dataDir.runMigration(targetDir, mode);
    onLocationsChanged?.();
  };

  const handleCleanupPrevious = async () => {
    await dataDir.handleCleanupPrevious();
    onLocationsChanged?.();
  };

  return (
    <>
      <FieldGroup>
        <Field>
          <FieldTitle className="flex items-center gap-1.5 text-xs">
            <FolderOpen className="size-3.5 text-muted-foreground" aria-hidden="true" />
            Data Directory
          </FieldTitle>
          <div className="mt-1">
            {dataDir.activeDataDir ? (
              <DataDirCard
                dataDir={dataDir.activeDataDir}
                dataDirInfo={dataDir.dataDirInfo}
                diskUsage={dataDir.diskUsage}
                loadingDisk={dataDir.loadingDisk}
                isDesktop={dataDir.isDesktop}
                backendReady={backendReady}
                cleaningUp={dataDir.cleaningUp}
                dismissing={dataDir.dismissing}
                onOpenChangeDialog={() => void dataDir.openChangeDialog()}
                onCleanupPrevious={() => void handleCleanupPrevious()}
                onDismissPrevious={() => void dataDir.handleDismissPrevious()}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                Data directory details will appear once the backend is connected.
              </p>
            )}
          </div>
        </Field>

        <FieldSeparator />

        <ManagedModelsDirField backendReady={backendReady} onSaved={onLocationsChanged} />

        <FieldSeparator />

        <TrashSettingsField
          backendReady={backendReady}
          settings={settings}
          onSettingsChange={onSettingsChange}
        />
      </FieldGroup>

      <ChangeDataDirDialog
        open={dataDir.dialogOpen}
        onOpenChange={dataDir.setDialogOpen}
        dataDirInfo={dataDir.dataDirInfo}
        prep={dataDir.prep}
        preparing={dataDir.preparing}
        migrating={dataDir.migrating}
        progress={dataDir.progress}
        error={dataDir.migrationError}
        onConfirm={handleConfirmMigration}
      />
    </>
  );
}
