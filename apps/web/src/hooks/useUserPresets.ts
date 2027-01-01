import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  type PresetScope,
  type UserPreset,
  type UserPresetCreate,
  type UserPresetUpdate,
  type UserPresetUpsert,
} from "@/lib/api";
import {
  CACHE_KEYS,
  fetchWithCache,
  getCachedValue,
  setCachedValue,
  subscribeCacheKey,
} from "@/lib/app/query-cache";

const EMPTY_PRESETS: UserPreset[] = [];

export function useUserPresets(scope?: PresetScope, enabled = true) {
  const [allPresets, setAllPresets] = useState<UserPreset[]>(
    () => getCachedValue<UserPreset[]>(CACHE_KEYS.userPresets) ?? EMPTY_PRESETS,
  );
  const [loading, setLoading] = useState<boolean>(
    () => enabled && getCachedValue<UserPreset[]>(CACHE_KEYS.userPresets) === undefined,
  );
  const [saving, setSaving] = useState(false);

  const refreshPresets = useCallback(async (force = false) => {
    try {
      const data = await fetchWithCache<UserPreset[]>(
        CACHE_KEYS.userPresets,
        async () => (await api.listUserPresets()).presets ?? [],
        { force, staleMs: 60_000 },
      );
      setAllPresets(data);
      return data;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeCacheKey<UserPreset[]>(CACHE_KEYS.userPresets, (next) => {
      setAllPresets(next);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetchWithCache<UserPreset[]>(
      CACHE_KEYS.userPresets,
      async () => (await api.listUserPresets()).presets ?? [],
      { staleMs: 60_000 },
    )
      .then((data) => {
        if (active) setAllPresets(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  const applyLocalReplace = useCallback((updater: (prev: UserPreset[]) => UserPreset[]) => {
    const current = getCachedValue<UserPreset[]>(CACHE_KEYS.userPresets) ?? EMPTY_PRESETS;
    const next = updater(current);
    setCachedValue(CACHE_KEYS.userPresets, next);
    return next;
  }, []);

  const createPreset = useCallback(
    async (targetScope: PresetScope, body: UserPresetCreate): Promise<UserPreset> => {
      setSaving(true);
      try {
        const created = await api.createUserPreset(targetScope, body);
        applyLocalReplace((prev) => [...prev, created]);
        return created;
      } finally {
        setSaving(false);
      }
    },
    [applyLocalReplace],
  );

  const upsertPreset = useCallback(
    async (
      targetScope: PresetScope,
      presetId: string,
      body: UserPresetUpsert,
    ): Promise<UserPreset> => {
      setSaving(true);
      try {
        const saved = await api.upsertUserPreset(targetScope, presetId, body);
        applyLocalReplace((prev) => {
          const idx = prev.findIndex((p) => p.scope === targetScope && p.id === presetId);
          if (idx === -1) return [...prev, saved];
          const copy = prev.slice();
          copy[idx] = saved;
          return copy;
        });
        return saved;
      } finally {
        setSaving(false);
      }
    },
    [applyLocalReplace],
  );

  const updatePreset = useCallback(
    async (
      targetScope: PresetScope,
      presetId: string,
      body: UserPresetUpdate,
    ): Promise<UserPreset> => {
      setSaving(true);
      try {
        const updated = await api.updateUserPreset(targetScope, presetId, body);
        applyLocalReplace((prev) =>
          prev.map((p) => (p.scope === targetScope && p.id === presetId ? updated : p)),
        );
        return updated;
      } finally {
        setSaving(false);
      }
    },
    [applyLocalReplace],
  );

  const deletePreset = useCallback(
    async (targetScope: PresetScope, presetId: string): Promise<void> => {
      setSaving(true);
      try {
        await api.deleteUserPreset(targetScope, presetId);
        applyLocalReplace((prev) =>
          prev.filter((p) => !(p.scope === targetScope && p.id === presetId)),
        );
      } finally {
        setSaving(false);
      }
    },
    [applyLocalReplace],
  );

  const presets = useMemo(
    () => (scope ? allPresets.filter((p) => p.scope === scope) : allPresets),
    [allPresets, scope],
  );

  return {
    presets,
    allPresets,
    loading,
    saving,
    refreshPresets,
    createPreset,
    upsertPreset,
    updatePreset,
    deletePreset,
  };
}
