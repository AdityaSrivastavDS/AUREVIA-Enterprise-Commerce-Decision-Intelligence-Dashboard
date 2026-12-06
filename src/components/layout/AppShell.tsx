import React, { useState } from "react";
import { X } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { FilterDrawer } from "@/components/filters/FilterDrawer";
import { DrilldownDrawer } from "@/components/layout/DrilldownDrawer";
import { BrandIntro } from "@/components/layout/BrandIntro";
import type { ExecutiveBootstrap } from "@/types/analytics";

export const AppShell: React.FC<{
  bootstrap: ExecutiveBootstrap | null;
  computing: boolean;
  children: React.ReactNode;
}> = ({ bootstrap, computing, children }) => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [datasetModalOpen, setDatasetModalOpen] = useState(false);

  return (
    <div className="aurevia-bg-canvas relative flex min-h-screen text-ink-primary">
      <BrandIntro />
      <div className="aurevia-grid-overlay pointer-events-none fixed inset-0 z-0 opacity-60" />

      <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <TopBar
          bootstrap={bootstrap}
          computing={computing}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onOpenFilterDrawer={() => setFilterDrawerOpen(true)}
          onOpenDatasetModal={() => setDatasetModalOpen(true)}
        />

        <main id="main-content" className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 lg:px-7">
          {children}
        </main>

        <footer className="no-print border-t border-[var(--border-subtle)] px-6 py-3 text-[11px] text-ink-muted">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
            <span>
              <strong>AUREVIA</strong> — Independent Enterprise Analytics Portfolio Case Study · Developer: Aditya Srivastav
            </span>
            <span>
              Source: Brazilian E-Commerce Public Dataset by Olist (Historical Archive Sep 2016 – Oct 2018)
            </span>
          </div>
        </footer>
      </div>

      <FilterDrawer open={filterDrawerOpen} onClose={() => setFilterDrawerOpen(false)} />
      <DrilldownDrawer />

      {datasetModalOpen && bootstrap && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Dataset Provenance & Coverage"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="aurevia-glass w-full max-w-2xl rounded-2xl p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-ink-primary">
                  Dataset Coverage & Attribution
                </h2>
                <p className="text-xs text-ink-muted">{bootstrap.meta.dataset_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setDatasetModalOpen(false)}
                aria-label="Close dataset info"
                className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-ink-secondary">
              <p>
                <strong>Coverage Window:</strong> {bootstrap.meta.coverage.purchase_min} to{" "}
                {bootstrap.meta.coverage.purchase_max} ({bootstrap.meta.coverage.active_commercial_window}).{" "}
                {bootstrap.meta.coverage.note}
              </p>
              <p>
                <strong>Scale:</strong> {bootstrap.baseline_kpis.total_orders.toLocaleString()} orders,{" "}
                {bootstrap.baseline_kpis.total_items.toLocaleString()} order items,{" "}
                {bootstrap.baseline_kpis.unique_customers.toLocaleString()} unique customers,{" "}
                {bootstrap.baseline_kpis.active_sellers.toLocaleString()} active sellers, and{" "}
                {bootstrap.governance.total_raw_records.toLocaleString()} total source records across 9 CSV files.
              </p>
              <p>
                <strong>Analytical Safeguards:</strong> Order, item, payment, and review granularities are isolated
                in a Star Schema to eliminate many-to-many join inflation. GMV represents gross item price excluding
                freight and is never treated as Olist recognized corporate revenue.
              </p>
              <p>
                <strong>Independent Portfolio Disclaimer:</strong> Developed by{" "}
                <strong>{bootstrap.meta.author}</strong>. AUREVIA is an independent analytical portfolio project and is
                not an official Olist product.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
