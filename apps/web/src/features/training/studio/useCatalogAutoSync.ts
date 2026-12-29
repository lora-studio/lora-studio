import { useEffect } from "react";
import { api } from "@/lib/api";
import { MODEL_CATALOG_CHANGED_EVENT, notifyModelCatalogChanged } from "@/lib/app/jobs-events";

let sessionCatalogSyncAttempted = false;

export function useCatalogAutoSync(isActiveTab: boolean, onCatalogChanged: () => void) {
  useEffect(() => {
    const handler = () => {
      onCatalogChanged();
    };
    window.addEventListener(MODEL_CATALOG_CHANGED_EVENT, handler);
    return () => window.removeEventListener(MODEL_CATALOG_CHANGED_EVENT, handler);
  }, [onCatalogChanged]);

  useEffect(() => {
    if (!isActiveTab || sessionCatalogSyncAttempted) return;
    sessionCatalogSyncAttempted = true;
    void api
      .syncTrainingCatalog()
      .then((res) => {
        if (res.status === "updated") {
          notifyModelCatalogChanged();
        }
      })
      .catch(() => {
        // Offline or unreachable registry falls back silently to cache/bundled entries
      });
  }, [isActiveTab]);
}
