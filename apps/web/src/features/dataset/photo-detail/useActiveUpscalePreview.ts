import { useEffect, useRef, useState } from "react";
import { api, type UpscalePreviewSessionStatus } from "@/lib/api";
import { ACTIVE_JOBS_CHANGED_EVENT, PROJECT_SUMMARY_CHANGED_EVENT } from "@/lib/app/jobs-events";

interface UseActiveUpscalePreviewParams {
  datasetId: string;
  itemId: string;
  isActiveTab: boolean;
  isExternalModalOpen: boolean;
}

export function useActiveUpscalePreview({
  datasetId,
  itemId,
  isActiveTab,
  isExternalModalOpen,
}: UseActiveUpscalePreviewParams) {
  const [activePreview, setActivePreview] = useState<UpscalePreviewSessionStatus | null>(null);
  const previewReqSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    const loadPreview = () => {
      const seq = ++previewReqSeqRef.current;
      void api
        .getActiveUpscalePreview(datasetId, itemId)
        .then((res) => {
          if (active && seq === previewReqSeqRef.current) setActivePreview(res);
        })
        .catch(() => {
          if (active && seq === previewReqSeqRef.current) setActivePreview(null);
        });
    };
    loadPreview();
    window.addEventListener(ACTIVE_JOBS_CHANGED_EVENT, loadPreview);
    window.addEventListener(PROJECT_SUMMARY_CHANGED_EVENT, loadPreview);
    return () => {
      active = false;
      previewReqSeqRef.current += 1;
      window.removeEventListener(ACTIVE_JOBS_CHANGED_EVENT, loadPreview);
      window.removeEventListener(PROJECT_SUMMARY_CHANGED_EVENT, loadPreview);
    };
  }, [datasetId, itemId, isExternalModalOpen]);

  useEffect(() => {
    if (activePreview?.status !== "running" || !isActiveTab || isExternalModalOpen) return;
    let active = true;
    const timer = window.setInterval(() => {
      const seq = ++previewReqSeqRef.current;
      void api
        .getActiveUpscalePreview(datasetId, itemId)
        .then((res) => {
          if (active && seq === previewReqSeqRef.current) setActivePreview(res);
        })
        .catch(() => {});
    }, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activePreview?.status, datasetId, isActiveTab, isExternalModalOpen, itemId]);

  return activePreview;
}
