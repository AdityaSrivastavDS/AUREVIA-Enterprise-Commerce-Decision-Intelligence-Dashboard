import React, { useEffect, useRef } from "react";
import * as d3 from "d3";
import type { EChartsOption } from "echarts";
import { Download } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard, StatusBadge } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadLogisticsSummary } from "@/services/dataService";
import { useDashboardStore } from "@/store/useDashboardStore";
import { downloadCSV, formatNumber } from "@/utils/formatters";

const LifecycleSankeyD3: React.FC<{
  funnel: {
    total_orders: number;
    approved: number;
    carrier_handover: number;
    delivered: number;
    canceled: number;
    unavailable: number;
    in_progress: number;
  };
}> = ({ funnel }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const theme = useDashboardStore((s) => s.theme);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();

    const textColor = theme === "obsidian" ? "#F8F5F0" : "#100D12";
    const subColor = theme === "obsidian" ? "#A1A1AA" : "#5C5763";

    const nodes = [
      { id: "Placed", x: 24, y: 24, h: 170, val: funnel.total_orders, color: "#C9A45C" },
      { id: "Approved", x: 235, y: 24, h: 164, val: funnel.approved, color: "#E8D2A0" },
      { id: "Carrier Handover", x: 455, y: 24, h: 158, val: funnel.carrier_handover, color: "#D88FA6" },
      { id: "Delivered", x: 675, y: 24, h: 145, val: funnel.delivered, color: "#4ADE80" },
      { id: "Canceled / Unavail", x: 675, y: 178, h: 24, val: funnel.canceled + funnel.unavailable, color: "#FB7185" },
    ];

    const links = [
      { s: nodes[0], t: nodes[1], ratio: funnel.approved / funnel.total_orders, color: "rgba(201,164,92,0.28)" },
      { s: nodes[1], t: nodes[2], ratio: funnel.carrier_handover / funnel.approved, color: "rgba(216,143,166,0.28)" },
      { s: nodes[2], t: nodes[3], ratio: funnel.delivered / funnel.carrier_handover, color: "rgba(74,222,128,0.26)" },
      { s: nodes[0], t: nodes[4], ratio: 0.14, color: "rgba(251,113,133,0.24)" },
    ];

    const linkGen = d3
      .linkHorizontal<{ source: [number, number]; target: [number, number] }, [number, number]>()
      .source((d) => d.source)
      .target((d) => d.target);

    links.forEach((lk, idx) => {
      const sy = lk.s.y + (idx === 3 ? lk.s.h - 16 : lk.s.h / 2);
      const ty = lk.t.y + lk.t.h / 2;
      const strokeW = Math.max(6, lk.t.h * (idx === 3 ? 0.8 : 0.88));
      const dPath = linkGen({ source: [lk.s.x + 18, sy], target: [lk.t.x, ty] }) ?? "";
      svg
        .append("path")
        .attr("d", dPath)
        .attr("fill", "none")
        .attr("stroke", lk.color)
        .attr("stroke-width", strokeW);
    });

    nodes.forEach((n) => {
      svg
        .append("rect")
        .attr("x", n.x)
        .attr("y", n.y)
        .attr("width", 18)
        .attr("height", n.h)
        .attr("rx", 5)
        .attr("fill", n.color);

      svg
        .append("text")
        .attr("x", n.x + 26)
        .attr("y", n.y + 18)
        .attr("fill", textColor)
        .attr("font-size", 12)
        .attr("font-weight", 600)
        .text(n.id);

      svg
        .append("text")
        .attr("x", n.x + 26)
        .attr("y", n.y + 34)
        .attr("fill", subColor)
        .attr("font-size", 11)
        .text(`${formatNumber(n.val)} (${((n.val * 100) / funnel.total_orders).toFixed(1)}%)`);
    });
  }, [funnel, theme]);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        ref={svgRef}
        viewBox="0 0 840 220"
        role="img"
        aria-label="Order lifecycle Sankey flow from Purchase to Approval, Carrier Handover, and Customer Delivery"
        className="h-52 min-w-[660px] w-full"
      />
    </div>
  );
};

