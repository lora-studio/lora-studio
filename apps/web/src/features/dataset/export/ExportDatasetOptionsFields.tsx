import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type ExportFormat,
  type ExportImageFormat,
  FORMAT_OPTIONS,
  IMAGE_FORMAT_OPTIONS,
  MAX_RES_OPTIONS,
} from "./exportDatasetUtils";

interface ExportDatasetOptionsFieldsProps {
  format: ExportFormat;
  imageFormat: ExportImageFormat;
  maxResChoice: string;
  kohyaRepeats: number;
  customFilename: string;
  defaultExportName: string;
  canExportToFolder: boolean;
  applyCrops: boolean;
  croppedCount: number;
  onlyTagged: boolean;
  includeExcluded: boolean;
  renameSequential: boolean;
  includeManifest: boolean;
  includeTrigger: boolean;
  triggerWord: string;
  onlySelected: boolean;
  selectedCount: number;
  exporting: boolean;
  onFormatChange: (format: ExportFormat) => void;
  onImageFormatChange: (format: ExportImageFormat) => void;
  onMaxResChange: (value: string) => void;
  onKohyaRepeatsChange: (value: number) => void;
  onCustomFilenameChange: (value: string) => void;
  onApplyCropsChange: (checked: boolean) => void;
  onOnlyTaggedChange: (checked: boolean) => void;
  onIncludeExcludedChange: (checked: boolean) => void;
  onRenameSequentialChange: (checked: boolean) => void;
  onIncludeManifestChange: (checked: boolean) => void;
  onIncludeTriggerChange: (checked: boolean) => void;
  onOnlySelectedChange: (checked: boolean) => void;
}

