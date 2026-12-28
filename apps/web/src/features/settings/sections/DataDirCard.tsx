import { Check, Copy, FolderSync, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DiskSpaceBadge } from "@/features/settings/models-storage/DiskSpaceBadge";
import type { DiskUsageInfo } from "@/lib/api";
import type { DataDirInfo } from "@/lib/data-dir";
import { formatFileSize } from "@/lib/format";

interface DataDirCardProps {
  dataDir: string;
  dataDirInfo: DataDirInfo | null;
  diskUsage: DiskUsageInfo | null;
  loadingDisk: boolean;
  isDesktop: boolean;
  backendReady: boolean;
  cleaningUp: boolean;
  dismissing: boolean;
  onOpenChangeDialog: () => void;
  onCleanupPrevious: () => void;
  onDismissPrevious: () => void;
}

export function DataDirCard({
  dataDir,
  dataDirInfo,
  diskUsage,
  loadingDisk,
  isDesktop,
  backendReady,
  cleaningUp,
  dismissing,
  onOpenChangeDialog,
  onCleanupPrevious,
  onDismissPrevious,
}: DataDirCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(dataDir);
      setCopied(true);
      toast.success("Data Directory copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Failed to copy path");
    }
  };

  const lockedByEnv = Boolean(dataDirInfo?.envOverride);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <span>Data Directory</span>
            {dataDirInfo && (
              <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                {dataDirInfo.isCustom ? "Custom" : "Default"}
              </Badge>
            )}
          </div>
          <div className="truncate font-mono text-xs text-foreground" title={dataDir}>
            {dataDir}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isDesktop && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={!backendReady || lockedByEnv}
                      onClick={onOpenChangeDialog}
                    >
                      <FolderSync className="size-3" />
                      Move…
                    </Button>
                  </span>
                }
              />
              <TooltipContent>
                {lockedByEnv
                  ? "Locked by LORA_STUDIO_DATA_DIR environment variable"
                  : "Move Data Directory to another drive"}
              </TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Copy Data Directory"
                  onClick={() => void handleCopy()}
                />
              }
            >
              {copied ? (
                <Check className="size-3.5 text-emerald-500" />
              ) : (
                <Copy className="size-3.5" />
              )}
            </TooltipTrigger>
            <TooltipContent>{copied ? "Copied!" : "Copy Data Directory"}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <DiskSpaceBadge disk={diskUsage} label="Data Drive" loading={loadingDisk} />

      {isDesktop && dataDirInfo?.previousDataDir && dataDirInfo.previousDataSizeBytes > 0 && (
        <Alert>
          <Trash2 className="size-3.5 text-amber-500" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="min-w-0 flex-1">
              Previous data folder still uses{" "}
              <strong className="tabular-nums">
                {formatFileSize(dataDirInfo.previousDataSizeBytes)}
              </strong>{" "}
              at <code className="break-all">{dataDirInfo.previousDataDir}</code>.
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={cleaningUp || dismissing}
                onClick={onCleanupPrevious}
              >
                {cleaningUp && <Spinner className="size-3" />}
                Free Up Space
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={cleaningUp || dismissing}
                onClick={onDismissPrevious}
              >
                Dismiss
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
