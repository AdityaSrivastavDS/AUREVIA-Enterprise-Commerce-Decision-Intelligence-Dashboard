import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import fs from "node:fs";
import path from "node:path";
import {
  formatBRL,
  formatNumber,
  formatPct,
  formatSignedDelta,
  summarizeActiveFilters,
} from "../src/utils/formatters";
import { validateReadOnlySql } from "../src/services/duckdbService";
import { DEFAULT_FILTERS, useDashboardStore } from "../src/store/useDashboardStore";
import { KpiCard } from "../src/components/cards/KpiCard";

describe("Formatters & KPI Edge Cases", () => {
  it("formats BRL currency and handles null/NaN gracefully", () => {
    expect(formatBRL(13591643.7, true)).toBe("R$ 13.59M");
    expect(formatBRL(14250.5, true)).toBe("R$ 14.3K");
    expect(formatBRL(null)).toBe("N/A");
    expect(formatBRL(Number.NaN)).toBe("N/A");
  });

  it("formats numbers, percentages, and deltas cleanly", () => {
    expect(formatNumber(99441)).toBe("99,441");
    expect(formatPct(91.894, 2)).toBe("91.89%");
    expect(formatSignedDelta(null)).toBe("N/A");
    expect(formatSignedDelta(4.25)).toBe("+4.25%");
    expect(formatSignedDelta(-2.1, " pp")).toBe("-2.10 pp");
  });

  it("summarizes active global filters accurately", () => {
    expect(summarizeActiveFilters(DEFAULT_FILTERS)).toEqual([]);
    const badges = summarizeActiveFilters({
      ...DEFAULT_FILTERS,
      states: ["SP", "RJ"],
      reviewScores: [1, 2],
    });
    expect(badges).toContain("States: SP, RJ");
    expect(badges).toContain("Review: 1, 2★");
  });
});

describe("DuckDB-Wasm Read-Only SQL Security Guard", () => {
  it("allows valid read-only queries", () => {
    expect(validateReadOnlySql("SELECT COUNT(*) FROM fact_orders;").valid).toBe(true);
    expect(validateReadOnlySql("WITH t AS (SELECT * FROM dim_sellers) SELECT * FROM t").valid).toBe(true);
    expect(validateReadOnlySql("DESCRIBE fact_orders").valid).toBe(true);
  });

  it("blocks destructive, multi-statement, and external network queries", () => {
    expect(validateReadOnlySql("DROP TABLE fact_orders").valid).toBe(false);
    expect(validateReadOnlySql("DELETE FROM fact_orders").valid).toBe(false);
    expect(validateReadOnlySql("SELECT 1; DROP TABLE fact_orders").valid).toBe(false);
    expect(validateReadOnlySql("SELECT * FROM read_parquet('https://evil.com/a.parquet')").valid).toBe(false);
    expect(validateReadOnlySql("PRAGMA version").valid).toBe(false);
  });
});

describe("Dashboard Zustand Store", () => {
  it("switches themes and toggles/resets filters", () => {
    const st = useDashboardStore.getState();
    st.setTheme("pearl");
    expect(useDashboardStore.getState().theme).toBe("pearl");
    expect(document.documentElement.dataset.theme).toBe("pearl");
    st.setTheme("obsidian");
    expect(useDashboardStore.getState().theme).toBe("obsidian");

    st.toggleFilterValue("states", "SP");
    st.toggleReviewScore(5);
    expect(useDashboardStore.getState().filters.states).toEqual(["SP"]);
    expect(useDashboardStore.getState().filters.reviewScores).toEqual([5]);
    st.resetFilters();
    expect(useDashboardStore.getState().filters.states).toEqual([]);
    expect(useDashboardStore.getState().filters.reviewScores).toEqual([]);
  });
});

describe("Reconciled Bootstrap Dataset Contract", () => {
  it("matches exact source Olist reconciliation totals", () => {
    const bootPath = path.resolve(process.cwd(), "public/data/executive_bootstrap.json");
    const boot = JSON.parse(fs.readFileSync(bootPath, "utf-8"));
    expect(boot.baseline_kpis.total_orders).toBe(99441);
    expect(boot.baseline_kpis.total_items).toBe(112650);
    expect(boot.baseline_kpis.unique_customers).toBe(96096);
    expect(boot.baseline_kpis.repeat_customers).toBe(2997);
    expect(boot.baseline_kpis.active_sellers).toBe(3095);
    expect(boot.baseline_kpis.total_gmv).toBeCloseTo(13591643.7, 2);
    expect(boot.baseline_kpis.total_freight).toBeCloseTo(2251909.54, 2);
    expect(boot.baseline_kpis.total_payment).toBeCloseTo(16008872.12, 2);
    expect(boot.governance.health_score).toBeGreaterThan(95);
  });
});

describe("KpiCard Component", () => {
  it("renders formatted metric, N/A delta fallback, tooltip, and drilldown click", () => {
    const onDrill = vi.fn();
    render(
      React.createElement(KpiCard, {
        title: "Repeat Purchase Rate",
        rawValue: 3.12,
        formattedValue: "3.12%",
        delta: null,
        deltaLabel: "archive window",
        definition: "Percentage of unique customers placing >= 2 orders.",
        onDrilldown: onDrill,
      })
    );
    expect(screen.getByText("3.12%")).toBeInTheDocument();
    expect(screen.getByText(/N\/A archive window/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Repeat Purchase Rate: 3\.12%/i }));
    expect(onDrill).toHaveBeenCalledTimes(1);
  });

  it("verifies all domain precomputed data assets and self-hosted WASM exist", () => {
    const requiredAssets = [
      "public/data/executive_bootstrap.json",
      "public/data/dim_lookup.json",
      "public/data/orders_fact.bin",
      "public/data/items_fact.bin",
      "public/data/customers_rfm.json",
      "public/data/products_summary.json",
      "public/data/sellers_summary.json",
      "public/data/logistics_summary.json",
      "public/data/payments_summary.json",
      "public/data/geo_summary.json",
      "public/data/reviews_nlp.json",
      "public/data/ml_predictions.json",
      "public/geography/brazil_states.geojson",
      "public/wasm/duckdb-mvp.wasm",
      "public/wasm/duckdb-browser-mvp.worker.js",
    ];
    for (const rel of requiredAssets) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(true);
    }
  });
});