export function ExportDatasetOptionsFields({
  format,
  imageFormat,
  maxResChoice,
  kohyaRepeats,
  customFilename,
  defaultExportName,
  canExportToFolder,
  applyCrops,
  croppedCount,
  onlyTagged,
  includeExcluded,
  renameSequential,
  includeManifest,
  includeTrigger,
  triggerWord,
  onlySelected,
  selectedCount,
  exporting,
  onFormatChange,
  onImageFormatChange,
  onMaxResChange,
  onKohyaRepeatsChange,
  onCustomFilenameChange,
  onApplyCropsChange,
  onOnlyTaggedChange,
  onIncludeExcludedChange,
  onRenameSequentialChange,
  onIncludeManifestChange,
  onIncludeTriggerChange,
  onOnlySelectedChange,
}: ExportDatasetOptionsFieldsProps) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="export-format" className="text-xs text-muted-foreground">
            Dataset Layout
          </FieldLabel>
          <Select
            value={format}
            onValueChange={(v) => {
              if (v) onFormatChange(v as ExportFormat);
            }}
            disabled={exporting}
          >
            <SelectTrigger id="export-format" className="w-full">
              <SelectValue>
                {FORMAT_OPTIONS.find((o) => o.value === format)?.label ?? format}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {FORMAT_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription className="text-[11px]">
            {FORMAT_OPTIONS.find((o) => o.value === format)?.hint}
          </FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="export-image-format" className="text-xs text-muted-foreground">
            Image Format
          </FieldLabel>
          <Select
            value={imageFormat}
            onValueChange={(v) => {
              if (v) onImageFormatChange(v as ExportImageFormat);
            }}
            disabled={exporting}
          >
            <SelectTrigger id="export-image-format" className="w-full">
              <SelectValue>
                {IMAGE_FORMAT_OPTIONS.find((o) => o.value === imageFormat)?.label ?? imageFormat}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {IMAGE_FORMAT_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldLabel htmlFor="export-max-res" className="text-xs text-muted-foreground">
            Downscale Oversized Photos
          </FieldLabel>
          <Select
            value={maxResChoice}
            onValueChange={(v) => {
              if (v) onMaxResChange(v);
            }}
            disabled={exporting}
          >
            <SelectTrigger id="export-max-res" className="w-full">
              <SelectValue>
                {MAX_RES_OPTIONS.find((o) => o.value === maxResChoice)?.label ?? maxResChoice}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {MAX_RES_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        {format === "kohya" && (
          <Field>
            <FieldLabel htmlFor="export-kohya-repeats" className="text-xs text-muted-foreground">
              Kohya Repeats
            </FieldLabel>
            <Input
              id="export-kohya-repeats"
              type="number"
              min={1}
              max={500}
              value={kohyaRepeats}
              onChange={(e) => onKohyaRepeatsChange(Number(e.target.value) || 1)}
              disabled={exporting}
            />
          </Field>
        )}

        <Field className={format === "kohya" ? "" : "sm:col-span-2"}>
          <FieldLabel htmlFor="export-name" className="text-xs text-muted-foreground">
            Export Name (optional)
          </FieldLabel>
          <Input
            id="export-name"
            type="text"
            value={customFilename}
            onChange={(e) => onCustomFilenameChange(e.target.value)}
            placeholder={defaultExportName}
            disabled={exporting}
          />
          {canExportToFolder && (
            <FieldDescription className="text-[11px]">
              Used for the ZIP filename or exported subfolder name.
            </FieldDescription>
          )}
        </Field>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        <Field orientation="horizontal" className="w-auto">
          <Checkbox
            id="export-apply-crops"
            checked={applyCrops}
            onCheckedChange={(checked) => onApplyCropsChange(checked === true)}
            disabled={exporting}
          />
          <FieldLabel htmlFor="export-apply-crops" className="cursor-pointer text-xs font-normal">
            Apply saved crop frames{croppedCount > 0 ? ` (${croppedCount})` : ""}
          </FieldLabel>
        </Field>

        <Field orientation="horizontal" className="w-auto">
          <Checkbox
            id="export-only-tagged"
            checked={onlyTagged}
            onCheckedChange={(checked) => onOnlyTaggedChange(checked === true)}
            disabled={exporting}
          />
          <FieldLabel htmlFor="export-only-tagged" className="cursor-pointer text-xs font-normal">
            Only captioned images
          </FieldLabel>
        </Field>

        <Field orientation="horizontal" className="w-auto">
          <Checkbox
            id="export-include-excluded"
            checked={includeExcluded}
            onCheckedChange={(checked) => onIncludeExcludedChange(checked === true)}
            disabled={exporting}
          />
          <FieldLabel
            htmlFor="export-include-excluded"
            className="cursor-pointer text-xs font-normal"
          >
            Include excluded images
          </FieldLabel>
        </Field>

        <Field orientation="horizontal" className="w-auto">
          <Checkbox
            id="export-rename-seq"
            checked={renameSequential}
            onCheckedChange={(checked) => onRenameSequentialChange(checked === true)}
            disabled={exporting}
          />
          <FieldLabel htmlFor="export-rename-seq" className="cursor-pointer text-xs font-normal">
            Sequential names (0001...)
          </FieldLabel>
        </Field>

        {triggerWord.trim() && (
          <Field orientation="horizontal" className="w-auto sm:col-span-2">
            <Checkbox
              id="export-include-trigger"
              checked={includeTrigger}
              onCheckedChange={(checked) => onIncludeTriggerChange(checked === true)}
              disabled={exporting}
            />
            <FieldLabel
              htmlFor="export-include-trigger"
              className="cursor-pointer text-xs font-normal"
            >
              Include trigger word (&ldquo;{triggerWord.trim()}&rdquo;) in exported captions
            </FieldLabel>
          </Field>
        )}

        <Field orientation="horizontal" className="w-auto sm:col-span-2">
          <Checkbox
            id="export-include-manifest"
            checked={includeManifest}
            onCheckedChange={(checked) => onIncludeManifestChange(checked === true)}
            disabled={exporting}
          />
          <FieldLabel
            htmlFor="export-include-manifest"
            className="cursor-pointer text-xs font-normal"
          >
            Include LoRA Studio manifest (enables 1-click collection re-import)
          </FieldLabel>
        </Field>

        {selectedCount > 0 && (
          <Field orientation="horizontal" className="w-auto sm:col-span-2">
            <Checkbox
              id="export-only-selected"
              checked={onlySelected}
              onCheckedChange={(checked) => onOnlySelectedChange(checked === true)}
              disabled={exporting}
            />
            <FieldLabel
              htmlFor="export-only-selected"
              className="cursor-pointer text-xs font-normal"
            >
              Only selected ({selectedCount})
            </FieldLabel>
          </Field>
        )}
      </div>
    </>
  );
}