export const LogisticsFulfillmentPage: React.FC = () => {
  const { data, loading, error } = useLazyAsset(loadLogisticsSummary);
  const filters = useDashboardStore((s) => s.filters);

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <SkeletonCard height="h-72" />
      </div>
    );
  }
  if (error || !data) return <DataErrorPanel message={error || "Missing logistics summary dataset"} />;

  const st = data.stage_durations;

  const delayReviewOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    grid: { left: 52, right: 54, top: 34, bottom: 48 },
    xAxis: { type: "category", data: data.delay_vs_review.map((d) => d.bucket), axisLabel: { rotate: 16, fontSize: 10 } },
    yAxis: [
      { type: "value", name: "Avg Review ★", min: 1, max: 5 },
      { type: "value", name: "1–2★ Share %", max: 100, splitLine: { show: false } },
    ],
    series: [
      {
        name: "Avg Review Score",
        type: "bar",
        data: data.delay_vs_review.map((d) => d.avg_review),
        itemStyle: { color: (p) => (p.dataIndex >= 3 ? "#FB7185" : "#C9A45C"), borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "Dissatisfied (1–2★) %",
        type: "line",
        yAxisIndex: 1,
        smooth: true,
        data: data.delay_vs_review.map((d) => d.low_review_pct),
        lineStyle: { color: "#ECADC0", width: 2.5 },
        itemStyle: { color: "#ECADC0" },
      },
    ],
  };

  // Boxplot of delivery days by state (top 14 slowest + SP benchmark)
  const topBoxStates = [...data.state_logistics].slice(0, 15);
  const boxOption: EChartsOption = {
    tooltip: {
      trigger: "item",
      formatter: (p: unknown) => {
        const d = (p as { data: { value: number[]; state: string; late: number } }).data;
        return `<strong>${d.state}</strong><br/>P10: ${d.value[1]}d | Q1: ${d.value[2]}d<br/>Median: ${d.value[3]}d | Q3: ${d.value[4]}d<br/>P90: ${d.value[5]}d | Late Rate: ${d.late}%`;
      },
    },
    grid: { left: 48, right: 20, top: 24, bottom: 38 },
    xAxis: { type: "category", data: topBoxStates.map((s) => s.state) },
    yAxis: { type: "value", name: "Days" },
    series: [
      {
        type: "boxplot",
        data: topBoxStates.map((s) => ({
          state: s.state,
          late: s.late_pct,
          value: [s.p10, s.q1, s.median, s.q3, s.p90],
        })),
        itemStyle: { color: "rgba(216,143,166,0.28)", borderColor: "#C9A45C" },
      },
    ],
  };

  const histOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    grid: { left: 52, right: 20, top: 24, bottom: 36 },
    xAxis: { type: "category", data: data.delivery_histogram.map((h) => (h.day === 45 ? "45+" : `${h.day}d`)) },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => formatNumber(v, true) } },
    series: [
      {
        name: "Delivered Orders",
        type: "bar",
        data: data.delivery_histogram.map((h) => h.orders),
        itemStyle: { color: "#D88FA6" },
      },
    ],
  };

  // Origin-to-destination heatmap across top 8 seller states x top 10 customer states
  const sStates = ["SP", "MG", "PR", "RJ", "SC", "RS", "BA", "GO"];
  const cStates = ["SP", "RJ", "MG", "RS", "PR", "SC", "BA", "DF", "PE", "CE"];
  const corridorMap = new Map(data.origin_dest_corridors.map((c) => [`${c.seller_state}->${c.customer_state}`, c]));
  const heatRows: Array<[number, number, number]> = [];
  sStates.forEach((ss, yi) => {
    cStates.forEach((cs, xi) => {
      const m = corridorMap.get(`${ss}->${cs}`);
      if (m) heatRows.push([xi, yi, m.late_pct]);
    });
  });

  const heatOption: EChartsOption = {
    tooltip: {
      formatter: (p: unknown) => {
        const val = (p as { value: [number, number, number] }).value;
        const ss = sStates[val[1]];
        const cs = cStates[val[0]];
        const m = corridorMap.get(`${ss}->${cs}`);
        return `<strong>${ss} → ${cs}</strong><br/>Late Rate: ${val[2]}%<br/>Avg Days: ${m?.avg_days ?? "N/A"}d<br/>Orders: ${formatNumber(m?.orders ?? 0)}`;
      },
    },
    grid: { left: 48, right: 54, top: 18, bottom: 36 },
    xAxis: { type: "category", data: cStates, name: "Dest" },
    yAxis: { type: "category", data: sStates, name: "Origin", inverse: true },
    visualMap: {
      min: 2,
      max: 25,
      orient: "vertical",
      right: 0,
      top: "middle",
      inRange: { color: ["#1C1720", "#C9A45C", "#D88FA6", "#FB7185"] },
    },
    series: [{ type: "heatmap", data: heatRows, label: { show: true, formatter: (p: { value: unknown }) => `${(p.value as number[])[2].toFixed(0)}%`, fontSize: 10 } }],
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Supply Chain & SLA Telemetry"
        title="Logistics & Fulfillment Intelligence"
        description="End-to-end order lifecycle timing from purchase approval through carrier handover to customer delivery, with strict timestamp validity filtering."
        actions={
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                "aurevia-state-logistics.csv",
                ["State", "Eligible_Orders", "Mean_Days", "Median_Days", "P90_Days", "Late_Pct", "Avg_Freight_BRL"],
                data.state_logistics.map((s) => [s.state, s.orders, s.mean_days, s.median, s.p90, s.late_pct, s.avg_freight]),
                { title: "Logistics State SLA Benchmarks", filters }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            Export State SLA CSV
          </button>
        }
      />

      {/* Stage KPIs with exact denominators */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">1. Order Approval</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">{st.approval_hours.median}h median</div>
          <div className="mt-1 text-[11px] text-ink-muted">
            Mean {st.approval_hours.mean}h · P90 {st.approval_hours.p90}h · n={formatNumber(st.approval_hours.eligible_n)}
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">2. Carrier Handover</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-rose)]">{st.carrier_handover_hours.median}h median</div>
          <div className="mt-1 text-[11px] text-ink-muted">
            Mean {st.carrier_handover_hours.mean}h · Excludes {formatNumber(st.carrier_handover_hours.excluded_inverted)} inverted rows
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">3. Last-Mile Transit</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">{st.last_mile_days.median}d median</div>
          <div className="mt-1 text-[11px] text-ink-muted">
            Mean {st.last_mile_days.mean}d · P90 {st.last_mile_days.p90}d · Excludes {st.last_mile_days.excluded_inverted} inverted
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">4. Total Order-to-Delivery</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-gold)]">{st.total_delivery_days.mean}d actual</div>
          <div className="mt-1 text-[11px] text-ink-muted">
            vs {st.total_delivery_days.mean_estimated_days}d avg promised SLA · P90 {st.total_delivery_days.p90}d
          </div>
        </GlassCard>
      </div>

      {/* D3 Sankey Funnel */}
      <GlassCard
        title="Recorded Order Lifecycle Flow (D3 Sankey)"
        subtitle="Purchase → Approval → Carrier Handover → Delivered vs Attrition (99,441 source orders)"
        badge={<StatusBadge variant="gold">Custom D3 Visualization</StatusBadge>}
      >
        <LifecycleSankeyD3 funnel={data.funnel} />
      </GlassCard>

      {/* Delay vs Review + Delivery Distribution */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard
          title="Delivery Delay Impact on Customer Review Score"
          subtitle="Clear step-change collapse in satisfaction when orders exceed estimated delivery date"
        >
          <EChartBox
            option={delayReviewOption}
            height={320}
            title="Delay vs Customer Rating"
            ariaLabel="Bar and line chart showing customer review scores dropping sharply as delivery delay worsens"
          />
        </GlassCard>

        <GlassCard
          title="End-to-End Delivery Lead-Time Distribution"
          subtitle="Days elapsed from purchase timestamp to customer delivery (capped at 45+ days)"
        >
          <EChartBox
            option={histOption}
            height={320}
            title="Delivery Lead-Time Histogram"
            ariaLabel="Distribution of total delivery duration in days across delivered orders"
          />
        </GlassCard>
      </div>

      {/* State Boxplot + Origin-Dest Heatmap */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard
          title="State Delivery Duration Spread (P10 / Q1 / Median / Q3 / P90)"
          subtitle="Slowest 15 destination states showing North/Northeast transit dispersion"
        >
          <EChartBox
            option={boxOption}
            height={330}
            title="State Transit Boxplot"
            ariaLabel="Box plot showing delivery day percentiles across slowest destination states"
          />
        </GlassCard>

        <GlassCard
          title="Seller-State to Customer-State Late Delivery Heatmap (%)"
          subtitle="Late SLA rate (%) across major inter-state origin-destination corridors"
        >
          <EChartBox
            option={heatOption}
            height={330}
            title="Origin-Destination Late Rate Heatmap"
            ariaLabel="Heatmap of late delivery percentage between major origin and destination states"
          />
        </GlassCard>
      </div>

      <MethodNote title="Logistics Visibility & Timestamp Filtering">
        The dataset captures milestone timestamps only and does not expose carrier fleet telemetry, route legs, or
        warehouse picking logs. Inverted timestamps (1,359 carrier-before-approval and 23 delivered-before-carrier rows)
        are excluded from stage duration means/medians and reported explicitly above.
      </MethodNote>
    </div>
  );
};
