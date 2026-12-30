import { Bug, Check, Copy, Cpu, RefreshCw, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { prefetchDefaultDiagnosticReport } from "@/components/system/diagnostic-report-cache";
import { DiagnosticReportPanel } from "@/components/system/DiagnosticReportForm";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldTitle,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import type { AppSettingsResponse, SystemInfoResponse } from "@/lib/api";
import { type BackendLifecycleStatus, isTauriRuntime } from "@/lib/runtime/backend-lifecycle";
import type { AppUpdaterState } from "@/lib/runtime/updater";
import { PrivacySettingsSection } from "./PrivacySettingsSection";
import type { SystemSettingsTab } from "./settings-helpers";
import { UpdatesSettingsSection } from "./UpdatesSettingsSection";

function PathCopyRow({ label, value }: { label: string; value: string }) {
  const { copied, copy } = useCopyToClipboard({
    resetMs: 1800,
    successMessage: `${label} copied`,
    errorMessage: "Failed to copy path",
  });

  const handleCopy = () => {
    void copy(value);
  };

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2">
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-muted-foreground">{label}</div>
        <div className="truncate font-mono text-xs text-foreground" title={value}>
          {value}
        </div>
      </div>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              aria-label={`Copy ${label}`}
              onClick={() => void handleCopy()}
            />
          }
        >
          {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
        </TooltipTrigger>
        <TooltipContent>{copied ? "Copied!" : `Copy ${label}`}</TooltipContent>
      </Tooltip>
    </div>
  );
}

interface SystemSettingsSectionProps {
  systemInfo: SystemInfoResponse | null;
  backendStatus: BackendLifecycleStatus;
  updater: AppUpdaterState;
  settings: AppSettingsResponse | null;
  onSettingsChange: (updated: AppSettingsResponse) => void;
  onRestartBackend: () => Promise<void>;
  initialTab?: SystemSettingsTab;
}

export function SystemSettingsSection({
  systemInfo,
  backendStatus,
  updater,
  settings,
  onSettingsChange,
  onRestartBackend,
  initialTab = "engine",
}: SystemSettingsSectionProps) {
  const [activeTab, setActiveTab] = useState<SystemSettingsTab>(initialTab);
  const [restartingBackend, setRestartingBackend] = useState(false);
  const backendReady = backendStatus.state === "ready";
  const hasUpdateBadge = updater.status === "available" || updater.status === "ready-to-restart";

  useEffect(() => {
    if (backendReady) {
      prefetchDefaultDiagnosticReport();
    }
  }, [backendReady]);

  const handleRestartBackend = async () => {
    setRestartingBackend(true);
    try {
      await onRestartBackend();
      toast.info("Restarting local Python backend...");
    } finally {
      setRestartingBackend(false);
    }
  };

  const hasRuntimePaths = Boolean(
    systemInfo?.environment.ml_venv_path || systemInfo?.environment.ai_toolkit_path,
  );
  const engineDetails = [
    systemInfo?.environment.python_version
      ? `Python ${systemInfo.environment.python_version}`
      : null,
    systemInfo?.environment.torch_version
      ? `PyTorch ${systemInfo.environment.torch_version}`
      : null,
  ].filter((part): part is string => Boolean(part));

  return (
    <Tabs
      value={activeTab}
      onValueChange={(next) => {
        if (
          next === "engine" ||
          next === "diagnostics" ||
          next === "updates" ||
          next === "privacy"
        ) {
          setActiveTab(next);
        }
      }}
      className="space-y-4"
    >
      <TabsList aria-label="System sections" className="grid w-full grid-cols-4">
        <TabsTrigger value="engine" className="gap-1.5 text-xs">
          <Cpu className="size-3.5" aria-hidden="true" />
          Engine
        </TabsTrigger>
        <TabsTrigger
          value="diagnostics"
          className="gap-1.5 text-xs"
          onPointerEnter={() => {
            if (backendReady) prefetchDefaultDiagnosticReport();
          }}
          onFocus={() => {
            if (backendReady) prefetchDefaultDiagnosticReport();
          }}
        >
          <Bug className="size-3.5" aria-hidden="true" />
          Diagnostics
        </TabsTrigger>
        <TabsTrigger value="updates" className="gap-1.5 text-xs">
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Updates
          {hasUpdateBadge && (
            <span
              className="size-1.5 shrink-0 rounded-full bg-primary"
              aria-label="Update available"
            />
          )}
        </TabsTrigger>
        <TabsTrigger value="privacy" className="gap-1.5 text-xs">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          Privacy
        </TabsTrigger>
      </TabsList>

      <TabsContent value="engine" className="mt-0">
        <FieldGroup>
          <Field>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <FieldContent>
                <FieldTitle className="text-xs">Local Python Engine</FieldTitle>
                <FieldDescription className="text-xs">
                  {engineDetails.length > 0
                    ? engineDetails.join(" · ")
                    : backendReady
                      ? "Connected"
                      : backendStatus.message}
                </FieldDescription>
              </FieldContent>
              {isTauriRuntime() && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={restartingBackend}
                  onClick={() => void handleRestartBackend()}
                >
                  {restartingBackend ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <RefreshCw className="size-3.5" />
                  )}
                  Restart Engine
                </Button>
              )}
            </div>

            {hasRuntimePaths && (
              <div className="mt-2.5 space-y-2">
                {systemInfo?.environment.ml_venv_path && (
                  <PathCopyRow
                    label="ML Runtime Environment"
                    value={systemInfo.environment.ml_venv_path}
                  />
                )}
                {systemInfo?.environment.ai_toolkit_path && (
                  <PathCopyRow
                    label="AI-Toolkit Engine"
                    value={systemInfo.environment.ai_toolkit_path}
                  />
                )}
              </div>
            )}
          </Field>
        </FieldGroup>
      </TabsContent>

      <TabsContent value="diagnostics" className="mt-0">
        {backendReady ? (
          <DiagnosticReportPanel />
        ) : (
          <Alert>
            <AlertDescription className="text-xs">
              Connect to the local backend to collect diagnostics and export bug reports.
            </AlertDescription>
          </Alert>
        )}
      </TabsContent>

      <TabsContent value="updates" className="mt-0">
        <UpdatesSettingsSection updater={updater} />
      </TabsContent>

      <TabsContent value="privacy" className="mt-0">
        <PrivacySettingsSection
          backendReady={backendReady}
          settings={settings}
          onSettingsChange={onSettingsChange}
        />
      </TabsContent>
    </Tabs>
  );
}
