import { Bug, Check, Copy, Cpu, Download, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DiagnosticReportDialog } from "@/components/DiagnosticReportDialog";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldSeparator,
  FieldTitle,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type AppSettingsResponse, api, type SystemInfoResponse } from "@/lib/api";
import { type BackendLifecycleStatus, isTauriRuntime } from "@/lib/backend-lifecycle";
import { formatFileSize } from "@/lib/format";
import type { AppUpdaterState } from "@/lib/updater";
import { PrivacySettingsSection } from "./PrivacySettingsSection";
import type { SystemSettingsTab } from "./settings-helpers";
import { UpdatesSettingsSection } from "./UpdatesSettingsSection";

function PathCopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`${label} copied`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Failed to copy path");
    }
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
  const [diagnosticDialogOpen, setDiagnosticDialogOpen] = useState(false);
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false);
  const [restartingBackend, setRestartingBackend] = useState(false);
  const backendReady = backendStatus.state === "ready";
  const hasUpdateBadge = updater.status === "available" || updater.status === "ready-to-restart";

  const handleExportDiagnosticBundle = async () => {
    setExportingDiagnostics(true);
    try {
      const { filename, size } = await api.downloadDiagnosticBundle({
        include_job_logs: true,
        include_dataset_logs: true,
      });
      toast.success(`Saved ${filename} (${formatFileSize(size)})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export diagnostic bundle");
    } finally {
      setExportingDiagnostics(false);
    }
  };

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

  return (
    <>
      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          if (next === "engine" || next === "updates" || next === "privacy") {
            setActiveTab(next);
          }
        }}
        className="space-y-4"
      >
        <TabsList aria-label="System sections" className="grid w-full grid-cols-3">
          <TabsTrigger value="engine" className="gap-1.5 text-xs">
            <Cpu className="size-3.5" aria-hidden="true" />
            Engine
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
                    Mode: <span className="font-medium">{backendStatus.mode.toUpperCase()}</span>
                    {systemInfo?.environment.python_version
                      ? ` · Python ${systemInfo.environment.python_version}`
                      : ""}
                    {systemInfo?.environment.torch_version
                      ? ` · PyTorch ${systemInfo.environment.torch_version}`
                      : ""}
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

            <FieldSeparator />

            <Field>
              <FieldTitle className="flex items-center gap-1.5 text-xs">
                <Bug className="size-3.5 text-muted-foreground" aria-hidden="true" />
                Diagnostics &amp; Bug Reporting
              </FieldTitle>
              <FieldDescription className="text-xs">
                Generate an anonymized diagnostic archive (.zip) or open a pre-filled GitHub Issue
                with your hardware profile and sanitized logs. Tokens, usernames, and prompts are
                stripped automatically.
              </FieldDescription>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={!backendReady}
                  onClick={() => setDiagnosticDialogOpen(true)}
                >
                  <Bug className="size-3.5" />
                  Report Issue / Diagnostics
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!backendReady || exportingDiagnostics}
                  onClick={() => void handleExportDiagnosticBundle()}
                >
                  {exportingDiagnostics ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  Export Report (.zip)
                </Button>
              </div>
            </Field>
          </FieldGroup>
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

      <DiagnosticReportDialog open={diagnosticDialogOpen} onOpenChange={setDiagnosticDialogOpen} />
    </>
  );
}
