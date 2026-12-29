import { AlertCircle } from "lucide-react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ProjectModality } from "@/lib/api";
import { getProjectFormPlaceholders, type ResolutionOption } from "./projectFormHelpers";
import { TriggerWordField } from "./TriggerWordField";

interface DatasetMetadataFieldsProps {
  idPrefix: string;
  modality: ProjectModality;
  nameLabel: string;
  name: string;
  onNameChange: (value: string) => void;
  onNameBlur?: () => void;
  nameInvalid?: boolean;
  nameAutoFocus?: boolean;
  triggerWord: string;
  onTriggerWordChange: (value: string) => void;
  triggerAutoFocus?: boolean;
  triggerHelperText?: string;
  targetResolution: number;
  onTargetResolutionChange: (value: number) => void;
  resolutionOptions: readonly ResolutionOption[];
  description: string;
  onDescriptionChange: (value: string) => void;
  disabled?: boolean;
}

export function DatasetMetadataFields({
  idPrefix,
  modality,
  nameLabel,
  name,
  onNameChange,
  onNameBlur,
  nameInvalid = false,
  nameAutoFocus = false,
  triggerWord,
  onTriggerWordChange,
  triggerAutoFocus = false,
  triggerHelperText,
  targetResolution,
  onTargetResolutionChange,
  resolutionOptions,
  description,
  onDescriptionChange,
  disabled = false,
}: DatasetMetadataFieldsProps) {
  const placeholders = getProjectFormPlaceholders(modality);
  const nameId = `${idPrefix}-name`;
  const nameErrorId = `${idPrefix}-name-error`;
  const triggerId = `${idPrefix}-trigger`;
  const resId = `${idPrefix}-res`;
  const descId = `${idPrefix}-description`;

  return (
    <>
      <Field data-invalid={nameInvalid || undefined}>
        <FieldLabel htmlFor={nameId} className="text-xs">
          {nameLabel}
        </FieldLabel>
        <Input
          id={nameId}
          name="name"
          type="text"
          required
          maxLength={120}
          autoFocus={nameAutoFocus}
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          onBlur={onNameBlur}
          aria-invalid={nameInvalid || undefined}
          aria-describedby={nameInvalid ? nameErrorId : undefined}
          placeholder={placeholders.name}
        />
        {nameInvalid && (
          <p
            id={nameErrorId}
            role="status"
            aria-live="polite"
            className="flex items-start gap-1.5 text-[11px] leading-snug text-destructive"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>Project name is required.</span>
          </p>
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <TriggerWordField
          id={triggerId}
          modality={modality}
          value={triggerWord}
          onChange={onTriggerWordChange}
          autoFocus={triggerAutoFocus}
          disabled={disabled}
          helperText={triggerHelperText}
        />

        <Field>
          <FieldLabel htmlFor={resId} className="text-xs">
            Target Base Resolution
          </FieldLabel>
          <Select
            value={String(targetResolution)}
            onValueChange={(v) => {
              if (v) onTargetResolutionChange(Number(v));
            }}
          >
            <SelectTrigger id={resId} className="w-full">
              <SelectValue>
                {resolutionOptions.find((o) => o.value === String(targetResolution))?.label ??
                  `${targetResolution}px`}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {resolutionOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription className="text-[11px]">
            Controls aspect-ratio buckets and low-resolution checks.
          </FieldDescription>
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor={descId} className="text-xs">
          Description (optional)
        </FieldLabel>
        <Textarea
          id={descId}
          name="description"
          rows={2}
          maxLength={500}
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder={placeholders.description}
          className="text-xs"
        />
      </Field>
    </>
  );
}
