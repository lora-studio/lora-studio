import { Eye, EyeOff } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { TelegramSpoiler } from "@/components/ui/telegram-spoiler";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface SavedTokenSpoilerFieldProps {
  revealed: boolean;
  revealedToken: string | null;
  maskedToken: string;
  copied: boolean;
  onReveal: () => void;
  onCopy: () => void;
  itemLabel?: string;
}

export function SavedTokenSpoilerField({
  revealed,
  revealedToken,
  maskedToken,
  copied,
  onReveal,
  onCopy,
  itemLabel = "token",
}: SavedTokenSpoilerFieldProps) {
  return (
    <InputGroup className="flex-1">
      <Tooltip>
        <TooltipTrigger
          render={<div className="flex min-w-0 flex-1 items-center overflow-hidden px-2.5" />}
        >
          <TelegramSpoiler
            revealed={revealed}
            onReveal={onReveal}
            onRevealedClick={onCopy}
            revealedLabel={copied ? "Copied" : `Click to copy ${itemLabel}`}
            maskText={maskedToken}
            className="w-full font-mono text-xs"
          >
            {revealedToken ?? maskedToken}
          </TelegramSpoiler>
        </TooltipTrigger>
        <TooltipContent>
          {revealed
            ? copied
              ? "Copied!"
              : `Click to copy ${itemLabel}`
            : `Click to reveal ${itemLabel}`}
        </TooltipContent>
      </Tooltip>
    </InputGroup>
  );
}

interface SecretTokenInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  show: boolean;
  onToggleShow: () => void;
  placeholder: string;
  ariaInvalid?: boolean;
}

export function SecretTokenInput({
  id,
  value,
  onChange,
  show,
  onToggleShow,
  placeholder,
  ariaInvalid,
}: SecretTokenInputProps) {
  return (
    <InputGroup className="flex-1">
      <InputGroupInput
        id={id}
        type={show ? "text" : "password"}
        value={value}
        aria-invalid={ariaInvalid}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="font-mono text-xs"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      <InputGroupAddon align="inline-end" className="gap-1.5">
        <Separator orientation="vertical" className="h-4 self-center" />
        <Tooltip>
          <TooltipTrigger
            render={
              <InputGroupButton
                size="icon-xs"
                aria-pressed={show}
                aria-label={show ? "Hide token" : "Show token"}
                onClick={onToggleShow}
              />
            }
          >
            {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </TooltipTrigger>
          <TooltipContent>{show ? "Hide token" : "Show token"}</TooltipContent>
        </Tooltip>
      </InputGroupAddon>
    </InputGroup>
  );
}
