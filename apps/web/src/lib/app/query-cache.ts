interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

type CacheListener = (data: unknown) => void;

const cacheStore = new Map<string, CacheEntry<unknown>>();
const inFlightStore = new Map<string, Promise<unknown>>();
const keyVersions = new Map<string, number>();
const subscribers = new Map<string, Set<CacheListener>>();
let versionSeq = 0;
let clearVersion = 0;

/** Centralized keys for client-side stale-while-revalidate caching. */
export const CACHE_KEYS = {
  appSettings: "system:app-settings",
  health: "system:health",
  datasets: "dataset:list",
  trainingPresets: "training:presets",
  hardwareCapabilities: "system:hardware-capabilities",
  modelStorage: "system:model-storage",
  catalogStatus: "system:catalog-status",
  userPresets: "system:user-presets",
  storageOverview: "system:storage-overview",
  remoteConfig: "system:remote-config",
  hostAccess: "system:host-access",
  diagnosticReportPrefix: "system:diagnostic-report:",
  diagnosticReport: (scopeKey: string) => `system:diagnostic-report:${scopeKey}`,
  diskUsagePrefix: "system:disk-usage:",
  diskUsage: (path: string) => `system:disk-usage:${path}`,
  projectExportJobsPrefix: "project:export-jobs:",
  projectExportJobs: (projectId: string) => `project:export-jobs:${projectId}`,
} as const;

export function getCachedValue<T>(key: string): T | undefined {
  const entry = cacheStore.get(key);
  return entry ? (entry.data as T) : undefined;
}

export function getCacheAgeMs(key: string): number | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  return Math.max(0, Date.now() - entry.updatedAt);
}

function notifySubscribers(key: string, data: unknown): void {
  const listeners = subscribers.get(key);
  if (!listeners || listeners.size === 0) return;
  for (const listener of listeners) {
    listener(data);
  }
}

function writeCacheValue<T>(key: string, data: T): T {
  cacheStore.set(key, { data, updatedAt: Date.now() });
  notifySubscribers(key, data);
  return data;
}

export function setCachedValue<T>(key: string, data: T): T {
  keyVersions.set(key, ++versionSeq);
  inFlightStore.delete(key);
  return writeCacheValue(key, data);
}

export function invalidateCache(keyOrPrefix: string): void {
  if (keyOrPrefix.endsWith(":")) {
    const keys = new Set<string>();
    for (const key of cacheStore.keys()) {
      if (key.startsWith(keyOrPrefix)) keys.add(key);
    }
    for (const key of inFlightStore.keys()) {
      if (key.startsWith(keyOrPrefix)) keys.add(key);
    }
    for (const key of keys) {
      cacheStore.delete(key);
      inFlightStore.delete(key);
      keyVersions.set(key, ++versionSeq);
    }
    return;
  }
  cacheStore.delete(keyOrPrefix);
  inFlightStore.delete(keyOrPrefix);
  keyVersions.set(keyOrPrefix, ++versionSeq);
}

export function clearQueryCache(): void {
  clearVersion = ++versionSeq;
  cacheStore.clear();
  inFlightStore.clear();
  keyVersions.clear();
}

export function subscribeCacheKey<T>(key: string, listener: (data: T) => void): () => void {
  let set = subscribers.get(key);
  if (!set) {
    set = new Set();
    subscribers.set(key, set);
  }
  const wrapped: CacheListener = (value) => {
    listener(value as T);
  };
  set.add(wrapped);
  return () => {
    const current = subscribers.get(key);
    if (!current) return;
    current.delete(wrapped);
    if (current.size === 0) {
      subscribers.delete(key);
    }
  };
}

interface FetchWithCacheOptions {
  /** Bypass freshness window and in-flight deduplication. */
  force?: boolean;
  /** Skip network fetch when cached value is younger than this threshold (ms). */
  staleMs?: number;
}

export function fetchWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: FetchWithCacheOptions,
): Promise<T> {
  const force = options?.force ?? false;
  const staleMs = options?.staleMs;

  if (!force && staleMs !== undefined) {
    const entry = cacheStore.get(key);
    if (entry && Date.now() - entry.updatedAt < staleMs) {
      return Promise.resolve(entry.data as T);
    }
  }

  if (!force) {
    const existing = inFlightStore.get(key);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const reqVersion = ++versionSeq;
  keyVersions.set(key, reqVersion);

  const promise = fetcher()
    .then((data) => {
      if (reqVersion > clearVersion && keyVersions.get(key) === reqVersion) {
        return writeCacheValue(key, data);
      }
      return data;
    })
    .finally(() => {
      if (inFlightStore.get(key) === promise) {
        inFlightStore.delete(key);
      }
    });

  inFlightStore.set(key, promise);
  return promise;
}
