export const DEFAULT_DATA_SUBFOLDER = "LoRA-Studio";

const WINDOWS_DRIVE_ROOT_RE = /^[a-zA-Z]:[\\/]?$/;
const WINDOWS_DRIVE_PREFIX_RE = /^[a-zA-Z]:\//;
const POSIX_ROOT_RE = /^\/+$/;
const ANY_ROOT_RE = /^[\\/]+$/;

export function isDriveRootPath(rawPath: string): boolean {
  const trimmed = rawPath.trim();
  if (!trimmed) return false;
  return WINDOWS_DRIVE_ROOT_RE.test(trimmed) || POSIX_ROOT_RE.test(trimmed);
}

export function normalizeComparablePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (WINDOWS_DRIVE_ROOT_RE.test(trimmed)) {
    return `${trimmed.slice(0, 2).toLowerCase()}/`;
  }
  if (ANY_ROOT_RE.test(trimmed)) {
    return "/";
  }
  const normalized = trimmed.replaceAll("\\", "/").replace(/\/+$/, "");
  if (WINDOWS_DRIVE_PREFIX_RE.test(normalized)) {
    return normalized.toLowerCase();
  }
  return normalized;
}

export function isSamePath(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = a?.trim() ?? "";
  const right = b?.trim() ?? "";
  if (!left || !right) return false;
  return normalizeComparablePath(left) === normalizeComparablePath(right);
}

export function hasAppSubfolderName(
  rawPath: string,
  subfolder: string = DEFAULT_DATA_SUBFOLDER,
): boolean {
  const trimmed = rawPath.trim();
  if (!trimmed || isDriveRootPath(trimmed)) return false;
  const stripped = trimmed.replace(/[\\/]+$/, "");
  const segments = stripped.split(/[\\/]/);
  const last = segments[segments.length - 1] ?? "";
  return last.toLowerCase() === subfolder.toLowerCase();
}

export function joinSubfolder(rawPath: string, subfolder: string = DEFAULT_DATA_SUBFOLDER): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (WINDOWS_DRIVE_ROOT_RE.test(trimmed)) {
    return `${trimmed.slice(0, 2)}\\${subfolder}`;
  }
  if (POSIX_ROOT_RE.test(trimmed)) {
    return `/${subfolder}`;
  }
  const sep = trimmed.includes("\\") || /^[a-zA-Z]:/.test(trimmed) ? "\\" : "/";
  const stripped = trimmed.replace(/[\\/]+$/, "");
  return `${stripped}${sep}${subfolder}`;
}

export interface ResolvedTargetDataDir {
  resolvedPath: string;
  subfolderAppended: boolean;
  alreadyNamedSubfolder: boolean;
  isDefaultDir: boolean;
  inputIsDriveRoot: boolean;
  resolvedIsDriveRoot: boolean;
}

export function resolveTargetDataDir(
  rawTargetDir: string,
  options: {
    createSubfolder: boolean;
    defaultDir?: string | null;
    subfolder?: string;
  },
): ResolvedTargetDataDir {
  const trimmed = rawTargetDir.trim();
  if (!trimmed) {
    return {
      resolvedPath: "",
      subfolderAppended: false,
      alreadyNamedSubfolder: false,
      isDefaultDir: false,
      inputIsDriveRoot: false,
      resolvedIsDriveRoot: false,
    };
  }

  const subfolder = options.subfolder ?? DEFAULT_DATA_SUBFOLDER;
  const inputIsDriveRoot = isDriveRootPath(trimmed);
  const isDefaultDir = isSamePath(trimmed, options.defaultDir);
  const alreadyNamedSubfolder = hasAppSubfolderName(trimmed, subfolder);
  const shouldAppend = options.createSubfolder && !alreadyNamedSubfolder && !isDefaultDir;
  const resolvedPath = shouldAppend ? joinSubfolder(trimmed, subfolder) : trimmed;

  return {
    resolvedPath,
    subfolderAppended: shouldAppend,
    alreadyNamedSubfolder,
    isDefaultDir,
    inputIsDriveRoot,
    resolvedIsDriveRoot: isDriveRootPath(resolvedPath),
  };
}
