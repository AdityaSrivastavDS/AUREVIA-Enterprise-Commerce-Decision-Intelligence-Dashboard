import React, { useEffect, useState } from "react";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { loadDimLookup } from "@/services/dataService";
import { DEFAULT_FILTERS, useDashboardStore } from "@/store/useDashboardStore";
import type { DimLookup } from "@/types/analytics";
import { cn } from "@/components/ui/Primitives";

export const FilterDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const filters = useDashboardStore((s) => s.filters);
  const setFilters = useDashboardStore((s) => s.setFilters);
  const toggleFilterValue = useDashboardStore((s) => s.toggleFilterValue);
  const toggleReviewScore = useDashboardStore((s) => s.toggleReviewScore);
  const resetFilters = useDashboardStore((s) => s.resetFilters);

  const [lookup, setLookup] = useState<DimLookup | null>(null);
  const [catQuery, setCatQuery] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [sellerQuery, setSellerQuery] = useState("");

  useEffect(() => {
    if (!open || lookup) return;
    loadDimLookup().then(setLookup).catch(() => {});
  }, [open, lookup]);

  if (!open) return null;

  const filteredCats = (lookup?.categories || [])
    .filter((c) => c.label.toLowerCase().includes(catQuery.toLowerCase()))
    .slice(0, 36);

  const filteredCities = (lookup?.cities || [])
    .filter((c) => c.includes(cityQuery.toLowerCase()))
    .slice(0, 24);

  const filteredSellers = (lookup?.sellers || [])
    .filter(
      (s) =>
        s.short.toLowerCase().includes(sellerQuery.toLowerCase()) ||
        s.id.toLowerCase().includes(sellerQuery.toLowerCase()) ||
        s.city.toLowerCase().includes(sellerQuery.toLowerCase()) ||
        s.state.toLowerCase().includes(sellerQuery.toLowerCase())
    )
    .slice(0, 24);

  const paymentOptions = ["credit_card", "boleto", "voucher", "debit_card", "not_defined"];
  const statusOptions = lookup?.statuses || [
    "delivered",
    "shipped",
    "canceled",
    "unavailable",
    "invoiced",
    "processing",
    "created",
    "approved",
  ];
  const stateOptions = lookup?.states || [
    "SP", "RJ", "MG", "RS", "PR", "SC", "BA", "DF", "ES", "GO", "PE", "CE", "PA", "MT",
    "MA", "MS", "PB", "PI", "RN", "AL", "SE", "TO", "RO", "AM", "AC", "AP", "RR",
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <aside
        aria-label="Global Business Filters"
        className="aurevia-glass relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border-subtle)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[var(--accent-rose)]" />
            <h2 className="font-display text-xl font-semibold text-ink-primary">Global Business Filters</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-ink-muted hover:text-ink-primary"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close filter drawer"
              className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5 text-xs">
          {/* Date range */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
                Historical Date Range
              </span>
              <span className="text-[11px] text-ink-muted">Sep 2016 – Oct 2018</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-ink-muted">From</span>
                <input
                  type="date"
                  min={DEFAULT_FILTERS.startDate}
                  max={filters.endDate}
                  value={filters.startDate}
                  onChange={(e) => setFilters({ startDate: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-ink-primary"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-ink-muted">To</span>
                <input
                  type="date"
                  min={filters.startDate}
                  max={DEFAULT_FILTERS.endDate}
                  value={filters.endDate}
                  onChange={(e) => setFilters({ endDate: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-ink-primary"
                />
              </label>
            </div>
          </div>

          {/* States */}
          <div>
            <div className="mb-2 font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
              Customer State (UF)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {stateOptions.map((st) => {
                const active = filters.states.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => toggleFilterValue("states", st)}
                    className={cn(
                      "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                      active
                        ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/20 text-ink-primary"
                        : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
                    )}
                  >
                    {st}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cities */}
          <div>
            <div className="mb-2 font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
              Customer City ({filters.cities.length} selected)
            </div>
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="text"
                placeholder="Search Brazilian cities (e.g. sao paulo, curitiba)..."
                value={cityQuery}
                onChange={(e) => setCityQuery(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-3 text-ink-primary placeholder:text-ink-muted"
              />
            </div>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {filteredCities.map((ct) => {
                const active = filters.cities.includes(ct);
                return (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => toggleFilterValue("cities", ct)}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11px] capitalize",
                      active
                        ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/20 text-ink-primary"
                        : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
                    )}
                  >
                    {ct}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Product Categories */}
          <div>
            <div className="mb-2 font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
              Product Category ({filters.categories.length} selected)
            </div>
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="text"
                placeholder="Search product categories..."
                value={catQuery}
                onChange={(e) => setCatQuery(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-3 text-ink-primary placeholder:text-ink-muted"
              />
            </div>
            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
              {filteredCats.map((cat) => {
                const active = filters.categories.includes(cat.slug);
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => toggleFilterValue("categories", cat.slug)}
                    className={cn(
                      "rounded-md border px-2 py-1 text-[11px]",
                      active
                        ? "border-[var(--accent-gold)] bg-[var(--accent-gold)]/20 text-ink-primary"
                        : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
                    )}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sellers */}
          <div>
            <div className="mb-2 font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
              Seller ID / Hub ({filters.sellers.length} selected)
            </div>
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="text"
                placeholder="Search seller code, city, or UF..."
                value={sellerQuery}
                onChange={(e) => setSellerQuery(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-3 text-ink-primary placeholder:text-ink-muted"
              />
            </div>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {filteredSellers.map((sl) => {
                const active = filters.sellers.includes(sl.id);
                return (
                  <button
                    key={sl.id}
                    type="button"
                    onClick={() => toggleFilterValue("sellers", sl.id)}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11px]",
                      active
                        ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/20 text-ink-primary"
                        : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
                    )}
                  >
                    {sl.short} ({sl.state})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Order Status */}
          <div>
            <div className="mb-2 font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
              Order Status
            </div>
            <div className="flex flex-wrap gap-1.5">
              {statusOptions.map((st) => {
                const active = filters.statuses.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => toggleFilterValue("statuses", st)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[11px] capitalize",
                      active
                        ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/20 text-ink-primary"
                        : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
                    )}
                  >
                    {st}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payment Method */}
          <div>
            <div className="mb-2 font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
              Payment Method
            </div>
            <div className="flex flex-wrap gap-1.5">
              {paymentOptions.map((pt) => {
                const active = filters.paymentTypes.includes(pt);
                return (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => toggleFilterValue("paymentTypes", pt)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[11px] capitalize",
                      active
                        ? "border-[var(--accent-gold)] bg-[var(--accent-gold)]/20 text-ink-primary"
                        : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
                    )}
                  >
                    {pt.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Review Score */}
          <div>
            <div className="mb-2 font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
              Customer Review Score
            </div>
            <div className="flex gap-2">
              {[5, 4, 3, 2, 1].map((sc) => {
                const active = filters.reviewScores.includes(sc);
                return (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => toggleReviewScore(sc)}
                    className={cn(
                      "flex-1 rounded-lg border py-1.5 text-center font-semibold",
                      active
                        ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/20 text-ink-primary"
                        : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
                    )}
                  >
                    {sc}★
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--border-subtle)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-gradient-to-r from-[#C9A45C] to-[#D88FA6] py-2 text-xs font-semibold text-[#100D12] hover:opacity-95"
          >
            Apply & Return to Dashboard
          </button>
        </div>
      </aside>
    </div>
  );
};
