import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Download, Users } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard, StatusBadge } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadCustomersRfm } from "@/services/dataService";
import { useDashboardStore } from "@/store/useDashboardStore";
import { downloadCSV, formatBRL, formatNumber, formatPct, formatRating } from "@/utils/formatters";

export const CustomerIntelligencePage: React.FC = () => {
  const { data, loading, error } = useLazyAsset(loadCustomersRfm);
  const filters = useDashboardStore((s) => s.filters);
  const toggleFilterValue = useDashboardStore((s) => s.toggleFilterValue);
  const [selectedSegment, setSelectedSegment] = useState<string>("All");

  const filteredTopCustomers = useMemo(() => {
    if (!data) return [];
    return data.top_customers.filter((c) => {
      if (selectedSegment !== "All" && c.segment !== selectedSegment) return false;
      if (filters.states.length > 0 && !filters.states.includes(c.state)) return false;
      return true;
    });
  }, [data, selectedSegment, filters.states]);

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SkeletonCard height="h-80" />
          <SkeletonCard height="h-80" />
        </div>
      </div>
    );
  }
  if (error || !data) return <DataErrorPanel message={error || "Missing customer RFM dataset"} />;

  const repeatPct = (data.repeat_customers * 100) / data.total_unique_customers;

  const rfmBarOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    grid: { left: 60, right: 54, top: 36, bottom: 54 },
    xAxis: {
      type: "category",
      data: data.segments.map((s) => s.segment),
      axisLabel: { rotate: 18, fontSize: 10 },
    },
    yAxis: [
      { type: "value", name: "Customers", axisLabel: { formatter: (v: number) => formatNumber(v, true) } },
      { type: "value", name: "Total Pay", splitLine: { show: false }, axisLabel: { formatter: (v: number) => formatBRL(v, true) } },
    ],
    series: [
      { name: "Unique Customers", type: "bar", data: data.segments.map((s) => s.customers), itemStyle: { color: "#D88FA6", borderRadius: [4, 4, 0, 0] } },
      { name: "Segment Payment Value", type: "line", yAxisIndex: 1, smooth: true, data: data.segments.map((s) => s.total_payment), lineStyle: { color: "#C9A45C", width: 2.5 }, itemStyle: { color: "#C9A45C" } },
    ],
  };

  const spendHistOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    grid: { left: 52, right: 20, top: 24, bottom: 36 },
    xAxis: { type: "category", data: data.spend_histogram.map((b) => `R$ ${b.bucket}`) },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => formatNumber(v, true) } },
    series: [
      {
        name: "Customers",
        type: "bar",
        data: data.spend_histogram.map((b) => b.customers),
        itemStyle: { color: "#C9A45C", borderRadius: [5, 5, 0, 0] },
      },
    ],
  };

  // Cohort retention heatmap (periods M1..M12 since M0 is always 100%)
  const cohortMonths = Array.from(new Set(data.cohorts.map((c) => c.cohort))).sort();
  const periods = Array.from({ length: 12 }, (_, i) => i + 1);
  const cohortHeatData = data.cohorts
    .filter((c) => c.period >= 1 && c.period <= 12)
    .map((c) => [c.period - 1, cohortMonths.indexOf(c.cohort), c.retention_pct]);

  const cohortOption: EChartsOption = {
    tooltip: {
      position: "top",
      formatter: (p: unknown) => {
        const val = (p as { value: [number, number, number] }).value;
        const cohort = cohortMonths[val[1]];
        const m = val[0] + 1;
        return `Cohort <strong>${cohort}</strong><br/>Month +${m}: <strong>${val[2].toFixed(3)}%</strong> retained`;
      },
    },
    grid: { left: 68, right: 56, top: 18, bottom: 40 },
    xAxis: { type: "category", data: periods.map((p) => `M+${p}`), splitArea: { show: true } },
    yAxis: { type: "category", data: cohortMonths, inverse: true, axisLabel: { fontSize: 10 } },
    visualMap: {
      min: 0,
      max: 1.2,
      calculable: true,
      orient: "vertical",
      right: 0,
      top: "middle",
      inRange: { color: ["#1C1720", "#6B4558", "#D88FA6", "#C9A45C"] },
      textStyle: { fontSize: 10 },
    },
    series: [
      {
        name: "Repeat Retention %",
        type: "heatmap",
        data: cohortHeatData,
        label: { show: false },
        emphasis: { itemStyle: { borderColor: "#F8F5F0", borderWidth: 1 } },
      },
    ],
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Customer Analytics"
        title="Customer Identity, RFM & Retention Intelligence"
        description="True person-level customer analysis via customer_unique_id (96,096 unique individuals), separating repeat buyers from single-transaction accounts."
        actions={
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                "aurevia-top-customers-rfm.csv",
                ["Customer_Ref", "State", "City", "Segment", "Orders", "Recency_Days", "Payment_BRL", "GMV_BRL"],
                filteredTopCustomers.map((c) => [
                  c.customer_ref,
                  c.state,
                  c.city,
                  c.segment,
                  c.frequency,
                  c.recency_days,
                  c.monetary_payment,
                  c.monetary_gmv,
                ]),
                { title: "Customer Intelligence — High-Value Customers", filters }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            Export High-Value CSV
          </button>
        }
      />

      {/* Top customer metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Unique Customers</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">
            {formatNumber(data.total_unique_customers)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">vs 99,441 order-level customer_id tokens</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Repeat Buyers (2+ Orders)</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-rose)]">
            {formatNumber(data.repeat_customers)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">{formatPct(repeatPct)} customer repeat rate</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Single-Order Buyers</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">
            {formatNumber(data.total_unique_customers - data.repeat_customers)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">{formatPct(100 - repeatPct)} of unique base</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">RFM Snapshot Reference</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-gold)]">
            {data.snapshot_date}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">Max purchase date in archive</div>
        </GlassCard>
      </div>

      {/* RFM Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <GlassCard
          className="lg:col-span-7"
          title="RFM Segment Distribution & Payment Value"
          subtitle="Click a segment bar to filter the High-Value Customer leaderboard below"
          badge={<StatusBadge variant="gold">6 Mutually Exclusive Tiers</StatusBadge>}
        >
          <EChartBox
            option={rfmBarOption}
            height={320}
            title="RFM Segments"
            ariaLabel="Customer counts and payment totals across 6 RFM segments"
            onChartClick={(p) => {
              const name = (p as { name?: string })?.name;
              if (name) setSelectedSegment((cur) => (cur === name ? "All" : name));
            }}
          />
        </GlassCard>

        <GlassCard
          className="lg:col-span-5"
          title="Historical Customer Spend Distribution"
          subtitle="Total lifetime payment per unique customer (BRL)"
        >
          <EChartBox
            option={spendHistOption}
            height={320}
            title="Customer Spend Distribution"
            ariaLabel="Histogram of historical payment totals per unique customer"
          />
        </GlassCard>
      </div>

      {/* RFM Logic Table + Cohort Heatmap */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard
          className="xl:col-span-5"
          title="RFM Segmentation Rules & Strategic Actions"
          subtitle="Transparent thresholds calibrated to Olist's 3.12% repeat distribution"
        >
          <div className="space-y-2.5">
            {data.segment_definitions.map((def) => {
              const seg = data.segments.find((s) => s.segment === def.segment);
              return (
                <div
                  key={def.segment}
                  onClick={() => setSelectedSegment((cur) => (cur === def.segment ? "All" : def.segment))}
                  className={`cursor-pointer rounded-xl border p-3 text-xs transition-colors ${
                    selectedSegment === def.segment
                      ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/12"
                      : "border-[var(--border-subtle)] hover:border-[var(--accent-gold)]/45"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink-primary">{def.segment}</span>
                    {seg && (
                      <span className="tabular-nums font-medium text-[var(--accent-gold)]">
                        {formatNumber(seg.customers)} ({formatBRL(seg.avg_monetary)} avg)
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-ink-muted">{def.rule}</div>
                  <div className="mt-1 text-[11px] text-ink-secondary">{def.strategy}</div>
                </div>
              );
            })}
          </div>
        </GlassCard>

        <GlassCard
          className="xl:col-span-7"
          title="Monthly Cohort Repeat Retention (M+1 to M+12)"
          subtitle="Percentage of monthly acquisition cohort placing a repeat order in subsequent months (M0 = 100% baseline omitted to preserve color contrast)"
        >
          <EChartBox
            option={cohortOption}
            height={420}
            title="Cohort Repeat Retention Matrix"
            ariaLabel="Heatmap of monthly customer cohort retention rates from month +1 to month +12"
          />
        </GlassCard>
      </div>

      {/* High-Value Customers Table */}
      <GlassCard
        title="High-Value Customer Leaderboard (Top 100 by Historical Spend)"
        subtitle="De-identified customer_unique_id prefixes; click state pill to apply global filter"
        actions={
          <div className="flex items-center gap-2 text-xs">
            <Users className="h-3.5 w-3.5 text-[var(--accent-rose)]" />
            <span>Segment: {selectedSegment}</span>
            {selectedSegment !== "All" && (
              <button
                type="button"
                onClick={() => setSelectedSegment("All")}
                className="text-[var(--accent-rose)] underline"
              >
                Clear
              </button>
            )}
          </div>
        }
      >
        <div className="max-h-96 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--bg-elevated)]">
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-ink-muted">
                <th className="py-2 pr-3">Customer Ref</th>
                <th className="py-2 pr-3">Location</th>
                <th className="py-2 pr-3">Segment</th>
                <th className="py-2 pr-3 text-right">Orders</th>
                <th className="py-2 pr-3 text-right">Recency</th>
                <th className="py-2 pr-3 text-right">Payment Value</th>
                <th className="py-2 text-right">Avg Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredTopCustomers.slice(0, 40).map((c) => (
                <tr key={c.customer_unique_id} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-3 font-mono text-[11px] text-ink-primary">{c.customer_ref}</td>
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleFilterValue("states", c.state)}
                      className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-semibold hover:border-[var(--accent-rose)]"
                    >
                      {c.state}
                    </button>{" "}
                    <span className="text-ink-muted">{c.city}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <StatusBadge variant={c.segment === "Champions" ? "gold" : c.segment === "Loyal Customers" ? "positive" : "neutral"} withIcon={false}>
                      {c.segment}
                    </StatusBadge>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{c.frequency}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{c.recency_days}d</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold text-[var(--accent-gold)]">
                    {formatBRL(c.monetary_payment)}
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatRating(c.avg_review)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <MethodNote title="Demographic & Observation Window Disclosure">
        The Olist dataset contains no customer age, gender, acquisition channel, or marketing CAC attributes, and those
        dimensions are never fabricated. Additionally, because the archive spans Sep 2016 – Oct 2018 (with only 20
        orders in Sep–Oct 2018), right-censoring limits long-term retention inference for 2018 cohorts.
      </MethodNote>
    </div>
  );
};
