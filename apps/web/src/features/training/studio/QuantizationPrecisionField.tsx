import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { TrainingConfig } from "@/lib/api";
import { QUANTIZATION_PRECISION_OPTIONS } from "./trainingConfigHelpers";

interface QuantizationPrecisionFieldProps {
  quantize: boolean;
  value: NonNullable<TrainingConfig["quantization_precision"]>;
  modelDefaultQtype?: string | null;
  onChange: (value: NonNullable<TrainingConfig["quantization_precision"]>) => void;
}

function formatDefaultQtypeHint(modelDefaultQtype?: string | null): string {
  if (modelDefaultQtype === "uint4") return "Uses model default (4-bit / uint4).";
  if (modelDefaultQtype === "uint3") return "Uses model default (3-bit / uint3).";
  if (modelDefaultQtype === "qfloat8" || modelDefaultQtype === "float8") {
    return "Uses model default (FP8 / qfloat8).";
  }
  return "Uses engine default (FP8).";
}

export function QuantizationPrecisionField({
  quantize,
  value,
  modelDefaultQtype,
  onChange,
}: QuantizationPrecisionFieldProps) {
  const displayLabel =
    QUANTIZATION_PRECISION_OPTIONS.find((opt) => opt.value === value)?.label ?? value;
  const helpText = !quantize
    ? 'Enable "Quantize base model" to choose a quantization format.'
    : value === "uint4" || value === "uint3"
      ? "4-bit / 3-bit cuts DiT & text encoder weight memory in VRAM & RAM via ai-toolkit UIntX."
      : value === "qfloat8"
        ? "Uses 8-bit FP8 quantization for both transformer and text encoder."
        : formatDefaultQtypeHint(modelDefaultQtype);

  return (
    <Field>
      <FieldLabel htmlFor="train-quantization-precision" className="text-xs">
        Quantization Precision
      </FieldLabel>
      <Select
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next as NonNullable<TrainingConfig["quantization_precision"]>);
          }
        }}
        disabled={!quantize}
      >
        <SelectTrigger
          id="train-quantization-precision"
          aria-describedby="train-quantization-precision-help"
          className="w-full"
        >
          <SelectValue>{displayLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {QUANTIZATION_PRECISION_OPTIONS.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription id="train-quantization-precision-help" className="text-[11px] leading-snug">
        {helpText}
      </FieldDescription>
    </Field>
  );
}
