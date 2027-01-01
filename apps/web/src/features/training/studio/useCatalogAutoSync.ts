import { useEffect } from "react";
import { MODEL_CATALOG_CHANGED_EVENT } from "@/lib/app/jobs-events";

export function useCatalogAutoSync(onCatalogChanged: () => void) {
  useEffect(() => {
    const handler = () => {
      onCatalogChanged();
    };
    window.addEventListener(MODEL_CATALOG_CHANGED_EVENT, handler);
    return () => window.removeEventListener(MODEL_CATALOG_CHANGED_EVENT, handler);
  }, [onCatalogChanged]);
}
