const FORBIDDEN_FILENAME_CHARS_RE = /[/\\:*?"<>|]/;
const WINDOWS_RESERVED_NAMES = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

export const MAX_ITEM_FILENAME_LENGTH = 180;

export function splitItemFilename(filename: string): { stem: string; ext: string } {
  const lastDot = filename.lastIndexOf(".");
  if (lastDot <= 0) {
    return { stem: filename, ext: "" };
  }
  return {
    stem: filename.slice(0, lastDot),
    ext: filename.slice(lastDot),
  };
}

export function validateItemStemClient(rawStem: string, ext: string): string | null {
  for (let i = 0; i < rawStem.length; i++) {
    const code = rawStem.charCodeAt(i);
    if (code < 32 || code === 127) {
      return "Filename cannot contain control characters.";
    }
  }
  const stem = rawStem.trim();
  if (!stem) {
    return "Filename cannot be empty.";
  }
  if (FORBIDDEN_FILENAME_CHARS_RE.test(stem)) {
    return 'Cannot contain / \\ : * ? " < > | characters.';
  }
  if (stem === "." || stem === ".." || stem.replace(/[.\s]/g, "") === "") {
    return "Filename cannot be empty.";
  }
  if (stem.endsWith(".") || stem.endsWith(" ")) {
    return "Filename cannot end with a dot or space.";
  }
  const finalName = `${stem}${ext}`;
  if (finalName.length > MAX_ITEM_FILENAME_LENGTH) {
    return `Filename must be ${MAX_ITEM_FILENAME_LENGTH} characters or fewer.`;
  }
  const baseName = finalName.split(".")[0].trim().toUpperCase();
  if (WINDOWS_RESERVED_NAMES.has(baseName)) {
    return "Reserved system filename is not allowed.";
  }
  return null;
}
