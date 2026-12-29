import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import type { RemoteServerProbeResponse, SystemInfoResponse } from "@/lib/api";

export const WSL2_LOCAL_URL = "http://127.0.0.1:8420";
const WSL2_DEFAULT_NAME = "WSL2 Local GPU";
const AMD_ROCM_WSL_GUIDE_URL =
  "https://rocm.docs.amd.com/projects/radeon-ryzen/en/latest/docs/install/installrad/wsl/howto_wsl.html";
const WSL2_SETUP_COMMANDS =
  "curl -fsSL https://github.com/lora-studio/lora-studio/releases/latest/download/install.sh | bash\nlora-studio --host 127.0.0.1 --port 8420";

type WindowsGpuMode =
  | { kind: "amd_wsl2"; gpuName: string; arch: string | null }
  | { kind: "amd_rdna2_or_older"; gpuName: string; arch: string | null }
  | { kind: "windows_other" };

export function isWindowsSystem(systemInfo: SystemInfoResponse | null): boolean {
  return systemInfo?.environment.os_name.toLowerCase() === "windows";
}

export function normalizeRemoteEndpoint(raw: string): string {
  return raw.trim().replace(/\/+$/, "").toLowerCase();
}

function resolveWindowsGpuMode(systemInfo: SystemInfoResponse | null): WindowsGpuMode | null {
  if (!isWindowsSystem(systemInfo)) {
    return null;
  }
  const primaryGpu = systemInfo?.gpus?.[0];
  if (primaryGpu?.vendor === "amd") {
    const arch = primaryGpu.architecture?.trim() || null;
    const archLower = (arch ?? "").toLowerCase();
    if (archLower.startsWith("gfx11") || archLower.startsWith("gfx12")) {
      return { kind: "amd_wsl2", gpuName: primaryGpu.name, arch };
    }
    return { kind: "amd_rdna2_or_older", gpuName: primaryGpu.name, arch };
  }
  return { kind: "windows_other" };
}

interface Wsl2LocalServerCardProps {
  systemInfo: SystemInfoResponse | null;
  currentUrl: string;
  currentName: string;
  probe: RemoteServerProbeResponse | null;
  disabled: boolean;
  busy: boolean;
  onApplyPreset: (preset: { url: string; name: string }) => void;
  onTestConnection: () => void;
}

