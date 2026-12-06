import { useEffect, useState } from "react";
import { loadBootstrap, queryAnalyticsWorker, warmupAnalyticsWorker } from "@/services/dataService";
import { useDashboardStore } from "@/store/useDashboardStore";
import type { ExecutiveBootstrap, FilteredAnalyticsResult } from "@/types/analytics";

export function useBootstrapData() {
  const [data, setData] = useState<ExecutiveBootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    loadBootstrap()
      .then((res) => {
        if (!active) return;
        setData(res);
        setLoading(false);
        // Warm up Web Worker cubes after initial executive render
        if (typeof window !== "undefined") {
          setTimeout(() => warmupAnalyticsWorker(), 120);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load bootstrap dataset");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { data, error, loading };
}

export function useFilteredAnalytics() {
  const filters = useDashboardStore((s) => s.filters);
  const [filtered, setFiltered] = useState<FilteredAnalyticsResult | null>(null);
  const [computing, setComputing] = useState(false);
  const [workerError, setWorkerError] = useState<string | null>(null);

  const hasAnyFilter =
    filters.startDate !== "2016-09-04" ||
    filters.endDate !== "2018-10-17" ||
    filters.states.length > 0 ||
    filters.cities.length > 0 ||
    filters.categories.length > 0 ||
    filters.sellers.length > 0 ||
    filters.statuses.length > 0 ||
    filters.paymentTypes.length > 0 ||
    filters.reviewScores.length > 0 ||
    filters.searchQuery.trim().length > 0;

  useEffect(() => {
    if (!hasAnyFilter) {
      setFiltered(null);
      setComputing(false);
      return;
    }

    let cancelled = false;
    setComputing(true);
    const timer = setTimeout(() => {
      queryAnalyticsWorker(filters)
        .then((res) => {
          if (cancelled) return;
          setFiltered(res);
          setWorkerError(null);
          setComputing(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setWorkerError(err instanceof Error ? err.message : "Filter query failed");
          setComputing(false);
        });
    }, filters.searchQuery ? 150 : 20);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filters, hasAnyFilter]);

  return { filtered, computing, workerError, hasAnyFilter };
}

export function useLazyAsset<T>(loader: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loader()
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to fetch analytical dataset");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loader]);

  return { data, loading, error };
}
