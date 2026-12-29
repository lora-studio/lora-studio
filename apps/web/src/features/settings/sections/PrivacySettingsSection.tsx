import { BarChart3, Check, ExternalLink, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  FieldTitle,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { type AppSettingsResponse, api } from "@/lib/api";
import { readStoredBoolean, UI_STORAGE_KEYS, writeStoredBoolean } from "@/lib/app/ui-state";

const COMPATIBILITY_MATRIX_URL = "https://lora-studio.rodio.sh";

interface PrivacySettingsSectionProps {
  backendReady: boolean;
  settings: AppSettingsResponse | null;
  onSettingsChange: (updated: AppSettingsResponse) => void;
}

export function PrivacySettingsSection({
  backendReady,
  settings,
  onSettingsChange,
}: PrivacySettingsSectionProps) {
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);
  const [savingToggle, setSavingToggle] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState<boolean>(() =>
    readStoredBoolean(UI_STORAGE_KEYS.hardwareReportPromptDismissed, false),
  );

  const enabled = optimisticEnabled ?? Boolean(settings?.hardware_reports_enabled ?? false);

  const handleToggle = async (checked: boolean) => {
    setOptimisticEnabled(checked);
    setSavingToggle(true);
    try {
      const updated = await api.updateAppSettings({
        clear_hf_token: false,
        hardware_reports_enabled: checked,
      });
      onSettingsChange(updated);
      toast.success(
        checked
          ? "Anonymous hardware compatibility reporting enabled"
          : "Anonymous hardware compatibility reporting disabled",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update hardware report setting");
    } finally {
      setOptimisticEnabled(null);
      setSavingToggle(false);
    }
  };

  const handleRestorePrompt = () => {
    writeStoredBoolean(UI_STORAGE_KEYS.hardwareReportPromptDismissed, false);
    setPromptDismissed(false);
    toast.success("Post-run hardware report prompt restored");
  };

  return (
    <FieldGroup>
      <Field>
        <FieldTitle className="flex items-center gap-1.5 text-xs">
          <BarChart3 className="size-3.5 text-muted-foreground" />
          Hardware Compatibility Reports
          <Badge
            variant={enabled ? "secondary" : "outline"}
            className={
              enabled
                ? "h-4.5 border-emerald-500/35 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                : "h-4.5 px-1.5 text-[10px]"
            }
          >
            {enabled ? "Opt-in Active" : "Off"}
          </Badge>
        </FieldTitle>

        <Field orientation="horizontal" className="mt-1 items-center justify-between gap-4">
          <FieldContent>
            <FieldLabel htmlFor="settings-hw-reports" className="text-xs font-medium">
              Share anonymous hardware compatibility reports
            </FieldLabel>
            <FieldDescription className="text-xs">
              Automatically contribute anonymous compatibility metrics after finished Training runs
              and Dataset Studio tasks (VLM captioning, Auto-Crop, AI Upscaling) to improve the
              community compatibility matrix. Strictly opt-in and off by default.
            </FieldDescription>
          </FieldContent>
          <Switch
            id="settings-hw-reports"
            checked={enabled}
            disabled={!backendReady || savingToggle}
            onCheckedChange={(checked) => void handleToggle(checked)}
          />
        </Field>

        <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-foreground">
              <Check className="size-3.5 shrink-0 text-emerald-500" />
              Shared (when opted-in or sent manually)
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              GPU name, VRAM, and architecture; OS (including WSL2) &amp; backend; registry model ID
              and run profile (Training or Dataset Studio); outcome or OOM code; throughput, peak
              VRAM/RAM, and duration.
            </p>
          </div>

          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-foreground">
              <X className="size-3.5 shrink-0 text-muted-foreground" />
              Never shared
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Filesystem paths, usernames, hostnames, dataset or job names, trigger words, prompts,
              Hugging Face tokens, custom models, logs, or IP addresses.
            </p>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <a
            href={COMPATIBILITY_MATRIX_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            View Compatibility Matrix
            <ExternalLink className="size-3" />
          </a>
          {promptDismissed && (
            <Button type="button" variant="ghost" size="sm" onClick={handleRestorePrompt}>
              <RotateCcw className="size-3.5" />
              Show post-run prompt again
            </Button>
          )}
        </div>
      </Field>

      <FieldSeparator />

      <Field>
        <FieldTitle className="flex items-center gap-1.5 text-xs">
          <ShieldCheck className="size-3.5 text-muted-foreground" />
          Local-First &amp; Third-Party Telemetry
        </FieldTitle>
        <div className="mt-1 rounded-lg border bg-muted/20 p-3 text-xs leading-relaxed text-muted-foreground">
          LoRA Studio runs local-first with zero background analytics or crash telemetry by default.
          All Hugging Face Hub subprocesses automatically set{" "}
          <span className="font-mono text-[11px] text-foreground">
            HF_HUB_DISABLE_TELEMETRY=1
          </span>{" "}
          to disable upstream Hub telemetry.
        </div>
      </Field>
    </FieldGroup>
  );
}
