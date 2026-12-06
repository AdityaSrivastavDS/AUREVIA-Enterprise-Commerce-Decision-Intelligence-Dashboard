import React from "react";
import { Filter, X } from "lucide-react";
import { useDashboardStore } from "@/store/useDashboardStore";

export const DrilldownDrawer: React.FC = () => {
  const drilldown = useDashboardStore((s) => s.drilldown);
  const closeDrilldown = useDashboardStore((s) => s.closeDrilldown);

  if (!drilldown) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/55 backdrop-blur-sm" onClick={closeDrilldown} />
      <aside
        aria-label={drilldown.title}
        className="aurevia-glass relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border-subtle)] shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-gold)]">
              Analytical Drill-Down
            </span>
            <h2 className="font-display text-2xl font-semibold text-ink-primary">{drilldown.title}</h2>
            {drilldown.subtitle && <p className="mt-0.5 text-xs text-ink-muted">{drilldown.subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={closeDrilldown}
            aria-label="Close drilldown drawer"
            className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {drilldown.metricDefinition && (
            <div className="rounded-xl border border-[var(--accent-gold)]/25 bg-[var(--accent-gold)]/[0.06] p-3 text-xs leading-relaxed text-ink-secondary">
              <strong className="text-[var(--accent-gold)]">Definition: </strong>
              {drilldown.metricDefinition}
            </div>
          )}

          <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
            {drilldown.rows.map((r, i) => (
              <div key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                <div>
                  <div className="font-medium text-ink-secondary">{r.label}</div>
                  {r.note && <div className="text-[11px] text-ink-muted">{r.note}</div>}
                </div>
                <div className="tabular-nums font-semibold text-ink-primary">{r.value}</div>
              </div>
            ))}
          </div>
        </div>

        {drilldown.filterAction && (
          <div className="border-t border-[var(--border-subtle)] p-5">
            <button
              type="button"
              onClick={() => {
                drilldown.filterAction?.apply();
                closeDrilldown();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-rose)]/45 bg-[var(--accent-rose)]/20 py-2.5 text-xs font-semibold text-ink-primary hover:bg-[var(--accent-rose)]/30"
            >
              <Filter className="h-3.5 w-3.5" />
              {drilldown.filterAction.label}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
