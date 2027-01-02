import { AlertCircle, CheckCircle2, ExternalLink, KeyRound, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { HuggingFaceSettingsSkeleton } from "@/features/settings/SettingsSkeletons";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import type { AppSettingsResponse } from "@/lib/api";
import { SavedTokenSpoilerField, SecretTokenInput } from "./TokenFieldPrimitives";
import type { useHuggingFaceSettings } from "./useHuggingFaceSettings";

interface HuggingFaceSettingsSectionProps {
  backendReady: boolean;
  loading: boolean;
  settings: AppSettingsResponse | null;
  error: string | null;
  hf: ReturnType<typeof useHuggingFaceSettings>;
}

export function HuggingFaceSettingsSection({
  backendReady,
  loading,
  settings,
  error,
  hf,
}: HuggingFaceSettingsSectionProps) {
  const showSkeleton = useDelayedPending(loading);

  if (!backendReady) {
    return (
      <Alert>
        <AlertCircle className="size-3.5" />
        <AlertDescription className="text-xs">
          Hugging Face settings become available once the local backend is connected.
        </AlertDescription>
      </Alert>
    );
  }

  if (loading) {
    return showSkeleton ? <HuggingFaceSettingsSkeleton /> : null;
  }

  return (
    <>
      <FieldGroup>
        {/* Hugging Face Token */}
        <Field data-invalid={Boolean(hf.tokenError)}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="settings-hf-token" className="text-xs">
              <KeyRound className="size-3.5 text-muted-foreground" />
              Hugging Face Token (HF_TOKEN)
            </FieldLabel>
            {settings?.hf_token_configured ? (
              <Badge variant="secondary" className="gap-1 text-[11px]">
                <CheckCircle2 className="size-3 text-emerald-500" />
                {settings.hf_token_source === "settings"
                  ? `Saved (${settings.hf_token_preview})`
                  : `From env (${settings.hf_token_preview})`}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[11px] text-muted-foreground">
                Not set
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {hf.hasSavedToken ? (
              <SavedTokenSpoilerField
                revealed={hf.tokenRevealed}
                revealedToken={hf.revealedToken}
                maskedToken={hf.maskedSavedToken}
                copied={hf.copied}
                onReveal={() => void hf.handleRevealToken()}
                onCopy={() => void hf.handleCopyToken()}
              />
            ) : (
              <SecretTokenInput
                id="settings-hf-token"
                value={hf.tokenInput}
                show={hf.showNewToken}
                ariaInvalid={Boolean(hf.tokenError)}
                onChange={(value) => {
                  hf.setTokenInput(value);
                  if (hf.tokenServerError) hf.setTokenServerError(null);
                }}
                onToggleShow={() => hf.setShowNewToken((prev) => !prev)}
                placeholder="hf_xxxxxxxxxxxxxxxxxxxxxxxx"
              />
            )}

            {settings?.hf_token_source === "settings" && (
              <Button
                type="button"
                variant="outline"
                size="default"
                className="text-xs"
                disabled={hf.saving || hf.validating}
                onClick={() => hf.setConfirmClearOpen(true)}
                title="Remove saved token"
              >
                <Trash2 className="size-3.5" />
                Clear
              </Button>
            )}
          </div>

          {hf.tokenError && <FieldError className="text-xs">{hf.tokenError}</FieldError>}

          <FieldDescription className="text-xs leading-relaxed">
            Stored locally in your LoRA Studio database and passed to VLM auto-taggers and training
            jobs. Eliminates anonymous IP rate limits (429) and unlocks gated models (Flux, SD3.5).{" "}
            <a
              href="https://huggingface.co/settings/tokens"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-primary underline underline-offset-2"
            >
              Create a read token
              <ExternalLink className="size-3" />
            </a>
          </FieldDescription>
        </Field>

        <FieldSeparator />

        {/* Cache-first loading */}
        <Field orientation="horizontal" className="justify-between gap-4">
          <FieldContent>
            <FieldLabel htmlFor="settings-offline-first" className="text-xs font-medium">
              Cache-first model loading
            </FieldLabel>
            <FieldDescription className="text-xs">
              Load VLM weights from the local Hugging Face cache first (
              <code>local_files_only=True</code>) and only contact the Hub when a model is not
              downloaded yet.
            </FieldDescription>
          </FieldContent>
          <Switch
            id="settings-offline-first"
            checked={hf.offlineFirst}
            onCheckedChange={(checked) => hf.setOfflineFirst(checked)}
          />
        </Field>

        {/* Disable Hub Kernels */}
        <Field orientation="horizontal" className="justify-between gap-4">
          <FieldContent>
            <FieldLabel htmlFor="settings-disable-kernels" className="text-xs font-medium">
              Disable Hugging Face Hub Kernels
            </FieldLabel>
            <FieldDescription className="text-xs">
              Sets <code>USE_HUB_KERNELS=0</code> so Transformers uses built-in PyTorch ops instead
              of querying <code>/api/kernels/...</code> on every run.
            </FieldDescription>
          </FieldContent>
          <Switch
            id="settings-disable-kernels"
            checked={hf.disableHubKernels}
            onCheckedChange={(checked) => hf.setDisableHubKernels(checked)}
          />
        </Field>

        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}
      </FieldGroup>

      <AlertDialog open={hf.confirmClearOpen} onOpenChange={hf.setConfirmClearOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove saved token?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete your saved Hugging Face token
              {settings?.hf_token_preview ? ` (${settings.hf_token_preview})` : ""} from LoRA Studio
              settings. You can enter a new token afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm" disabled={hf.saving}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              size="sm"
              disabled={hf.saving}
              onClick={() => void hf.handleClearToken()}
            >
              {hf.saving && <Spinner className="size-3.5" />}
              Remove token
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
