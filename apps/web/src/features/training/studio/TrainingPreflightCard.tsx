import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import {
  api,
  type TrainingConfig,
  type TrainingPreflightCheck,
  type TrainingPreflightResponse,
} from "@/lib/api";
import { getErrorMessage } from "@/lib/utils";
import { TrainingPreflightCheckItem } from "./TrainingPreflightCheckItem";

interface TrainingPreflightCardProps {
  config: TrainingConfig;
  refreshSignal: number;
  variant?: "card" | "sidebar";
  onPreflightChange?: (preflight: TrainingPreflightResponse | null) => void;
  onOpenSettings?: (scope: SettingsScope) => void;
  onAction?: (action: NonNullable<TrainingPreflightCheck["action"]>) => void;
}

export function TrainingPreflightCard({
  config,
  refreshSignal,
  variant = "card",
  onPreflightChange,
  onOpenSettings,
  onAction,
}: TrainingPreflightCardProps) {
  const [preflight, setPreflight] = useState<TrainingPreflightResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null);
  const onPreflightChangeRef = useRef(onPreflightChange);
  const hasScheduledInitialRef = useRef(false);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    onPreflightChangeRef.current = onPreflightChange;
  });

  // Only re-run preflight when fields that affect readiness change
  const preflightKey = useMemo(
    () =>
      JSON.stringify({
        dataset_id: config.dataset_id,
        trigger_word: config.trigger_word ?? "",
        base_model: config.base_model,
        custom_model_path: config.custom_model_path ?? "",
        custom_model_arch: config.custom_model_arch ?? "",
        ai_toolkit_path: config.ai_toolkit_path ?? "",
        dry_run: Boolean(config.dry_run),
        engine: config.engine ?? "",
        quantize: Boolean(config.quantize),
        quantization_precision: config.quantization_precision ?? "auto",
        low_vram: Boolean(config.low_vram),
        dtype: config.dtype ?? "bf16",
        resolution: config.resolution ?? [],
        refreshSignal,
      }),
    [
      config.ai_toolkit_path,
      config.base_model,
      config.custom_model_arch,
      config.custom_model_path,
      config.dataset_id,
      config.dry_run,
      config.dtype,
      config.engine,
      config.low_vram,
      config.quantization_precision,
      config.quantize,
      config.resolution,
      config.trigger_word,
      refreshSignal,
    ],
  );

  const runCheck = useCallback(async (cfg: TrainingConfig) => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const payload: TrainingConfig = {
        ...cfg,
        name: cfg.name.trim() || "preflight-check",
      };
      const res = await api.preflightTrainingJob(payload);
      if (seq !== reqSeqRef.current) return;
      setPreflight(res);
      onPreflightChangeRef.current?.(res);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setPreflight(null);
      setError(getErrorMessage(err, "Failed to run pre-flight readiness check"));
      onPreflightChangeRef.current?.(null);
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const latestConfigRef = useRef(config);
  useEffect(() => {
    latestConfigRef.current = config;
  });

  useEffect(() => {
    const delayMs = hasScheduledInitialRef.current ? 250 : 0;
    hasScheduledInitialRef.current = true;
    const timer = window.setTimeout(() => {
      void runCheck(latestConfigRef.current);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      reqSeqRef.current += 1;
    };
  }, [preflightKey, runCheck]);

  useEffect(() => {
    return () => {
      reqSeqRef.current += 1;
    };
  }, []);

  if (!preflight && !loading && !error) {
    return null;
  }

  const checks = preflight?.checks ?? [];
  const blockerCount = checks.filter((c) => c.status === "blocker").length;
  const warningCount = checks.filter((c) => c.status === "warning").length;
  const modelStatus = preflight?.model_status;
  const hasIssues = blockerCount > 0 || warningCount > 0;
  const isSidebar = variant === "sidebar";
  const isExpanded = expandedOverride ?? (isSidebar ? true : hasIssues);

  const borderTone =
    error || blockerCount > 0
      ? "border-destructive/40 bg-destructive/5"
      : warningCount > 0
        ? "border-amber-500/30 bg-amber-500/5"
        : "border-emerald-500/25 bg-emerald-500/5";

  const handleCheckAction = (check: TrainingPreflightCheck) => {
    if (!check.action) return;
    if (check.action === "open_hf_settings") {
      onOpenSettings?.("huggingface");
      return;
    }
    if (check.action === "open_models_settings") {
      onOpenSettings?.("storage");
      return;
    }
    if (check.action === "open_remote_settings") {
      onOpenSettings?.("remote");
      return;
    }
    onAction?.(check.action);
  };

  return (
    <Card size="sm" className={`min-w-0 ${borderTone}`}>
      <CardContent className="min-w-0 space-y-3 py-3">
        {isSidebar ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-xs">
                {loading && !preflight ? (
                  <ShieldCheck className="size-4 shrink-0 text-muted-foreground" />
                ) : error && !preflight ? (
                  <XCircle className="size-4 shrink-0 text-destructive" />
                ) : blockerCount > 0 ? (
                  <XCircle className="size-4 shrink-0 text-destructive" />
                ) : warningCount > 0 ? (
                  <AlertTriangle className="size-4 shrink-0 text-amber-500" />
                ) : (
                  <ShieldCheck className="size-4 shrink-0 text-emerald-500" />
                )}
                <span className="truncate font-semibold text-foreground">Pre-flight Readiness</span>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={loading}
                        aria-label="Re-check readiness"
                        onClick={() => void runCheck(config)}
                      />
                    }
                  >
                    {loading ? <Spinner className="size-3" /> : <RefreshCw className="size-3" />}
                  </TooltipTrigger>
                  <TooltipContent>Re-check readiness</TooltipContent>
                </Tooltip>
                {checks.length > 0 && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={
                            isExpanded ? "Hide readiness checks" : "Show readiness checks"
                          }
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedOverride((prev) => !(prev ?? true))}
                        />
                      }
                    >
                      {isExpanded ? (
                        <ChevronUp className="size-3" />
                      ) : (
                        <ChevronDown className="size-3" />
                      )}
                    </TooltipTrigger>
                    <TooltipContent>{isExpanded ? "Hide checks" : "Show checks"}</TooltipContent>
                  </Tooltip>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {loading && !preflight && (
                <>
                  <Skeleton className="h-5 w-24 rounded-full" />
                  <Skeleton className="h-5 w-28 rounded-full" />
                </>
              )}
              {error && !preflight && !loading && (
                <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">
                  Check failed
                </Badge>
              )}
              {preflight && (
                <Badge
                  variant={blockerCount > 0 ? "destructive" : "secondary"}
                  className={
                    blockerCount > 0
                      ? "h-5 px-1.5 text-[10px]"
                      : warningCount > 0
                        ? "h-5 bg-amber-500/15 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                        : "h-5 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                  }
                >
                  {blockerCount > 0
                    ? `${blockerCount} ${blockerCount === 1 ? "blocker" : "blockers"}`
                    : warningCount > 0
                      ? `${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`
                      : "Ready to train"}
                </Badge>
              )}

              {modelStatus && !config.dry_run && (
                <Badge
                  variant="outline"
                  className={
                    modelStatus.cached_locally
                      ? "h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                      : "h-5 gap-1 px-1.5 text-[10px] text-muted-foreground"
                  }
                >
                  {modelStatus.cached_locally ? (
                    <>
                      <HardDrive className="size-2.5" />
                      Cached locally
                    </>
                  ) : (
                    <>
                      <CloudDownload className="size-2.5" />
                      Download ~{modelStatus.approx_size_gb} GB
                    </>
                  )}
                </Badge>
              )}

              {modelStatus?.gated && !config.dry_run && (
                <Badge variant="outline" className="h-5 gap-1 px-1.5 text-[10px]">
                  <Lock className="size-2.5" />
                  {modelStatus.hf_token_configured ? "Token set" : "Token required"}
                </Badge>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
              {loading && !preflight ? (
                <ShieldCheck className="size-4 shrink-0 text-muted-foreground" />
              ) : error && !preflight ? (
                <XCircle className="size-4 shrink-0 text-destructive" />
              ) : blockerCount > 0 ? (
                <XCircle className="size-4 shrink-0 text-destructive" />
              ) : warningCount > 0 ? (
                <AlertTriangle className="size-4 shrink-0 text-amber-500" />
              ) : (
                <ShieldCheck className="size-4 shrink-0 text-emerald-500" />
              )}

              <span className="font-semibold text-foreground">Pre-flight Readiness</span>

              {loading && !preflight && (
                <>
                  <Skeleton className="h-5 w-24 rounded-full" />
                  <Skeleton className="h-5 w-28 rounded-full" />
                </>
              )}

              {error && !preflight && !loading && (
                <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">
                  Check failed
                </Badge>
              )}
              {preflight && (
                <Badge
                  variant={blockerCount > 0 ? "destructive" : "secondary"}
                  className={
                    blockerCount > 0
                      ? "h-5 px-1.5 text-[10px]"
                      : warningCount > 0
                        ? "h-5 bg-amber-500/15 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                        : "h-5 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                  }
                >
                  {blockerCount > 0
                    ? `${blockerCount} ${blockerCount === 1 ? "blocker" : "blockers"}`
                    : warningCount > 0
                      ? `${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`
                      : "Ready to train"}
                </Badge>
              )}

              {modelStatus && !config.dry_run && (
                <Badge
                  variant="outline"
                  className={
                    modelStatus.cached_locally
                      ? "h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                      : "h-5 gap-1 px-1.5 text-[10px] text-muted-foreground"
                  }
                >
                  {modelStatus.cached_locally ? (
                    <>
                      <HardDrive className="size-2.5" />
                      Cached locally
                    </>
                  ) : (
                    <>
                      <CloudDownload className="size-2.5" />
                      Download ~{modelStatus.approx_size_gb} GB
                    </>
                  )}
                </Badge>
              )}

              {modelStatus?.gated && !config.dry_run && (
                <Badge variant="outline" className="h-5 gap-1 px-1.5 text-[10px]">
                  <Lock className="size-2.5" />
                  {modelStatus.hf_token_configured ? "Gated · Token set" : "Gated · Token required"}
                </Badge>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={loading}
                onClick={() => void runCheck(config)}
              >
                {loading ? <Spinner className="size-3" /> : <RefreshCw className="size-3" />}
                Re-check
              </Button>
              {checks.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setExpandedOverride((prev) => !(prev ?? hasIssues))}
                >
                  {isExpanded ? "Hide" : "Details"}
                  {isExpanded ? (
                    <ChevronUp className="size-3" />
                  ) : (
                    <ChevronDown className="size-3" />
                  )}
                </Button>
              )}
            </div>
          </div>
        )}

        {isSidebar && loading && !preflight && (
          <div className="min-w-0 space-y-1.5 border-t border-border/60 pt-2.5 pr-1">
            {[0, 1].map((idx) => (
              <div key={idx} className="space-y-1 rounded-md bg-background/60 px-2.5 py-2">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
        )}

        {error && !preflight && !loading && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
            <p className="min-w-0 flex-1 wrap-anywhere text-[11px] leading-snug text-destructive">
              {error}
            </p>
            <Button type="button" size="xs" variant="outline" onClick={() => void runCheck(config)}>
              <RefreshCw className="size-3" />
              Retry
            </Button>
          </div>
        )}

        {isExpanded && checks.length > 0 && (
          <div
            className={
              isSidebar
                ? "max-h-64 min-w-0 space-y-1.5 overflow-x-hidden overflow-y-auto overscroll-contain border-t border-border/60 pt-2.5 pr-1 [scrollbar-width:thin]"
                : "min-w-0 space-y-1.5 border-t border-border/60 pt-2.5"
            }
          >
            {checks.map((check) => (
              <TrainingPreflightCheckItem
                key={check.id}
                check={check}
                isSidebar={isSidebar}
                onActionClick={handleCheckAction}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
