import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BatchPreviewSample } from "@/lib/api";
import { parseCustomPhrases } from "./inspectorUtils";

interface UseInspectorBatchStateParams {
  defaultTriggerWord: string;
  onBatchReplace: (
    find: string,
    replace: string,
    opts: { caseSensitive: boolean; useRegex: boolean; dryRun?: boolean },
  ) => Promise<{ matched_count: number; preview_samples: BatchPreviewSample[] } | undefined>;
  onBatchClean: (opts: {
    useDefaultBlacklist: boolean;
    customPhrases: string[];
    deduplicateTags: boolean;
    dryRun?: boolean;
  }) => Promise<{ matched_count: number; preview_samples: BatchPreviewSample[] } | undefined>;
}

export function useInspectorBatchState({
  defaultTriggerWord,
  onBatchReplace,
  onBatchClean,
}: UseInspectorBatchStateParams) {
  const [batchTrigger, setBatchTrigger] = useState(defaultTriggerWord);
  const [triggerSeparator, setTriggerSeparator] = useState(", ");
  const [prevDefaultTrigger, setPrevDefaultTrigger] = useState(defaultTriggerWord);

  const [findText, setFindTextState] = useState("");
  const [replaceText, setReplaceTextState] = useState("");
  const [caseSensitive, setCaseSensitiveState] = useState(false);
  const [useRegex, setUseRegexState] = useState(false);
  const [replacePreview, setReplacePreviewState] = useState<{
    matched: number;
    samples: BatchPreviewSample[];
  } | null>(null);

  const [useDefaultBlacklist, setUseDefaultBlacklistState] = useState(true);
  const [customBlacklistText, setCustomBlacklistTextState] = useState("");
  const [deduplicateTags, setDeduplicateTagsState] = useState(false);
  const [cleanPreview, setCleanPreviewState] = useState<{
    matched: number;
    samples: BatchPreviewSample[];
  } | null>(null);

  const mountedRef = useRef(true);
  const replacePreviewSeqRef = useRef(0);
  const cleanPreviewSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      replacePreviewSeqRef.current += 1;
      cleanPreviewSeqRef.current += 1;
    };
  }, []);

  if (defaultTriggerWord !== prevDefaultTrigger) {
    setPrevDefaultTrigger(defaultTriggerWord);
    setBatchTrigger(defaultTriggerWord);
  }

  const parsedCustomPhrases = useMemo(
    () => parseCustomPhrases(customBlacklistText),
    [customBlacklistText],
  );

  const setFindText = useCallback((value: string) => {
    replacePreviewSeqRef.current += 1;
    setFindTextState(value);
  }, []);

  const setReplaceText = useCallback((value: string) => {
    replacePreviewSeqRef.current += 1;
    setReplaceTextState(value);
  }, []);

  const setCaseSensitive = useCallback((value: boolean) => {
    replacePreviewSeqRef.current += 1;
    setCaseSensitiveState(value);
  }, []);

  const setUseRegex = useCallback((value: boolean) => {
    replacePreviewSeqRef.current += 1;
    setUseRegexState(value);
  }, []);

  const setReplacePreview = useCallback(
    (value: { matched: number; samples: BatchPreviewSample[] } | null) => {
      replacePreviewSeqRef.current += 1;
      setReplacePreviewState(value);
    },
    [],
  );

  const setUseDefaultBlacklist = useCallback((value: boolean) => {
    cleanPreviewSeqRef.current += 1;
    setUseDefaultBlacklistState(value);
  }, []);

  const setCustomBlacklistText = useCallback((value: string) => {
    cleanPreviewSeqRef.current += 1;
    setCustomBlacklistTextState(value);
  }, []);

  const setDeduplicateTags = useCallback((value: boolean) => {
    cleanPreviewSeqRef.current += 1;
    setDeduplicateTagsState(value);
  }, []);

  const setCleanPreview = useCallback(
    (value: { matched: number; samples: BatchPreviewSample[] } | null) => {
      cleanPreviewSeqRef.current += 1;
      setCleanPreviewState(value);
    },
    [],
  );

  const handlePreviewReplace = async () => {
    if (!findText) return;
    const seq = ++replacePreviewSeqRef.current;
    const res = await onBatchReplace(findText, replaceText, {
      caseSensitive,
      useRegex,
      dryRun: true,
    });
    if (res && mountedRef.current && seq === replacePreviewSeqRef.current) {
      setReplacePreviewState({ matched: res.matched_count, samples: res.preview_samples });
    }
  };

  const handleApplyReplace = async () => {
    if (!findText) return;
    replacePreviewSeqRef.current += 1;
    await onBatchReplace(findText, replaceText, { caseSensitive, useRegex, dryRun: false });
    replacePreviewSeqRef.current += 1;
    if (mountedRef.current) {
      setReplacePreviewState(null);
    }
  };

  const handlePreviewClean = async () => {
    const seq = ++cleanPreviewSeqRef.current;
    const res = await onBatchClean({
      useDefaultBlacklist,
      customPhrases: parsedCustomPhrases,
      deduplicateTags,
      dryRun: true,
    });
    if (res && mountedRef.current && seq === cleanPreviewSeqRef.current) {
      setCleanPreviewState({ matched: res.matched_count, samples: res.preview_samples });
    }
  };

  const handleApplyClean = async () => {
    cleanPreviewSeqRef.current += 1;
    await onBatchClean({
      useDefaultBlacklist,
      customPhrases: parsedCustomPhrases,
      deduplicateTags,
      dryRun: false,
    });
    cleanPreviewSeqRef.current += 1;
    if (mountedRef.current) {
      setCleanPreviewState(null);
    }
  };

  const prefillFindTerm = useCallback((tagText: string) => {
    replacePreviewSeqRef.current += 1;
    setFindTextState(tagText);
    setReplaceTextState("");
    setUseRegexState(false);
    setReplacePreviewState(null);
  }, []);

  return {
    batchTrigger,
    setBatchTrigger,
    triggerSeparator,
    setTriggerSeparator,
    findText,
    setFindText,
    replaceText,
    setReplaceText,
    caseSensitive,
    setCaseSensitive,
    useRegex,
    setUseRegex,
    replacePreview,
    setReplacePreview,
    useDefaultBlacklist,
    setUseDefaultBlacklist,
    customBlacklistText,
    setCustomBlacklistText,
    deduplicateTags,
    setDeduplicateTags,
    cleanPreview,
    setCleanPreview,
    parsedCustomPhrases,
    handlePreviewReplace,
    handleApplyReplace,
    handlePreviewClean,
    handleApplyClean,
    prefillFindTerm,
  };
}
