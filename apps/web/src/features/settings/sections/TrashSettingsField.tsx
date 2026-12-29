import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { type AppSettingsResponse, api } from "@/lib/api";
import { notifyProjectSummaryChanged } from "@/lib/app/jobs-events";

const RETENTION_OPTIONS = [
  { value: "7", label: "After 7 days" },
  { value: "14", label: "After 14 days" },
  { value: "30", label: "After 30 days" },
  { value: "90", label: "After 90 days" },
  { value: "0", label: "Never (manual only)" },
] as const;

interface TrashSettingsFieldProps {
  backendReady: boolean;
  settings: AppSettingsResponse | null;
  onSettingsChange: (updated: AppSettingsResponse) => void;
}

export function TrashSettingsField({
  backendReady,
  settings,
  onSettingsChange,
}: TrashSettingsFieldProps) {
  const [saving, setSaving] = useState(false);
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);

  const trashEnabled = optimisticEnabled ?? settings?.trash_enabled ?? true;
  const retentionDays = settings?.trash_retention_days ?? 30;
  const retentionLabel =
    RETENTION_OPTIONS.find((opt) => opt.value === String(retentionDays))?.label ??
    `After ${retentionDays} days`;

  const handleToggleEnabled = async (checked: boolean) => {
    setOptimisticEnabled(checked);
    setSaving(true);
    try {
      const updated = await api.updateAppSettings({
        clear_hf_token: false,
        trash_enabled: checked,
      });
      onSettingsChange(updated);
      notifyProjectSummaryChanged();
      toast.success(
        checked
          ? "Deleted projects will move to Trash"
          : "Deleted projects will be removed immediately",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update Trash setting");
    } finally {
      setOptimisticEnabled(null);
      setSaving(false);
    }
  };

  const handleRetentionChange = async (value: string | null) => {
    if (!value) return;
    const days = Number(value);
    if (!Number.isFinite(days)) return;
    setSaving(true);
    try {
      const updated = await api.updateAppSettings({
        clear_hf_token: false,
        trash_retention_days: days,
      });
      onSettingsChange(updated);
      notifyProjectSummaryChanged();
      toast.success(
        days === 0
          ? "Automatic Trash cleanup disabled"
          : `Trash will auto-empty after ${days} days`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update Trash retention");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Field orientation="horizontal" className="items-center justify-between gap-4">
        <FieldContent>
          <FieldTitle className="flex items-center gap-1.5 text-xs">
            <Trash2 className="size-3.5 text-muted-foreground" />
            Project Trash
          </FieldTitle>
          <FieldDescription className="text-xs">
            Move deleted projects to Trash instead of deleting managed files immediately. External
            source folders are never removed.
          </FieldDescription>
        </FieldContent>
        <Switch
          id="settings-trash-enabled"
          aria-label="Move deleted projects to Trash"
          checked={trashEnabled}
          disabled={!backendReady || saving}
          onCheckedChange={(checked) => void handleToggleEnabled(checked)}
        />
      </Field>

      <Field orientation="horizontal" className="items-center justify-between gap-4">
        <FieldContent>
          <FieldLabel htmlFor="settings-trash-retention" className="text-xs font-medium">
            Auto-empty Trash
          </FieldLabel>
          <FieldDescription className="text-xs">
            Automatically purge projects that stay in Trash past this window.
          </FieldDescription>
        </FieldContent>
        <Select
          value={String(retentionDays)}
          onValueChange={(value) => void handleRetentionChange(value)}
          disabled={!backendReady || saving || !trashEnabled}
        >
          <SelectTrigger id="settings-trash-retention" className="h-8 w-44 text-xs">
            <SelectValue>{retentionLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end">
            {RETENTION_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value} className="text-xs">
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
