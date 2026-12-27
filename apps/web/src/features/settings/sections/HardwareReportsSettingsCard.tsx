import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { type AppSettingsResponse, api } from "@/lib/api";

const DEFAULT_HW_REPORTS_API_URL = "https://api.lora-studio.rodio.sh";
const COMPATIBILITY_MATRIX_URL = "https://lora-studio.rodio.sh";

interface HardwareReportsSettingsCardProps {
  backendReady: boolean;
  settings: AppSettingsResponse | null;
  onSettingsChange: (updated: AppSettingsResponse) => void;
}

export function HardwareReportsSettingsCard({
  backendReady,
  settings,
  onSettingsChange,
}: HardwareReportsSettingsCardProps) {
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);
  const [savingToggle, setSavingToggle] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [apiUrlDraft, setApiUrlDraft] = useState<string | null>(null);
  const [savingUrl, setSavingUrl] = useState(false);

  const enabled = optimisticEnabled ?? Boolean(settings?.hardware_reports_enabled ?? false);
  const savedApiUrl = settings?.hardware_reports_api_url || DEFAULT_HW_REPORTS_API_URL;
  const effectiveUrlDraft = apiUrlDraft ?? savedApiUrl;
  const urlDirty = apiUrlDraft !== null && apiUrlDraft.trim() !== savedApiUrl;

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

  const handleSaveApiUrl = async (nextUrl?: string) => {
    const target = (nextUrl ?? effectiveUrlDraft).trim();
    setSavingUrl(true);
    try {
      const updated = await api.updateAppSettings({
        clear_hf_token: false,
        hardware_reports_api_url: target || DEFAULT_HW_REPORTS_API_URL,
      });
      onSettingsChange(updated);
      setApiUrlDraft(null);
      toast.success("Hardware reports endpoint updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid hardware reports API URL");
    } finally {
      setSavingUrl(false);
    }
  };

  return (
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
            Automatically contribute anonymous training outcome metrics (GPU, VRAM, OS, engine,
            steps/sec, peak memory, and OOM/pass status) after finished runs to improve the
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

      <div className="mt-2 flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px]">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
        <p className="leading-snug text-muted-foreground">
          Never sent: filesystem paths, usernames, hostnames, dataset or job names, trigger words,
          prompts, Hugging Face tokens, custom models, logs, or IP addresses.
        </p>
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
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setShowAdvanced((prev) => !prev)}
        >
          {showAdvanced ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          Advanced: API endpoint
        </Button>
      </div>

      {showAdvanced && (
        <div className="mt-2 space-y-2 rounded-lg border bg-muted/20 p-3">
          <div className="text-[11px] font-medium text-muted-foreground">Reports API Base URL</div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="url"
              value={effectiveUrlDraft}
              onChange={(e) => setApiUrlDraft(e.target.value)}
              placeholder={DEFAULT_HW_REPORTS_API_URL}
              disabled={!backendReady || savingUrl}
              className="min-w-0 flex-1 font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!backendReady || savingUrl || !urlDirty}
              onClick={() => void handleSaveApiUrl()}
            >
              Save
            </Button>
            {savedApiUrl !== DEFAULT_HW_REPORTS_API_URL && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!backendReady || savingUrl}
                onClick={() => void handleSaveApiUrl(DEFAULT_HW_REPORTS_API_URL)}
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Default: <span className="font-mono">{DEFAULT_HW_REPORTS_API_URL}</span>. Only HTTPS (or
            localhost HTTP for local testing) is allowed.
          </p>
        </div>
      )}
    </Field>
  );
}
