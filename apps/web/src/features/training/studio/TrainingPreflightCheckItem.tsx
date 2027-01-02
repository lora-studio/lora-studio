import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  HardDrive,
  KeyRound,
  Server,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { TrainingPreflightCheck } from "@/lib/api";

interface TrainingPreflightCheckItemProps {
  check: TrainingPreflightCheck;
  isSidebar: boolean;
  onActionClick: (check: TrainingPreflightCheck) => void;
}

export function TrainingPreflightCheckItem({
  check,
  isSidebar,
  onActionClick,
}: TrainingPreflightCheckItemProps) {
  const actionButtons =
    check.action || check.action_url ? (
      <div
        className={
          isSidebar
            ? "flex flex-wrap items-center gap-1.5 pt-1"
            : "flex shrink-0 items-center gap-1.5"
        }
      >
        {check.action && check.action !== "open_hf_repo" && (
          <Button
            type="button"
            size="xs"
            variant={check.status === "blocker" ? "default" : "outline"}
            onClick={() => onActionClick(check)}
          >
            {check.action === "open_dataset" && <FolderOpen className="size-3" />}
            {check.action === "open_hf_settings" && <KeyRound className="size-3" />}
            {check.action === "open_models_settings" && <HardDrive className="size-3" />}
            {check.action === "open_remote_settings" && <Server className="size-3" />}
            {check.action === "install_engine" && <Wrench className="size-3" />}
            {check.action === "switch_sdxl" && <Sparkles className="size-3" />}
            {check.action === "enable_low_vram" && <SlidersHorizontal className="size-3" />}
            {check.action_label ?? "Fix"}
          </Button>
        )}
        {check.action_url && (
          <a
            href={check.action_url}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ size: "xs", variant: "outline" })}
          >
            <ExternalLink className="size-3" />
            {check.action === "open_hf_repo"
              ? (check.action_label ?? "Model Page")
              : "License Page"}
          </a>
        )}
      </div>
    ) : null;

  return (
    <div
      className={
        isSidebar
          ? "flex min-w-0 flex-col gap-1 rounded-md bg-background/60 px-2.5 py-2 text-xs"
          : "flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-md bg-background/60 px-2.5 py-2 text-xs"
      }
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        {check.status === "blocker" ? (
          <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />
        ) : check.status === "warning" ? (
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
        ) : (
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="wrap-anywhere font-medium text-foreground">{check.title}</div>
          <p className="wrap-anywhere text-[11px] leading-snug text-muted-foreground">
            {check.detail}
          </p>
          {isSidebar && actionButtons}
        </div>
      </div>

      {!isSidebar && actionButtons}
    </div>
  );
}
