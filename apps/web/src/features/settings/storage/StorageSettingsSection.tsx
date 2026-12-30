import { Eraser, FolderOpen } from "lucide-react";
import { useCallback, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { StorageSettingsTab } from "@/features/settings/sections/settings-helpers";
import { StorageCleanupSection } from "@/features/settings/storage-cleanup/StorageCleanupSection";
import { useStorageOverview } from "@/features/settings/storage-cleanup/useStorageOverview";
import type { AppSettingsResponse, HealthResponse } from "@/lib/api";
import { StorageLocationsTab } from "./StorageLocationsTab";

interface StorageSettingsSectionProps {
  backendReady: boolean;
  health: HealthResponse | null;
  settings: AppSettingsResponse | null;
  onSettingsChange: (updated: AppSettingsResponse) => void;
  initialTab?: StorageSettingsTab;
  onBusyChange?: (busy: boolean) => void;
  footerPortalTarget?: HTMLElement | null;
  onCustomFooterChange?: (active: boolean) => void;
}

export function StorageSettingsSection({
  backendReady,
  health,
  settings,
  onSettingsChange,
  initialTab = "cleanup",
  onBusyChange,
  footerPortalTarget,
  onCustomFooterChange,
}: StorageSettingsSectionProps) {
  const [activeTab, setActiveTab] = useState<StorageSettingsTab>(initialTab);
  const [locationsBusy, setLocationsBusy] = useState(false);
  const [movePanelOpen, setMovePanelOpen] = useState(false);
  const storageOverview = useStorageOverview(backendReady);

  const handleBusyChange = useCallback(
    (busy: boolean) => {
      setLocationsBusy(busy);
      onBusyChange?.(busy);
    },
    [onBusyChange],
  );

  const handleCustomFooterChange = useCallback(
    (active: boolean) => {
      setMovePanelOpen(active);
      onCustomFooterChange?.(active);
    },
    [onCustomFooterChange],
  );

  return (
    <Tabs
      value={activeTab}
      onValueChange={(next) => {
        if (locationsBusy) return;
        if (next === "cleanup" || next === "locations") setActiveTab(next);
      }}
      className="space-y-4"
    >
      {!movePanelOpen && (
        <TabsList aria-label="Storage sections" className="grid w-full grid-cols-2">
          <TabsTrigger value="cleanup" disabled={locationsBusy} className="gap-1.5 text-xs">
            <Eraser className="size-3.5" aria-hidden="true" />
            Cleanup
          </TabsTrigger>
          <TabsTrigger value="locations" className="gap-1.5 text-xs">
            <FolderOpen className="size-3.5" aria-hidden="true" />
            Locations &amp; Trash
          </TabsTrigger>
        </TabsList>
      )}

      <TabsContent value="cleanup" className="mt-0">
        <StorageCleanupSection backendReady={backendReady} storageOverview={storageOverview} />
      </TabsContent>

      <TabsContent value="locations" className="mt-0">
        <StorageLocationsTab
          backendReady={backendReady}
          health={health}
          settings={settings}
          onSettingsChange={onSettingsChange}
          onBusyChange={handleBusyChange}
          footerPortalTarget={footerPortalTarget}
          onCustomFooterChange={handleCustomFooterChange}
          onLocationsChanged={() => {
            if (backendReady) void storageOverview.refresh();
          }}
        />
      </TabsContent>
    </Tabs>
  );
}
