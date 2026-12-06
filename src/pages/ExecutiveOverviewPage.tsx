import React, { useMemo } from "react";
import { AlertTriangle, ArrowRight, Sparkles, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { KpiCard } from "@/components/cards/KpiCard";
import { EChartBox } from "@/components/charts/EChartBox";
import {
  EmptyFilterState,
  GlassCard,
  MethodNote,
  PageHeader,
  SkeletonCard,
  StatusBadge,
} from "@/components/ui/Primitives";
import { useDashboardStore } from "@/store/useDashboardStore";
import type { ExecutiveBootstrap, FilteredAnalyticsResult } from "@/types/analytics";
import { formatBRL, formatNumber, formatPct, formatRating } from "@/utils/formatters";

export const ExecutiveOverviewPage: React.FC<{
  bootstrap: ExecutiveBootstrap;
  filtered: FilteredAnalyticsResult | null;
  computing: boolean;
}> = ({ bootstrap, filtered, computing }) => {
  const openDrilldown = useDashboardStore((s) => s.openDrilldown);
  const toggleFilterValue = useDashboardStore((s) => s.toggleFilterValue);
  const resetFilters = useDashboardStore((s) => s.resetFilters);

  const isFiltered = Boolean(filtered?.isFiltered);
  const base = bootstrap.baseline_kpis;

  const kpis = useMemo(() => {
    if (!filtered || !filtered.isFiltered) {
      return {
        gmv: base.total_gmv,
        payment: base.total_payment,
        orders: base.total_orders,
        customers: base.unique_customers,
        sellers: base.active_sellers,
        aov: base.aov_gmv,
        freight: base.total_freight,
        review: base.avg_review_score,
        onTime: base.on_time_delivery_rate,
        cancelRate: base.cancellation_rate,
        repeatRate: base.repeat_purchase_rate,
        popLabel: `${base.pop.current_period} vs ${base.pop.previous_period}`,
        gmvGrowth: base.pop.gmv_pct,
        payGrowth: base.pop.payment_pct,
        ordersGrowth: base.pop.orders_pct,
        custGrowth: base.pop.customers_pct,
        aovGrowth: base.pop.aov_pct,
        freightGrowth: base.pop.freight_pct,
        reviewDiff: base.pop.review_diff,
        onTimeDiff: base.pop.on_time_diff_pp,
        cancelDiff: base.pop.cancel_diff_pp,
        onTimeEligible: base.on_time_eligible_orders,
        lateOrders: base.late_orders,
        canceledOrders: base.canceled_orders,
        repeatCustomers: base.repeat_customers,
      };
    }
    const fk = filtered.kpis;
    return {
      gmv: fk.total_gmv,
      payment: fk.total_payment,
      orders: fk.total_orders,
      customers: fk.unique_customers,
      sellers: fk.active_sellers,
      aov: fk.aov_gmv,
      freight: fk.total_freight,
      review: fk.avg_review_score,
      onTime: fk.on_time_delivery_rate,
      cancelRate: fk.cancellation_rate,
      repeatRate: fk.repeat_customer_rate,
      popLabel: fk.pop.current_period && fk.pop.previous_period ? `${fk.pop.current_period} vs ${fk.pop.previous_period}` : "No prior period",
      gmvGrowth: fk.pop.gmv_pct,
      payGrowth: null,
      ordersGrowth: fk.pop.orders_pct,
      custGrowth: null,
      aovGrowth: fk.pop.aov_pct,
      freightGrowth: null,
      reviewDiff: fk.pop.review_diff,
      onTimeDiff: fk.pop.on_time_diff_pp,
      cancelDiff: fk.pop.cancel_diff_pp,
      onTimeEligible: fk.on_time_eligible_orders,
      lateOrders: fk.late_orders,
      canceledOrders: fk.canceled_orders,
      repeatCustomers: fk.repeat_orders_count,
    };
  }, [base, filtered]);

  const monthly = filtered?.isFiltered ? filtered.monthly : bootstrap.monthly;
  const categories = (filtered?.isFiltered ? filtered.categories : bootstrap.top_categories).slice(0, 10);
  const statuses = filtered?.isFiltered ? filtered.statuses : bootstrap.order_statuses;
  const states = (filtered?.isFiltered ? filtered.states : bootstrap.states).slice(0, 12);

  if (filtered?.isFiltered && filtered.kpis.total_orders === 0) {
    return <EmptyFilterState onReset={resetFilters} />;
  }

  const timelineOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
    legend: { top: 2, left: "center", textStyle: { fontSize: 11 } },
    grid: { left: 66, right: 64, top: 52, bottom: 52 },
    dataZoom: [{ type: "inside" }, { type: "slider", height: 18, bottom: 6 }],
    xAxis: { type: "category", data: monthly.map((m) => m.month) },
    yAxis: [
      {
        type: "value",
        name: "BRL (R$)",
        nameGap: 14,
        axisLabel: { formatter: (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${(v / 1000).toFixed(0)}k`) },
      },
      { type: "value", name: "Orders", nameGap: 14, splitLine: { show: false } },
    ],
    series: [
      {
        name: "Merchandise GMV",
        type: "bar",
        stack: "rev",
        data: monthly.map((m) => m.gmv),
        itemStyle: { color: "#C9A45C", borderRadius: [3, 3, 0, 0] },
      },
      {
        name: "Freight Charges",
        type: "bar",
        stack: "rev",
        data: monthly.map((m) => m.freight),
        itemStyle: { color: "#D88FA6", borderRadius: [3, 3, 0, 0] },
      },
      {
        name: "Order Volume",
        type: "line",
        yAxisIndex: 1,
        smooth: true,
        symbolSize: 5,
        data: monthly.map((m) => m.orders),
        lineStyle: { width: 2.5, color: "#60A5FA" },
        itemStyle: { color: "#60A5FA" },
      },
    ],
  };

  const categoryOption: EChartsOption = {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params: unknown) => {
        const arr = Array.isArray(params) ? params : [params];
        const p = arr[0] as { name: string; value: number; dataIndex: number };
        const c = categories[p.dataIndex];
        return `<strong>${p.name}</strong><br/>GMV: ${formatBRL(c.gmv)}<br/>Orders: ${formatNumber(c.orders)}<br/>Avg Price: ${formatBRL(c.avg_price)}`;
      },
    },
    grid: { left: 155, right: 24, top: 10, bottom: 26 },
    xAxis: { type: "value", axisLabel: { formatter: (v: number) => `R$${(v / 1000).toFixed(0)}k` } },
    yAxis: {
      type: "category",
      inverse: true,
      data: categories.map((c) => c.name),
      axisLabel: { width: 140, overflow: "truncate", fontSize: 11 },
    },
    series: [
      {
        name: "Category GMV",
        type: "bar",
        data: categories.map((c) => c.gmv),
        itemStyle: {
          borderRadius: [0, 6, 6, 0],
          color: (p) => (p.dataIndex < 3 ? "#C9A45C" : "#D88FA6"),
        },
      },
    ],
  };

  const statusOption: EChartsOption = {
    tooltip: { trigger: "item" },
    legend: { orient: "vertical", right: 4, top: "middle", textStyle: { fontSize: 11 } },
    series: [
      {
        name: "Order Status",
        type: "pie",
        radius: ["48%", "74%"],
        center: ["36%", "50%"],
        label: { show: false },
        data: statuses.map((s) => ({
          name: s.status,
          value: s.orders,
        })),
      },
    ],
  };

  const stateOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 48, right: 16, top: 18, bottom: 32 },
    xAxis: { type: "category", data: states.map((s) => s.state) },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => `R$${(v / 1000000).toFixed(1)}M` } },
    series: [
      {
        name: "State GMV",
        type: "bar",
        data: states.map((s) => s.gmv),
        itemStyle: { color: "#C9A45C", borderRadius: [5, 5, 0, 0] },
      },
    ],
  };

  const sparkGmv = monthly.slice(-14).map((m) => m.gmv);
  const sparkOrders = monthly.slice(-14).map((m) => m.orders);
  const sparkAov = monthly.slice(-14).map((m) => m.aov);
  const sparkReview = monthly.slice(-14).map((m) => m.avg_review);
  const sparkOnTime = monthly.slice(-14).map((m) => m.on_time_pct ?? 0);
  const sparkCancel = monthly.slice(-14).map((m) => m.cancel_pct);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Executive Command Center"
        title="Marketplace Strategic Overview"
        description="Consolidated enterprise telemetry across 99,441 orders, 112,650 items, 96,096 unique customers, and 3,095 active Brazilian marketplace sellers."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isFiltered ? (
              <StatusBadge variant="rose">
                Filtered Scope · {filtered?.computeTimeMs ?? 0}ms Worker Query
              </StatusBadge>
            ) : (
              <StatusBadge variant="gold">Full Historical Baseline (Reconciled)</StatusBadge>
            )}
            <Link
              to="/decision"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/35 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary hover:bg-[var(--accent-gold)]/20"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
              Decision Intelligence
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        }
      />

      {/* 12 Primary KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <KpiCard
          title="Merchandise Value (GMV)"
          rawValue={kpis.gmv}
          formattedValue={formatBRL(kpis.gmv, true)}
          delta={kpis.gmvGrowth}
          deltaLabel={kpis.popLabel}
          sparkline={sparkGmv}
          accent="gold"
          definition="Sum of line-item product prices (order_items.price), excluding freight. Represents gross merchandise volume, not Olist corporate commission revenue."
          onDrilldown={() =>
            openDrilldown({
              title: "Merchandise Value (GMV) Breakdown",
              subtitle: isFiltered ? "Filtered Scope" : "Full Historical Baseline",
              kind: "kpi",
              metricDefinition: "Sum of order_items.price at item grain without 1-to-many join duplication.",
              rows: [
                { label: "Total Merchandise GMV", value: formatBRL(kpis.gmv) },
                { label: "Total Freight Charges", value: formatBRL(kpis.freight) },
                { label: "GMV + Freight Combined", value: formatBRL(kpis.gmv + kpis.freight) },
                { label: "Total Authorized Payments", value: formatBRL(kpis.payment), note: "Includes pre-cancellation authorizations" },
                { label: "Average Order GMV", value: formatBRL(kpis.aov) },
              ],
            })
          }
        />

        <KpiCard
          title="Total Payment Value"
          rawValue={kpis.payment}
          formattedValue={formatBRL(kpis.payment, true)}
          delta={kpis.payGrowth}
          deltaLabel={kpis.popLabel}
          sparkline={monthly.slice(-14).map((m) => m.payment)}
          accent="rose"
          definition="Sum of order_payments.payment_value at payment grain. Exceeds item GMV + freight primarily because canceled/unavailable orders retain payment records."
          onDrilldown={() =>
            openDrilldown({
              title: "Payment Reconciliation Breakdown",
              kind: "kpi",
              metricDefinition: "Exact sum of order_payments.payment_value across all payment sequences.",
              rows: [
                { label: "Total Payments", value: formatBRL(kpis.payment) },
                { label: "Item GMV + Freight", value: formatBRL(kpis.gmv + kpis.freight) },
                { label: "Reconciliation Gap", value: formatBRL(kpis.payment - (kpis.gmv + kpis.freight)), note: "Primarily canceled & unavailable order authorizations" },
              ],
            })
          }
        />

        <KpiCard
          title="Total Orders"
          rawValue={kpis.orders}
          formattedValue={formatNumber(kpis.orders)}
          delta={kpis.ordersGrowth}
          deltaLabel={kpis.popLabel}
          sparkline={sparkOrders}
          accent="gold"
          definition="Distinct order_id records in olist_orders_dataset.csv across all 8 lifecycle statuses."
          onDrilldown={() =>
            openDrilldown({
              title: "Order Volume by Status",
              kind: "kpi",
              rows: statuses.map((s) => ({
                label: s.status.toUpperCase(),
                value: formatNumber(s.orders),
                note: `GMV ${formatBRL(s.gmv, true)}`,
              })),
            })
          }
        />

        <KpiCard
          title="Unique Customers"
          rawValue={kpis.customers}
          formattedValue={formatNumber(kpis.customers)}
          delta={kpis.custGrowth}
          deltaLabel={kpis.popLabel}
          sparkline={monthly.slice(-14).map((m) => m.unique_customers)}
          accent="rose"
          definition="Distinct customer_unique_id (true individuals), disambiguated from order-level customer_id tokens."
          onDrilldown={() =>
            openDrilldown({
              title: "Customer Identity & Repeat Behavior",
              kind: "kpi",
              metricDefinition: "Uses customer_unique_id instead of 1:1 order-level customer_id.",
              rows: [
                { label: "Unique Individuals", value: formatNumber(kpis.customers) },
                { label: "Orders per Unique Customer", value: (kpis.orders / Math.max(1, kpis.customers)).toFixed(3) },
                { label: "Repeat Purchase Metric", value: formatPct(kpis.repeatRate) },
              ],
            })
          }
        />

        <KpiCard
          title="Active Sellers"
          rawValue={kpis.sellers}
          formattedValue={formatNumber(kpis.sellers)}
          delta={null}
          deltaLabel="active in scope"
          sparkline={[]}
          accent="gold"
          definition="Distinct seller_id fulfilling at least 1 order item in the current scope."
          onDrilldown={() =>
            openDrilldown({
              title: "Marketplace Seller Concentration",
              kind: "kpi",
              rows: [
                { label: "Active Sellers in Scope", value: formatNumber(kpis.sellers) },
                { label: "Top 10% Seller GMV Share", value: formatPct(base.seller_concentration.top10_pct_gmv_share) },
                { label: "Top 20% Seller GMV Share", value: formatPct(base.seller_concentration.top20_pct_gmv_share) },
                { label: "Top 50 Sellers GMV Share", value: formatPct(base.seller_concentration.top50_sellers_gmv_share) },
              ],
            })
          }
        />

        <KpiCard
          title="Average Order Value"
          rawValue={kpis.aov}
          formattedValue={formatBRL(kpis.aov)}
          delta={kpis.aovGrowth}
          deltaLabel={kpis.popLabel}
          sparkline={sparkAov}
          accent="rose"
          definition="Average merchandise GMV per item-bearing order (excludes 775 zero-item orders)."
          onDrilldown={() =>
            openDrilldown({
              title: "Order Basket Economics",
              kind: "kpi",
              rows: [
                { label: "Average Order GMV", value: formatBRL(kpis.aov) },
                { label: "Average Payment per Order", value: formatBRL(kpis.payment / Math.max(1, kpis.orders)) },
                { label: "Avg Freight per Order", value: formatBRL(kpis.freight / Math.max(1, kpis.orders)) },
              ],
            })
          }
        />

        <KpiCard
          title="Total Freight Charges"
          rawValue={kpis.freight}
          formattedValue={formatBRL(kpis.freight, true)}
          delta={kpis.freightGrowth}
          deltaLabel={kpis.popLabel}
          sparkline={monthly.slice(-14).map((m) => m.freight)}
          accent="gold"
          definition="Sum of order_items.freight_value across all item shipments."
          onDrilldown={() =>
            openDrilldown({
              title: "Freight Burden Analysis",
              kind: "kpi",
              rows: [
                { label: "Total Freight Charges", value: formatBRL(kpis.freight) },
                { label: "Freight as % of GMV", value: formatPct((kpis.freight * 100) / Math.max(1, kpis.gmv)) },
                { label: "Avg Freight per Item", value: formatBRL(kpis.freight / Math.max(1, filtered?.kpis.total_items || base.total_items)) },
              ],
            })
          }
        />

        <KpiCard
          title="Avg Review Score"
          rawValue={kpis.review}
          formattedValue={formatRating(kpis.review)}
          delta={kpis.reviewDiff}
          deltaSuffix="★"
          deltaLabel={kpis.popLabel}
          sparkline={sparkReview}
          accent="rose"
          definition="Mean 1–5 star customer satisfaction rating across reviewed orders (not Net Promoter Score)."
          onDrilldown={() =>
            openDrilldown({
              title: "Review Score Telemetry",
              kind: "kpi",
              metricDefinition: "Order-averaged 1-5 star review scores; distinct from Net Promoter Score.",
              rows: [
                { label: "Mean Review Score", value: formatRating(kpis.review) },
                { label: "Written Comment Coverage", value: "41.29% (40,968 msgs)", note: "58.71% of reviews contain stars only" },
              ],
            })
          }
        />

        <KpiCard
          title="On-Time Delivery Rate"
          rawValue={kpis.onTime}
          formattedValue={formatPct(kpis.onTime)}
          delta={kpis.onTimeDiff}
          deltaSuffix=" pp"
          deltaLabel={kpis.popLabel}
          sparkline={sparkOnTime}
          accent="gold"
          definition="Share of delivered orders with non-null delivery timestamp arriving on or before order_estimated_delivery_date."
          onDrilldown={() =>
            openDrilldown({
              title: "Delivery SLA Performance",
              kind: "kpi",
              rows: [
                { label: "On-Time Rate", value: formatPct(kpis.onTime) },
                { label: "Eligible Delivered Orders", value: formatNumber(kpis.onTimeEligible) },
                { label: "Late Deliveries", value: formatNumber(kpis.lateOrders), note: "Delivered after estimated date" },
              ],
            })
          }
        />

        <KpiCard
          title="Cancellation Rate"
          rawValue={kpis.cancelRate}
          formattedValue={formatPct(kpis.cancelRate)}
          delta={kpis.cancelDiff}
          deltaSuffix=" pp"
          invertDeltaColor
          deltaLabel={kpis.popLabel}
          sparkline={sparkCancel}
          accent="rose"
          definition="Share of orders with order_status = 'canceled' (excludes 'unavailable' orders tracked separately)."
          onDrilldown={() =>
            openDrilldown({
              title: "Order Attrition Breakdown",
              kind: "kpi",
              rows: [
                { label: "Canceled Orders", value: `${formatNumber(kpis.canceledOrders)} (${formatPct(kpis.cancelRate)})` },
                { label: "Unavailable Orders", value: formatNumber(base.unavailable_orders), note: "Stock/seller unavailability" },
              ],
            })
          }
        />

        <KpiCard
          title="Repeat Purchase Rate"
          rawValue={kpis.repeatRate}
          formattedValue={formatPct(kpis.repeatRate)}
          delta={null}
          deltaLabel="archive window"
          sparkline={[]}
          accent="gold"
          definition="In baseline view: % of unique customers placing >=2 orders. In filtered slice: % of orders originating from repeat customers."
          onDrilldown={() =>
            openDrilldown({
              title: "Repeat Purchase Diagnostics",
              kind: "kpi",
              rows: [
                { label: "Baseline Unique Repeat Rate", value: `${base.repeat_purchase_rate}% (${formatNumber(base.repeat_customers)} customers)` },
                { label: "Current Scope Repeat Metric", value: formatPct(kpis.repeatRate) },
                { label: "Limitation", value: "23.5-month window", note: "2018 cohorts have shorter observation tail" },
              ],
            })
          }
        />

        <KpiCard
          title="PoP GMV Growth"
          rawValue={kpis.gmvGrowth}
          formattedValue={kpis.gmvGrowth !== null && kpis.gmvGrowth !== undefined ? `${kpis.gmvGrowth > 0 ? "+" : ""}${kpis.gmvGrowth.toFixed(2)}%` : "N/A"}
          delta={kpis.ordersGrowth}
          deltaLabel="orders PoP"
          sparkline={sparkGmv}
          accent="rose"
          definition="Month-over-month GMV growth comparing the latest complete commercial month in scope against the prior month. Displays N/A when <2 months exist."
          onDrilldown={() =>
            openDrilldown({
              title: "Period-over-Period Growth Comparison",
              kind: "kpi",
              rows: [
                { label: "Comparison Window", value: kpis.popLabel },
                { label: "GMV Growth", value: kpis.gmvGrowth !== null && kpis.gmvGrowth !== undefined ? `${kpis.gmvGrowth}%` : "N/A" },
                { label: "Orders Growth", value: kpis.ordersGrowth !== null && kpis.ordersGrowth !== undefined ? `${kpis.ordersGrowth}%` : "N/A" },
                { label: "Disclosure", value: "Excludes Sep–Oct 2018", note: "Only 20 partial trailing orders" },
              ],
            })
          }
        />
      </div>

      {/* Main Executive Charts */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard
          className="xl:col-span-8"
          title="Marketplace Performance Timeline"
          subtitle="Monthly merchandise GMV, freight charges, and order volume (scroll or drag slider to zoom)"
          badge={<StatusBadge variant="gold">Interactive Zoom</StatusBadge>}
        >
          {computing ? (
            <SkeletonCard height="h-[340px]" />
          ) : (
            <EChartBox
              option={timelineOption}
              height={340}
              title="Marketplace Performance Timeline"
              ariaLabel="Monthly GMV, Freight, and Order Volume timeline across Olist archive"
            />
          )}
        </GlassCard>

        <GlassCard
          className="xl:col-span-4"
          title="Order Lifecycle Status"
          subtitle="Click any segment to cross-filter dashboard"
          badge={<StatusBadge variant="rose">Cross-Filter</StatusBadge>}
        >
          <EChartBox
            option={statusOption}
            height={340}
            title="Order Status Breakdown"
            ariaLabel="Order count breakdown across 8 Olist order statuses"
            onChartClick={(p) => {
              const name = (p as { name?: string })?.name;
              if (name) toggleFilterValue("statuses", name);
            }}
          />
        </GlassCard>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard
          title="Top Merchandise Categories"
          subtitle="Click a category bar to toggle global filter"
        >
          <EChartBox
            option={categoryOption}
            height={320}
            title="Top Categories by GMV"
            ariaLabel="Top 10 product categories ranked by merchandise value"
            onChartClick={(p) => {
              const idx = (p as { dataIndex?: number })?.dataIndex;
              if (idx !== undefined && categories[idx]) {
                toggleFilterValue("categories", categories[idx].slug);
              }
            }}
          />
        </GlassCard>

        <GlassCard
          title="Geographic GMV Concentration (Top States)"
          subtitle="Click a state bar to filter dashboard by UF"
          actions={
            <Link to="/geography" className="text-xs font-medium text-[var(--accent-rose)] hover:underline">
              Open 3D Brazil Map →
            </Link>
          }
        >
          <EChartBox
            option={stateOption}
            height={320}
            title="State GMV Distribution"
            ariaLabel="Top 12 Brazilian states by merchandise value"
            onChartClick={(p) => {
              const name = (p as { name?: string })?.name;
              if (name) toggleFilterValue("states", name);
            }}
          />
        </GlassCard>
      </div>

      {/* Dynamic Executive Summary & Risk Indicators */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <GlassCard
          className="lg:col-span-2"
          title="Automated Executive Synthesis"
          subtitle="Evidence-linked commercial, operational, and governance signals derived from active data"
          badge={<StatusBadge variant="gold">Calculated Insights</StatusBadge>}
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {bootstrap.insights.slice(0, 4).map((ins) => (
              <div
                key={ins.id}
                onClick={() =>
                  openDrilldown({
                    title: ins.title,
                    subtitle: ins.category,
                    kind: "insight",
                    metricDefinition: ins.supporting_metric,
                    rows: [
                      { label: "Observation", value: ins.observation },
                      { label: "Comparison", value: ins.comparison },
                      { label: "Business Implication", value: ins.implication },
                      { label: "Recommended Action", value: ins.recommended_action },
                      { label: "Limitation", value: ins.limitation },
                    ],
                  })
                }
                className="cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3.5 transition-colors hover:border-[var(--accent-rose)]/45"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <StatusBadge variant={ins.severity === "risk" ? "negative" : ins.severity === "opportunity" ? "positive" : "info"}>
                    {ins.category}
                  </StatusBadge>
                  <span className="text-[10px] font-mono text-ink-muted">{ins.id}</span>
                </div>
                <h4 className="text-xs font-semibold text-ink-primary">{ins.title}</h4>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-ink-muted">{ins.observation}</p>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard
          title="Executive Risk & Structural Indicators"
          subtitle="Key marketplace exposures & concentration benchmarks"
        >
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Top 20% Seller Concentration</span>
                <span className="font-bold text-[var(--accent-gold)]">
                  {base.seller_concentration.top20_pct_gmv_share}% of GMV
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#C9A45C] to-[#D88FA6]"
                  style={{ width: `${base.seller_concentration.top20_pct_gmv_share}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Late Delivery Exposure</span>
                <span className="font-bold text-[var(--status-negative)]">
                  {formatNumber(kpis.lateOrders)} orders ({formatPct(100 - (kpis.onTime ?? 100))})
                </span>
              </div>
              <p className="mt-1 text-[11px] text-ink-muted">
                Late deliveries sharply reduce 4–5★ rating odds; see Logistics & Predictive tabs.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Data Governance Health</span>
                <span className="font-bold text-[var(--status-positive)]">
                  {bootstrap.governance.health_score}% Pass Rate
                </span>
              </div>
              <p className="mt-1 text-[11px] text-ink-muted">
                1,359 inverted carrier timestamps & 42 non-Brazil coordinates isolated cleanly.
              </p>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-2.5 text-[11px] text-ink-secondary">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--status-warning)]" />
              <span>Nov 2017 Black Friday peak drove 7,544 orders; Sep–Oct 2018 contain only 20 trailing rows.</span>
            </div>
          </div>
        </GlassCard>
      </div>

      <MethodNote title="Commercial Accounting Discipline">
        <span className="inline-flex items-center gap-1">
          <TrendingUp className="h-3 w-3 text-[var(--accent-gold)]" />
          Total Merchandise Value (GMV = R$ {formatNumber(base.total_gmv)}) sums <code>order_items.price</code> without
          freight or join duplication and does not represent Olist recognized net revenue or profit.
        </span>
      </MethodNote>
    </div>
  );
};
