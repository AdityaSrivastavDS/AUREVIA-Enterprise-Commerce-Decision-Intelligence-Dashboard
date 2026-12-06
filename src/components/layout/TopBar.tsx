import React, { useState } from "react";
import {
  CalendarClock,
  Check,
  Database,
  Download,
  FileText,
  Menu,
  Moon,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { DEFAULT_FILTERS, useDashboardStore } from "@/store/useDashboardStore";
import { downloadCSV, summarizeActiveFilters } from "@/utils/formatters";
import type { ExecutiveBootstrap } from "@/types/analytics";

export interface TopBarProps {
  bootstrap: ExecutiveBootstrap | null;
  computing: boolean;
  onOpenMobileNav: () => void;
  onOpenFilterDrawer: () => void;
  onOpenDatasetModal: () => void;
}

const DATE_PRESETS = [
  { label: "Full Archive", from: "2016-09-04", to: "2018-10-17" },
  { label: "Active (17–18)", from: "2017-01-01", to: "2018-08-31" },
  { label: "Q4 2017 Peak", from: "2017-10-01", to: "2017-12-31" },
  { label: "2018 YTD", from: "2018-01-01", to: "2018-08-31" },
];

export const TopBar: React.FC<TopBarProps> = ({
  bootstrap,
  computing,
  onOpenMobileNav,
  onOpenFilterDrawer,
  onOpenDatasetModal,
}) => {
  const theme = useDashboardStore((s) => s.theme);
  const toggleTheme = useDashboardStore((s) => s.toggleTheme);
  const filters = useDashboardStore((s) => s.filters);
  const setFilters = useDashboardStore((s) => s.setFilters);
  const resetFilters = useDashboardStore((s) => s.resetFilters);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const activeBadges = summarizeActiveFilters(filters);

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard blocked in headless mode
    }
  };

  const handleExportSummary = () => {
    if (!bootstrap) return;
    const k = bootstrap.baseline_kpis;
    downloadCSV(
      "aurevia-executive-summary.csv",
      ["Metric", "Value", "Unit_or_Context"],
      [
        ["Total Merchandise Value (GMV)", k.total_gmv, "BRL (Item price sum)"],
        ["Total Freight Charges", k.total_freight, "BRL"],
        ["Total Authorized Payments", k.total_payment, "BRL"],
        ["Total Orders", k.total_orders, "orders"],
        ["Unique Customers", k.unique_customers, "customer_unique_id"],
        ["Repeat Purchase Rate", k.repeat_purchase_rate, "%"],
        ["Active Sellers", k.active_sellers, "sellers"],
        ["Average Order Value (GMV)", k.aov_gmv, "BRL"],
        ["Average Review Score", k.avg_review_score, "1-5 stars"],
        ["On-Time Delivery Rate", k.on_time_delivery_rate, "% of eligible delivered orders"],
        ["Order Cancellation Rate", k.cancellation_rate, "%"],
      ],
      {
        title: "AUREVIA Executive Summary",
        filters,
        notes: "GMV excludes freight and does not represent Olist recognized corporate revenue.",
      }
    );
  };

  return (
    <header className="no-print sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 lg:px-6">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            className="rounded-lg border border-[var(--border-subtle)] p-2 text-ink-muted hover:text-ink-primary lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="hidden items-center gap-2 rounded-full border border-[var(--accent-gold)]/25 bg-[var(--accent-gold)]/[0.07] px-3 py-1 text-[11px] text-ink-secondary sm:inline-flex">
            <CalendarClock className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            <span>Historical Archive: Sep 2016 – Oct 2018</span>
          </div>

          <div className="relative w-44 sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" />
            <input
              type="search"
              aria-label="Global search across states, categories, cities, sellers"
              placeholder="Search state, category, city..."
              value={filters.searchQuery}
              onChange={(e) => setFilters({ searchQuery: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-3 text-xs text-ink-primary placeholder:text-ink-muted focus:border-[var(--accent-rose)] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Date presets */}
          <div className="hidden items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 xl:flex">
            {DATE_PRESETS.map((p) => {
              const active = filters.startDate === p.from && filters.endDate === p.to;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setFilters({ startDate: p.from, endDate: p.to })}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--accent-rose)]/20 text-ink-primary"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenFilterDrawer}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-[var(--accent-rose)]/45"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-rose)]" />
            <span>Filters</span>
            {activeBadges.length > 0 && (
              <span className="rounded-full bg-[var(--accent-rose)] px-1.5 py-0.2 text-[10px] font-bold text-[#100D12]">
                {activeBadges.length}
              </span>
            )}
          </button>

          {activeBadges.length > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              title="Reset all filters"
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-ink-muted hover:text-ink-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyShareUrl}
            title="Copy shareable filtered view link"
            aria-label="Copy shareable filter URL"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-ink-muted hover:text-[var(--accent-gold)]"
          >
            {copiedUrl ? <Check className="h-3.5 w-3.5 text-[var(--status-positive)]" /> : <Share2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleExportSummary}
            title="Export Executive CSV Report"
            aria-label="Export Executive CSV Report"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-ink-secondary hover:border-[var(--accent-gold)]/45 hover:text-ink-primary"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            <span className="hidden md:inline">CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            title="Print / Save PDF Executive Report"
            aria-label="Print or save PDF Executive Report"
            className="hidden items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-ink-secondary hover:border-[var(--accent-gold)]/45 hover:text-ink-primary sm:inline-flex"
          >
            <FileText className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            <span className="hidden md:inline">PDF</span>
          </button>

          <button
            type="button"
            onClick={onOpenDatasetModal}
            title="Dataset coverage & attribution"
            aria-label="Dataset coverage and attribution"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-ink-muted hover:text-[var(--accent-gold)]"
          >
            <Database className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={`Switch to ${theme === "obsidian" ? "Pearl Executive (Light)" : "Obsidian Luxury (Dark)"}`}
            aria-label="Toggle color theme"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-ink-primary hover:border-[var(--accent-rose)]/45"
          >
            {theme === "obsidian" ? (
              <>
                <Sun className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                <span className="hidden md:inline">Pearl</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-[var(--accent-rose)]" />
                <span className="hidden md:inline">Obsidian</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active Filter Bar */}
      {(activeBadges.length > 0 || computing) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] px-4 py-1.5 text-[11px] lg:px-6">
          <span className="font-semibold text-[var(--accent-gold)]">
            {computing ? "Recomputing across 99,441 orders..." : "Active Scope:"}
          </span>
          {filters.startDate !== DEFAULT_FILTERS.startDate || filters.endDate !== DEFAULT_FILTERS.endDate ? (
            <button
              type="button"
              onClick={() => setFilters({ startDate: DEFAULT_FILTERS.startDate, endDate: DEFAULT_FILTERS.endDate })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-rose)]/35 bg-[var(--accent-rose)]/12 px-2 py-0.5 text-ink-primary"
            >
              {filters.startDate} → {filters.endDate} <X className="h-3 w-3" />
            </button>
          ) : null}
          {filters.states.map((s) => (
            <button
              key={`st-${s}`}
              type="button"
              onClick={() => setFilters({ states: filters.states.filter((x) => x !== s) })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-rose)]/35 bg-[var(--accent-rose)]/12 px-2 py-0.5 text-ink-primary"
            >
              State: {s} <X className="h-3 w-3" />
            </button>
          ))}
          {filters.categories.map((c) => (
            <button
              key={`cat-${c}`}
              type="button"
              onClick={() => setFilters({ categories: filters.categories.filter((x) => x !== c) })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-gold)]/35 bg-[var(--accent-gold)]/12 px-2 py-0.5 text-ink-primary"
            >
              Cat: {c.replace(/_/g, " ")} <X className="h-3 w-3" />
            </button>
          ))}
          {filters.statuses.map((st) => (
            <button
              key={`stat-${st}`}
              type="button"
              onClick={() => setFilters({ statuses: filters.statuses.filter((x) => x !== st) })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-rose)]/35 bg-[var(--accent-rose)]/12 px-2 py-0.5 text-ink-primary"
            >
              Status: {st} <X className="h-3 w-3" />
            </button>
          ))}
          {filters.paymentTypes.map((pt) => (
            <button
              key={`pt-${pt}`}
              type="button"
              onClick={() => setFilters({ paymentTypes: filters.paymentTypes.filter((x) => x !== pt) })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-gold)]/35 bg-[var(--accent-gold)]/12 px-2 py-0.5 text-ink-primary"
            >
              Pay: {pt} <X className="h-3 w-3" />
            </button>
          ))}
          {filters.reviewScores.map((rv) => (
            <button
              key={`rv-${rv}`}
              type="button"
              onClick={() => setFilters({ reviewScores: filters.reviewScores.filter((x) => x !== rv) })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-rose)]/35 bg-[var(--accent-rose)]/12 px-2 py-0.5 text-ink-primary"
            >
              {rv}★ <X className="h-3 w-3" />
            </button>
          ))}
          {filters.sellers.length > 0 && (
            <button
              type="button"
              onClick={() => setFilters({ sellers: [] })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-rose)]/35 bg-[var(--accent-rose)]/12 px-2 py-0.5 text-ink-primary"
            >
              Sellers ({filters.sellers.length}) <X className="h-3 w-3" />
            </button>
          )}
          {filters.cities.length > 0 && (
            <button
              type="button"
              onClick={() => setFilters({ cities: [] })}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-rose)]/35 bg-[var(--accent-rose)]/12 px-2 py-0.5 text-ink-primary"
            >
              Cities ({filters.cities.length}) <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </header>
  );
};
