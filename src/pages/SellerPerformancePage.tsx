import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Award, Download, Scale } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard, StatusBadge } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadSellersSummary } from "@/services/dataService";
import { useDashboardStore } from "@/store/useDashboardStore";
import type { SellerRecord } from "@/types/analytics";
import { downloadCSV, formatBRL, formatNumber, formatPct, formatRating } from "@/utils/formatters";

interface ScoredSeller extends SellerRecord {
  score: number;
  cancelRate: number;
}

export const SellerPerformancePage: React.FC = () => {
  const { data, loading, error } = useLazyAsset(loadSellersSummary);
  const filters = useDashboardStore((s) => s.filters);
  const toggleFilterValue = useDashboardStore((s) => s.toggleFilterValue);

  const [minOrders, setMinOrders] = useState(10);
  const [search, setSearch] = useState("");
  const [weights, setWeights] = useState({ onTime: 35, review: 30, volume: 20, reliability: 15 });
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const scoredSellers = useMemo<ScoredSeller[]>(() => {
    if (!data) return [];
    const totalW = weights.onTime + weights.review + weights.volume + weights.reliability || 1;
    const maxLogGmv = Math.log1p(Math.max(...data.sellers.map((s) => s.gmv), 1));

    return data.sellers
      .filter((s) => {
        if (s.orders < minOrders) return false;
        if (filters.states.length > 0 && !filters.states.includes(s.state)) return false;
        if (
          search.trim() &&
          !s.short_id.toLowerCase().includes(search.toLowerCase()) &&
          !s.city.toLowerCase().includes(search.toLowerCase()) &&
          !s.primary_category.toLowerCase().includes(search.toLowerCase()) &&
          !s.state.toLowerCase().includes(search.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .map((s) => {
        const cancelRate = s.orders > 0 ? (s.canceled_orders * 100) / s.orders : 0;
        const onTimeNorm = s.on_time_rate ?? 85;
        const revNorm = s.avg_review ? ((s.avg_review - 1) / 4) * 100 : 75;
        const volNorm = (Math.log1p(s.gmv) / maxLogGmv) * 100;
        const relNorm = Math.max(0, 100 - cancelRate * 5);
        const composite =
          (onTimeNorm * weights.onTime + revNorm * weights.review + volNorm * weights.volume + relNorm * weights.reliability) /
          totalW;
        return { ...s, score: Math.round(composite * 10) / 10, cancelRate: Math.round(cancelRate * 100) / 100 };
      })
      .sort((a, b) => b.score - a.score);
  }, [data, minOrders, filters.states, search, weights]);

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <SkeletonCard height="h-96" />
      </div>
    );
  }
  if (error || !data) return <DataErrorPanel message={error || "Missing seller scorecard dataset"} />;

  const quadrantOption: EChartsOption = {
    tooltip: {
      trigger: "item",
      formatter: (p: unknown) => {
        const d = (p as { data: { seller: ScoredSeller } }).data.seller;
        return `<strong>${d.short_id} (${d.state})</strong><br/>Category: ${d.primary_category}<br/>GMV: ${formatBRL(d.gmv)}<br/>On-Time: ${formatPct(d.on_time_rate)}<br/>Avg Review: ${formatRating(d.avg_review)}<br/>Score: ${d.score}`;
      },
    },
    grid: { left: 56, right: 24, top: 24, bottom: 44 },
    xAxis: { type: "log", name: "Seller GMV (R$)", nameLocation: "middle", nameGap: 26 },
    yAxis: { type: "value", name: "On-Time Delivery %", min: 50, max: 100 },
    series: [
      {
        type: "scatter",
        symbolSize: (val: number[]) => Math.max(7, Math.min(28, Math.sqrt(val[2] / 2))),
        data: scoredSellers.slice(0, 300).map((s) => ({
          seller: s,
          value: [Math.max(50, s.gmv), s.on_time_rate ?? 90, s.orders],
          itemStyle: {
            color: (s.on_time_rate ?? 90) < 85 ? "#FB7185" : (s.avg_review ?? 4) >= 4.2 ? "#C9A45C" : "#60A5FA",
            opacity: 0.78,
          },
        })),
      },
    ],
  };

  const compared = scoredSellers.filter((s) => compareIds.includes(s.seller_id));

  const toggleCompare = (id: string) => {
    setCompareIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < 4 ? [...cur, id] : cur));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Merchant Scorecard"
        title="Seller Performance Intelligence"
        description="Configurable weighted scorecard evaluating 3,095 marketplace sellers while distinguishing direct item-level GMV from shared multi-seller order outcomes."
        actions={
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                "aurevia-seller-scorecard.csv",
                ["Seller_Code", "State", "City", "Primary_Category", "Composite_Score", "Orders", "Items", "GMV_BRL", "On_Time_Pct", "Avg_Review", "Solo_Avg_Review", "Multi_Seller_Orders"],
                scoredSellers.map((s) => [
                  s.short_id,
                  s.state,
                  s.city,
                  s.primary_category,
                  s.score,
                  s.orders,
                  s.items,
                  s.gmv,
                  s.on_time_rate,
                  s.avg_review,
                  s.solo_avg_review,
                  s.multi_seller_orders,
                ]),
                { title: "Seller Performance Scorecard", filters }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            Export Scorecard CSV
          </button>
        }
      />

      {/* Configurable Weights + Quadrant */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard
          className="xl:col-span-4"
          title="Configurable Scoring Weights"
          subtitle="Adjust executive priorities to recalculate rankings live"
          badge={<StatusBadge variant="rose">Interactive Model</StatusBadge>}
        >
          <div className="space-y-4 text-xs">
            {(
              [
                ["onTime", "On-Time Delivery SLA"],
                ["review", "Customer Review Rating"],
                ["volume", "Log Commercial GMV Scale"],
                ["reliability", "Low Cancellation Reliability"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-ink-secondary">{label}</span>
                  <span className="font-mono font-semibold text-[var(--accent-gold)]">{weights[key]}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={70}
                  value={weights[key]}
                  onChange={(e) => setWeights((w) => ({ ...w, [key]: Number(e.target.value) }))}
                  className="w-full accent-[#D88FA6]"
                />
              </label>
            ))}

            <label className="block space-y-1 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Minimum Order Threshold</span>
                <span className="font-mono font-semibold text-ink-primary">{minOrders} orders</span>
              </div>
              <input
                type="range"
                min={1}
                max={100}
                value={minOrders}
                onChange={(e) => setMinOrders(Number(e.target.value))}
                className="w-full accent-[#C9A45C]"
              />
            </label>
          </div>
        </GlassCard>

        <GlassCard
          className="xl:col-span-8"
          title="Seller Performance Quadrant (GMV vs On-Time SLA)"
          subtitle="Top 300 eligible sellers · Gold = >=4.2★ & >=85% On-Time · Rose = <85% On-Time Risk"
        >
          <EChartBox
            option={quadrantOption}
            height={330}
            title="Seller Performance Quadrant"
            ariaLabel="Scatter plot of seller merchandise value against on-time delivery rate"
          />
        </GlassCard>
      </div>

      {/* Side-by-side comparison mode */}
      {compared.length > 0 && (
        <GlassCard
          title="Seller Comparison Matrix"
          subtitle="Side-by-side metrics for selected merchants (up to 4)"
          actions={
            <button type="button" onClick={() => setCompareIds([])} className="text-xs text-[var(--accent-rose)] underline">
              Clear Comparison
            </button>
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {compared.map((s) => (
              <div key={s.seller_id} className="rounded-xl border border-[var(--accent-gold)]/35 bg-[var(--bg-elevated)] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-[var(--accent-gold)]">{s.short_id}</span>
                  <StatusBadge variant="rose" withIcon={false}>Score {s.score}</StatusBadge>
                </div>
                <div className="mt-1 text-[11px] text-ink-muted">{s.city}, {s.state} · {s.primary_category}</div>
                <dl className="mt-3 space-y-1">
                  <div className="flex justify-between"><dt className="text-ink-muted">GMV:</dt><dd className="tabular-nums font-semibold">{formatBRL(s.gmv)}</dd></div>
                  <div className="flex justify-between"><dt className="text-ink-muted">Orders:</dt><dd className="tabular-nums">{formatNumber(s.orders)}</dd></div>
                  <div className="flex justify-between"><dt className="text-ink-muted">On-Time:</dt><dd className="tabular-nums">{formatPct(s.on_time_rate)}</dd></div>
                  <div className="flex justify-between"><dt className="text-ink-muted">All / Solo Review:</dt><dd className="tabular-nums">{s.avg_review?.toFixed(2) ?? "N/A"} / {s.solo_avg_review?.toFixed(2) ?? "N/A"}</dd></div>
                  <div className="flex justify-between"><dt className="text-ink-muted">Handover Hrs:</dt><dd className="tabular-nums">{s.avg_handover_hrs ?? "N/A"}h</dd></div>
                </dl>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Ranked Seller Table */}
      <GlassCard
        title={`Seller Rankings (${formatNumber(scoredSellers.length)} qualifying sellers)`}
        subtitle="Check boxes to compare up to 4 sellers side-by-side, or click a seller code to cross-filter the dashboard"
        actions={
          <div className="flex items-center gap-2">
            <Scale className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            <input
              type="search"
              placeholder="Search seller, city, category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-ink-primary"
            />
          </div>
        }
      >
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--bg-elevated)]">
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-ink-muted">
                <th className="py-2 pr-2">Cmp</th>
                <th className="py-2 pr-3">Seller</th>
                <th className="py-2 pr-3">Hub</th>
                <th className="py-2 pr-3">Primary Category</th>
                <th className="py-2 pr-3 text-right">Score</th>
                <th className="py-2 pr-3 text-right">GMV (Direct)</th>
                <th className="py-2 pr-3 text-right">Orders</th>
                <th className="py-2 pr-3 text-right">On-Time</th>
                <th className="py-2 pr-3 text-right">Review (Solo)</th>
                <th className="py-2 text-right">Multi-Seller</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {scoredSellers.slice(0, 80).map((s) => (
                <tr key={s.seller_id} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-2">
                    <input
                      type="checkbox"
                      aria-label={`Compare ${s.short_id}`}
                      checked={compareIds.includes(s.seller_id)}
                      onChange={() => toggleCompare(s.seller_id)}
                      className="accent-[#D88FA6]"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleFilterValue("sellers", s.seller_id)}
                      className="font-mono font-semibold text-[var(--accent-gold)] hover:underline"
                    >
                      {s.short_id}
                    </button>
                  </td>
                  <td className="py-2 pr-3 text-ink-secondary">{s.city}, {s.state}</td>
                  <td className="py-2 pr-3 text-ink-muted">{s.primary_category}</td>
                  <td className="py-2 pr-3 text-right">
                    <span className="inline-flex items-center gap-1 font-bold text-ink-primary">
                      <Award className="h-3 w-3 text-[var(--accent-gold)]" />
                      {s.score.toFixed(1)}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatBRL(s.gmv)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(s.orders)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatPct(s.on_time_rate)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {s.avg_review?.toFixed(2) ?? "N/A"}{" "}
                    <span className="text-[10px] text-ink-muted">({s.solo_avg_review?.toFixed(2) ?? "N/A"})</span>
                  </td>
                  <td className="py-2 text-right tabular-nums text-ink-muted">{s.multi_seller_orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <MethodNote title="Seller Outcome Attribution">
        {data.methodology.gmv_and_freight} {data.methodology.order_outcomes}
      </MethodNote>
    </div>
  );
};
