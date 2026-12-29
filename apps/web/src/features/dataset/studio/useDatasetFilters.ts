import { useCallback, useEffect, useState } from "react";

export function useDatasetFilters() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [qualityFilter, setQualityFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("default");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const resetFilters = useCallback((clearSearch = false) => {
    setActiveTagFilter(null);
    setQualityFilter("all");
    setSortBy("default");
    if (clearSearch) setSearch("");
  }, []);

  const resetFiltersImmediate = () => {
    setSearch("");
    setDebouncedSearch("");
    setActiveTagFilter(null);
    setQualityFilter("all");
    setSortBy("default");
  };

  return {
    search,
    setSearch,
    debouncedSearch,
    activeTagFilter,
    setActiveTagFilter,
    qualityFilter,
    setQualityFilter,
    sortBy,
    setSortBy,
    resetFilters,
    resetFiltersImmediate,
  };
}
