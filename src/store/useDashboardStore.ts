import { create } from "zustand";
import type { GlobalFilters, ThemeMode } from "@/types/analytics";

export const DEFAULT_FILTERS: GlobalFilters = {
  startDate: "2016-09-04",
  endDate: "2018-10-17",
  states: [],
  cities: [],
  categories: [],
  sellers: [],
  statuses: [],
  paymentTypes: [],
  reviewScores: [],
  searchQuery: "",
};

export interface DrilldownPayload {
  title: string;
  subtitle?: string;
  kind: "kpi" | "state" | "category" | "seller" | "insight" | "order_status";
  metricDefinition?: string;
  rows: Array<{ label: string; value: string; note?: string }>;
  filterAction?: {
    label: string;
    apply: () => void;
  };
}

interface DashboardState {
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  reducedMotion: boolean;
  filters: GlobalFilters;
  drilldown: DrilldownPayload | null;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setReducedMotion: (val: boolean) => void;
  setFilters: (patch: Partial<GlobalFilters>) => void;
  toggleFilterValue: (
    key: "states" | "cities" | "categories" | "sellers" | "statuses" | "paymentTypes",
    value: string
  ) => void;
  toggleReviewScore: (score: number) => void;
  resetFilters: () => void;
  openDrilldown: (payload: DrilldownPayload) => void;
  closeDrilldown: () => void;
  hydrateFromUrl: () => void;
}

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "obsidian";
  const saved = window.localStorage.getItem("aurevia_theme");
  if (saved === "pearl" || saved === "obsidian") return saved;
  return "obsidian";
}

function getInitialReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

function syncFiltersToUrl(filters: GlobalFilters): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams();
  if (filters.startDate !== DEFAULT_FILTERS.startDate) params.set("from", filters.startDate);
  if (filters.endDate !== DEFAULT_FILTERS.endDate) params.set("to", filters.endDate);
  if (filters.states.length) params.set("states", filters.states.join(","));
  if (filters.cities.length) params.set("cities", filters.cities.join(","));
  if (filters.categories.length) params.set("cats", filters.categories.join(","));
  if (filters.sellers.length) params.set("sellers", filters.sellers.join(","));
  if (filters.statuses.length) params.set("status", filters.statuses.join(","));
  if (filters.paymentTypes.length) params.set("pay", filters.paymentTypes.join(","));
  if (filters.reviewScores.length) params.set("rev", filters.reviewScores.join(","));
  if (filters.searchQuery.trim()) params.set("q", filters.searchQuery.trim());
  const qs = params.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
  window.history.replaceState(null, "", nextUrl);
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  theme: getInitialTheme(),
  sidebarCollapsed: false,
  reducedMotion: getInitialReducedMotion(),
  filters: { ...DEFAULT_FILTERS },
  drilldown: null,

  setTheme: (theme) => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = theme;
      window.localStorage.setItem("aurevia_theme", theme);
    }
    set({ theme });
  },

  toggleTheme: () => {
    const next = get().theme === "obsidian" ? "pearl" : "obsidian";
    get().setTheme(next);
  },

  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),

  setFilters: (patch) => {
    const next = { ...get().filters, ...patch };
    syncFiltersToUrl(next);
    set({ filters: next });
  },

  toggleFilterValue: (key, value) => {
    const cur = get().filters[key];
    const nextArr = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
    get().setFilters({ [key]: nextArr });
  },

  toggleReviewScore: (score) => {
    const cur = get().filters.reviewScores;
    const nextArr = cur.includes(score) ? cur.filter((x) => x !== score) : [...cur, score];
    get().setFilters({ reviewScores: nextArr });
  },

  resetFilters: () => {
    syncFiltersToUrl(DEFAULT_FILTERS);
    set({ filters: { ...DEFAULT_FILTERS } });
  },

  openDrilldown: (drilldown) => set({ drilldown }),
  closeDrilldown: () => set({ drilldown: null }),

  hydrateFromUrl: () => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const split = (k: string) => {
      const v = p.get(k);
      return v ? v.split(",").filter(Boolean) : [];
    };
    const rev = split("rev").map(Number).filter((n) => n >= 1 && n <= 5);
    const next: GlobalFilters = {
      startDate: p.get("from") || DEFAULT_FILTERS.startDate,
      endDate: p.get("to") || DEFAULT_FILTERS.endDate,
      states: split("states"),
      cities: split("cities"),
      categories: split("cats"),
      sellers: split("sellers"),
      statuses: split("status"),
      paymentTypes: split("pay"),
      reviewScores: rev,
      searchQuery: p.get("q") || "",
    };
    set({ filters: next });
  },
}));