export function Wsl2LocalServerCard({
  systemInfo,
  currentUrl,
  currentName,
  probe,
  disabled,
  busy,
  onApplyPreset,
  onTestConnection,
}: Wsl2LocalServerCardProps) {
  const gpuMode = resolveWindowsGpuMode(systemInfo);
  const isWsl2Configured = normalizeRemoteEndpoint(currentUrl) === WSL2_LOCAL_URL;
  const isWsl2Connected = Boolean(isWsl2Configured && probe?.reachable && probe?.auth_ok);

  const [open, setOpen] = useState<boolean>(() => gpuMode?.kind === "amd_wsl2" && !isWsl2Connected);

  if (!gpuMode) {
    return null;
  }

  const isAmdWsl2 = gpuMode.kind === "amd_wsl2";
  const isRdna2OrOlder = gpuMode.kind === "amd_rdna2_or_older";

  const containerClassName =
    isAmdWsl2 && !isWsl2Connected
      ? "rounded-xl border border-primary/30 bg-primary/5"
      : "rounded-xl border bg-muted/15";

  const summaryLabel = isRdna2OrOlder ? "Advanced: WSL2 Local GPU Preset" : "WSL2 Local GPU Server";

  return (
    <div className="space-y-3">
      {isRdna2OrOlder && (
        <Alert className="border-amber-500/30 bg-amber-500/5">
          <AlertTriangle className="text-amber-500" />
          <AlertTitle className="text-xs">
            RDNA 2 / older AMD GPU not officially supported on Windows or WSL2
          </AlertTitle>
          <AlertDescription className="text-[11px] leading-relaxed">
            Detected <strong>{gpuMode.gpuName}</strong> ({gpuMode.arch ?? "RDNA 2 or older"}). AMD
            does not officially support this architecture on native Windows ROCm or WSL2. Use{" "}
            <strong>native Linux (ROCm)</strong> for local training, or connect to a Linux / Cloud
            Remote GPU server below.
          </AlertDescription>
        </Alert>
      )}

      <Collapsible open={open} onOpenChange={setOpen} className={containerClassName}>
        <CollapsibleTrigger className="flex w-full cursor-pointer flex-wrap items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <ChevronRight
            aria-hidden="true"
            className={`size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
          <Terminal aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
          <span className="font-medium text-foreground">{summaryLabel}</span>
          <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
            127.0.0.1:8420
          </Badge>
          {isWsl2Connected ? (
            <Badge
              variant="secondary"
              className="h-5 gap-1 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 aria-hidden="true" className="size-3" />
              Connected
            </Badge>
          ) : (
            isAmdWsl2 && (
              <Badge
                variant="secondary"
                className="h-5 bg-primary/15 px-1.5 text-[10px] text-primary"
              >
                Recommended for AMD
              </Badge>
            )
          )}
        </CollapsibleTrigger>

        <CollapsibleContent className="space-y-3 border-t border-border/60 px-3.5 pt-3 pb-3.5 text-xs">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Running LoRA Studio Headless inside Ubuntu WSL2 lets this Windows app connect over
            localhost with native Linux ROCm and fast Linux ext4 storage.
          </p>

          <div className="space-y-1.5">
            <div className="font-medium text-foreground">
              1. Install ROCm in WSL2 (Windows 11 + Ubuntu)
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Install <strong>AMD Software: Adrenalin Edition for WSL2</strong> on Windows, then
              install ROCm inside Ubuntu WSL2 (
              <code className="font-mono text-[10px]">
                amdgpu-install --usecase=wsl,rocm --no-dkms
              </code>
              ) and verify detection with <code className="font-mono text-[10px]">rocminfo</code>.
            </p>
            <a
              href={AMD_ROCM_WSL_GUIDE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
            >
              Official AMD ROCm on WSL2 guide
              <ExternalLink aria-hidden="true" className="size-3" />
            </a>
          </div>

          <div className="space-y-1.5">
            <div className="font-medium text-foreground">
              2. Install &amp; start LoRA Studio Headless in Ubuntu WSL2
            </div>
            <CodeBlock size="sm">
              <CodeBlockHeader>
                <CodeBlockTitle>Ubuntu WSL2</CodeBlockTitle>
                <CodeBlockActions>
                  <CodeBlockCopyButton
                    value={WSL2_SETUP_COMMANDS}
                    aria-label="Copy WSL2 install and launch commands"
                  />
                </CodeBlockActions>
              </CodeBlockHeader>
              <CodeBlockContent>{WSL2_SETUP_COMMANDS}</CodeBlockContent>
            </CodeBlock>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            {isWsl2Configured ? (
              <>
                <span className="max-w-sm text-[11px] text-muted-foreground">
                  Bearer Token can remain empty for localhost-only access unless you created a Host
                  Access Key inside WSL2.
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={disabled || busy}
                  onClick={onTestConnection}
                >
                  {busy ? (
                    <Spinner className="size-3" />
                  ) : (
                    <RefreshCw aria-hidden="true" className="size-3" />
                  )}
                  Test WSL2 Connection
                </Button>
              </>
            ) : (
              <>
                <span className="max-w-sm text-[11px] text-muted-foreground">
                  Sets <code className="font-mono text-[10px]">{WSL2_LOCAL_URL}</code>, enables
                  Remote GPU execution, and tests the connection.
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant={isAmdWsl2 ? "default" : "secondary"}
                  disabled={disabled || busy}
                  onClick={() =>
                    onApplyPreset({
                      url: WSL2_LOCAL_URL,
                      name: currentName.trim() || WSL2_DEFAULT_NAME,
                    })
                  }
                >
                  {busy && <Spinner className="size-3" />}
                  Use WSL2 Preset &amp; Connect
                </Button>
              </>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
