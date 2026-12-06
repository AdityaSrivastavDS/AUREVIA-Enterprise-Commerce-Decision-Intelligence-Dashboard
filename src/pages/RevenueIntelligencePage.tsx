import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Download } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { GlassCard, MethodNote, PageHeader, StatusBadge } from "@/components/ui/Primitives";
import { useDashboardStore } from "@/store/useDashboardStore";
import type { ExecutiveBootstrap, FilteredAnalyticsResult } from "@/types/analytics";
import { downloadCSV, formatBRL, formatNumber, formatPct } from "@/utils/formatters";

type Grain = "year" | "quarter" | "month" | "day";

export const RevenueIntelligencePage: React.FC<{
  bootstrap: ExecutiveBootstrap;
  filtered: FilteredAnalyticsResult | null;
}> = ({ bootstrap, filtered }) => {
  const [grain, setGrain] = useState<Grain>("month");
  const [selectedYear, setSelectedYear] = useState<string | null>(null);
  const [selectedQuarter, setSelectedQuarter] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const filters = useDashboardStore((s) => s.filters);
  const toggleFilterValue = useDashboardStore((s) => s.toggleFilterValue);

  const gmv = filtered?.isFiltered ? filtered.kpis.total_gmv : bootstrap.baseline_kpis.total_gmv;
  const freight = filtered?.isFiltered ? filtered.kpis.total_freight : bootstrap.baseline_kpis.total_freight;
  const payment = filtered?.isFiltered ? filtered.kpis.total_payment : bootstrap.baseline_kpis.total_payment;
  const gap = Math.round((payment - (gmv + freight)) * 100) / 100;

  const categories = filtered?.isFiltered ? filtered.categories : bootstrap.top_categories;
  const states = filtered?.isFiltered ? filtered.states : bootstrap.states;
  const monthly = filtered?.isFiltered ? filtered.monthly : bootstrap.monthly;

  // Compute time series at selected granularity (Year -> Quarter -> Month -> Day)
  const timeSeries = useMemo(() => {
    if (grain === "year") {
      const map = new Map<string, { label: string; gmv: number; freight: number; payment: number; orders: number }>();
      for (const m of monthly) {
        const y = m.month.slice(0, 4);
        const cur = map.get(y) || { label: y, gmv: 0, freight: 0, payment: 0, orders: 0 };
        cur.gmv += m.gmv;
        cur.freight += m.freight;
        cur.payment += m.payment;
        cur.orders += m.orders;
        map.set(y, cur);
      }
      return Array.from(map.values());
    }
    if (grain === "quarter") {
      const map = new Map<string, { label: string; gmv: number; freight: number; payment: number; orders: number }>();
      for (const m of monthly) {
        if (selectedYear && !m.month.startsWith(selectedYear)) continue;
        const [yr, mo] = m.month.split("-").map(Number);
        const q = `${yr}-Q${Math.ceil(mo / 3)}`;
        const cur = map.get(q) || { label: q, gmv: 0, freight: 0, payment: 0, orders: 0 };
        cur.gmv += m.gmv;
        cur.freight += m.freight;
        cur.payment += m.payment;
        cur.orders += m.orders;
        map.set(q, cur);
      }
      return Array.from(map.values());
    }
    if (grain === "month") {
      return monthly
        .filter((m) => {
          if (selectedYear && !m.month.startsWith(selectedYear)) return false;
          if (selectedQuarter) {
            const [y, qn] = selectedQuarter.split("-Q");
            const mo = Number(m.month.slice(5, 7));
            if (!m.month.startsWith(y) || Math.ceil(mo / 3) !== Number(qn)) return false;
          }
          return true;
        })
        .map((m) => ({
          label: m.month,
          gmv: m.gmv,
          freight: m.freight,
          payment: m.payment,
          orders: m.orders,
        }));
    }
    // Daily drilldown from baseline daily array respecting global date filters
    return bootstrap.daily
      .filter((d) => {
        if (d.day < filters.startDate || d.day > filters.endDate) return false;
        if (selectedMonth && !d.day.startsWith(selectedMonth)) return false;
        if (selectedYear && !d.day.startsWith(selectedYear)) return false;
        return true;
      })
      .map((d) => ({
        label: d.day,
        gmv: d.gmv,
        freight: d.freight,
        payment: d.payment,
        orders: d.orders,
      }));
  }, [grain, monthly, bootstrap.daily, selectedYear, selectedQuarter, selectedMonth, filters.startDate, filters.endDate]);

  const waterfallOption: EChartsOption = {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params: unknown) => {
        const arr = Array.isArray(params) ? params : [params];
        const p = arr[1] as { name: string; value: number };
        if (!p) return "";
        return `<strong>${p.name}</strong><br/>Amount: ${formatBRL(p.value)}`;
      },
    },
    grid: { left: 60, right: 20, top: 24, bottom: 32 },
    xAxis: {
      type: "category",
      data: ["Merchandise GMV", "+ Freight Charges", "+ Auth/Cancel Delta", "= Total Payments"],
    },
    yAxis: {
      type: "value",
      axisLabel: { formatter: (v: number) => `R$${(v / 1_000_000).toFixed(1)}M` },
    },
    series: [
      {
        name: "Base",
        type: "bar",
        stack: "wf",
        silent: true,
        itemStyle: { borderColor: "transparent", color: "transparent" },
        data: [0, gmv, Math.min(gmv + freight, gmv + freight + gap), 0],
      },
      {
        name: "Component",
        type: "bar",
        stack: "wf",
        label: { show: true, position: "top", formatter: (p: { value: unknown }) => formatBRL(Number(p.value), true), fontSize: 11 },
        data: [
          { value: gmv, itemStyle: { color: "#C9A45C" } },
          { value: freight, itemStyle: { color: "#D88FA6" } },
          { value: Math.abs(gap), itemStyle: { color: gap >= 0 ? "#60A5FA" : "#FB7185" } },
          { value: payment, itemStyle: { color: "#4ADE80" } },
        ],
      },
    ],
  };

  const trendOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
    legend: { top: 2, left: "center", textStyle: { fontSize: 11 } },
    grid: { left: 68, right: 64, top: 52, bottom: 48 },
    dataZoom: [{ type: "inside" }, { type: "slider", height: 16, bottom: 6 }],
    xAxis: { type: "category", data: timeSeries.map((t) => t.label) },
    yAxis: [
      { type: "value", name: "BRL", nameGap: 14, axisLabel: { formatter: (v: number) => formatBRL(v, true) } },
      { type: "value", name: "AOV (R$)", nameGap: 14, splitLine: { show: false } },
    ],
    series: [
      {
        name: "Merchandise GMV",
        type: "bar",
        data: timeSeries.map((t) => Math.round(t.gmv)),
        itemStyle: { color: "#C9A45C", borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "Freight",
        type: "bar",
        data: timeSeries.map((t) => Math.round(t.freight)),
        itemStyle: { color: "#D88FA6", borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "AOV (GMV/Order)",
        type: "line",
        yAxisIndex: 1,
        smooth: true,
        data: timeSeries.map((t) => (t.orders > 0 ? Math.round((t.gmv / t.orders) * 100) / 100 : 0)),
        lineStyle: { color: "#E8D2A0", width: 2 },
        itemStyle: { color: "#E8D2A0" },
      },
    ],
  };

  const treemapOption: EChartsOption = {
    tooltip: {
      formatter: (info: unknown) => {
        const d = info as { name: string; value: number; data?: { orders?: number; freight?: number } };
        return `<strong>${d.name}</strong><br/>GMV: ${formatBRL(d.value)}<br/>Orders: ${formatNumber(d.data?.orders || 0)}<br/>Freight: ${formatBRL(d.data?.freight || 0)}`;
      },
    },
    series: [
      {
        type: "treemap",
        roam: false,
        breadcrumb: { show: false },
        label: { show: true, formatter: "{b}", fontSize: 11 },
        upperLabel: { show: false },
        itemStyle: { borderColor: "#100D12", borderWidth: 1.5, gapWidth: 1.5 },
        levels: [{ colorSaturation: [0.35, 0.75], itemStyle: { borderWidth: 1 } }],
        data: categories.slice(0, 28).map((c, idx) => ({
          name: c.name,
          value: c.gmv,
          slug: c.slug,
          orders: c.orders,
          freight: c.freight,
          itemStyle: {
            color: idx < 5 ? "#C9A45C" : idx < 14 ? "#D88FA6" : "#64748B",
          },
        })),
      },
    ],
  };

  // Pareto concentration curve across top 30 categories
  const totalCatGmv = categories.reduce((acc, c) => acc + c.gmv, 0) || 1;
  let running = 0;
  const paretoCats = categories.slice(0, 25).map((c) => {
    running += c.gmv;
    return {
      name: c.name,
      gmv: c.gmv,
      cumPct: Math.round((running * 10000) / totalCatGmv) / 100,
    };
  });

  const paretoOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    grid: { left: 52, right: 50, top: 30, bottom: 72 },
    xAxis: { type: "category", data: paretoCats.map((c) => c.name), axisLabel: { rotate: 38, fontSize: 10 } },
    yAxis: [
      { type: "value", name: "GMV", axisLabel: { formatter: (v: number) => formatBRL(v, true) } },
      { type: "value", name: "Cum %", max: 100, axisLabel: { formatter: "{value}%" }, splitLine: { show: false } },
    ],
    series: [
      { name: "Category GMV", type: "bar", data: paretoCats.map((c) => c.gmv), itemStyle: { color: "#D88FA6" } },
      { name: "Cumulative Share %", type: "line", yAxisIndex: 1, smooth: true, data: paretoCats.map((c) => c.cumPct), lineStyle: { color: "#C9A45C", width: 2.5 }, itemStyle: { color: "#C9A45C" } },
    ],
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Commercial Analytics"
        title="Revenue & Merchandise Intelligence"
        description="Multi-granularity decomposition of gross merchandise value (GMV), freight recovery, authorized customer payments, Pareto concentration, and seasonal cadence."
        actions={
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                "aurevia-revenue-categories.csv",
                ["Category", "Orders", "Items", "GMV_BRL", "Freight_BRL", "Avg_Price_BRL", "GMV_Share_Pct"],
                categories.map((c) => [
                  c.name,
                  c.orders,
                  c.items,
                  c.gmv,
                  c.freight,
                  c.avg_price,
                  ((c.gmv * 100) / totalCatGmv).toFixed(2),
                ]),
                { title: "Revenue Intelligence — Category Breakdown", filters }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary hover:bg-[var(--accent-gold)]/20"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            Export Category CSV
          </button>
        }
      />

      {/* Drill-down controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          {(["year", "quarter", "month", "day"] as Grain[]).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => {
                setGrain(g);
                if (g === "year") {
                  setSelectedYear(null);
                  setSelectedQuarter(null);
                  setSelectedMonth(null);
                }
              }}
              className={`rounded-lg px-3 py-1 text-xs font-medium capitalize transition-colors ${
                grain === g ? "bg-[var(--accent-rose)]/20 text-ink-primary" : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          <span>Click bars in timeline to drill down:</span>
          {selectedYear && (
            <button
              type="button"
              onClick={() => {
                setSelectedYear(null);
                setSelectedQuarter(null);
                setSelectedMonth(null);
              }}
              className="rounded-full border border-[var(--accent-gold)]/40 px-2.5 py-0.5 text-ink-primary"
            >
              Year: {selectedYear} ×
            </button>
          )}
          {selectedQuarter && (
            <button
              type="button"
              onClick={() => setSelectedQuarter(null)}
              className="rounded-full border border-[var(--accent-gold)]/40 px-2.5 py-0.5 text-ink-primary"
            >
              {selectedQuarter} ×
            </button>
          )}
          {selectedMonth && (
            <button
              type="button"
              onClick={() => setSelectedMonth(null)}
              className="rounded-full border border-[var(--accent-gold)]/40 px-2.5 py-0.5 text-ink-primary"
            >
              {selectedMonth} ×
            </button>
          )}
        </div>
      </div>

      {/* Row 1: Trend + Waterfall */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard
          className="xl:col-span-8"
          title={`GMV, Freight & AOV Trajectory (${grain.toUpperCase()} View)`}
          subtitle="Click a bar to drill down (Year → Quarter → Month → Day)"
          badge={<StatusBadge variant="gold">Interactive Drill-Down</StatusBadge>}
        >
          <EChartBox
            option={trendOption}
            height={340}
            title="Revenue Trajectory"
            ariaLabel="GMV, freight charges, and Average Order Value over selected granularity"
            onChartClick={(p) => {
              const name = (p as { name?: string })?.name;
              if (!name) return;
              if (grain === "year") {
                setSelectedYear(name);
                setGrain("quarter");
              } else if (grain === "quarter") {
                setSelectedQuarter(name);
                setGrain("month");
              } else if (grain === "month") {
                setSelectedMonth(name);
                setGrain("day");
              }
            }}
          />
        </GlassCard>

        <GlassCard
          className="xl:col-span-4"
          title="Financial Grain Reconciliation Waterfall"
          subtitle="Merchandise GMV + Freight vs Authorized Payments"
        >
          <EChartBox
            option={waterfallOption}
            height={340}
            title="Financial Reconciliation Waterfall"
            ariaLabel="Waterfall decomposing GMV, freight, pre-cancellation delta, and total customer payments"
          />
        </GlassCard>
      </div>

      {/* Row 2: Treemap + Pareto */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard
          title="Category Merchandise Treemap"
          subtitle="Click any category tile to toggle global filter"
        >
          <EChartBox
            option={treemapOption}
            height={340}
            title="Category GMV Treemap"
            ariaLabel="Treemap of top 28 product categories sized by GMV"
            onChartClick={(p) => {
              const slug = (p as { data?: { slug?: string } })?.data?.slug;
              if (slug) toggleFilterValue("categories", slug);
            }}
          />
        </GlassCard>

        <GlassCard
          title="Category Pareto Concentration (80/20)"
          subtitle="Top 25 categories ranked by GMV alongside cumulative share"
        >
          <EChartBox
            option={paretoOption}
            height={340}
            title="Category Pareto Analysis"
            ariaLabel="Pareto bar and cumulative percentage curve for top 25 categories"
          />
        </GlassCard>
      </div>

      {/* Row 3: Geographic & Category Comparison Table */}
      <GlassCard
        title="Regional Commercial Contribution"
        subtitle="State-level GMV, Freight Ratio, Average Order Value, and Payment Volume (click row to filter by state)"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-ink-muted">
                <th className="py-2.5 pr-4">State</th>
                <th className="py-2.5 pr-4 text-right">Orders</th>
                <th className="py-2.5 pr-4 text-right">Merchandise GMV</th>
                <th className="py-2.5 pr-4 text-right">Share</th>
                <th className="py-2.5 pr-4 text-right">Freight</th>
                <th className="py-2.5 pr-4 text-right">Freight / GMV</th>
                <th className="py-2.5 text-right">Payments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {states.slice(0, 12).map((s) => (
                <tr
                  key={s.state}
                  onClick={() => toggleFilterValue("states", s.state)}
                  className="cursor-pointer transition-colors hover:bg-white/[0.04]"
                >
                  <td className="py-2 pr-4 font-semibold text-ink-primary">{s.state}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{formatNumber(s.orders)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums text-[var(--accent-gold)]">{formatBRL(s.gmv)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{formatPct((s.gmv * 100) / Math.max(1, gmv))}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{formatBRL(s.freight)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {formatPct((s.freight * 100) / Math.max(1, s.gmv))}
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatBRL(s.payment)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <MethodNote title="Commercial Revenue vs GMV">
        Olist operates as an e-commerce marketplace connecting independent sellers and buyers. Merchandise Value (GMV)
        tracks gross item transaction volume; seller commissions, take-rates, COGS, and operating expenses are absent
        from the public dataset, so profit, EBITDA, net margin, and ROI are deliberately omitted.
      </MethodNote>
    </div>
  );
};
