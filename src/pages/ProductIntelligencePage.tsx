import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Download } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard, StatusBadge } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadProductsSummary } from "@/services/dataService";
import { useDashboardStore } from "@/store/useDashboardStore";
import { downloadCSV, formatBRL, formatNumber, formatPct, formatRating } from "@/utils/formatters";

export const ProductIntelligencePage: React.FC = () => {
  const { data, loading, error } = useLazyAsset(loadProductsSummary);
  const filters = useDashboardStore((s) => s.filters);
  const toggleFilterValue = useDashboardStore((s) => s.toggleFilterValue);
  const [productTab, setProductTab] = useState<"top" | "challenged">("top");
  const [searchCat, setSearchCat] = useState("");

  const filteredCats = useMemo(() => {
    if (!data) return [];
    return data.categories.filter((c) => {
      if (filters.categories.length > 0 && !filters.categories.includes(c.slug)) return false;
      if (searchCat.trim() && !c.name.toLowerCase().includes(searchCat.toLowerCase())) return false;
      return true;
    });
  }, [data, filters.categories, searchCat]);

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <SkeletonCard height="h-96" />
      </div>
    );
  }
  if (error || !data) return <DataErrorPanel message={error || "Missing products summary dataset"} />;

  const matrixCats = data.categories.filter((c) => c.orders >= 50);

  const opportunityMatrixOption: EChartsOption = {
    tooltip: {
      trigger: "item",
      formatter: (p: unknown) => {
        const d = (p as { data: { name: string; value: [number, number, number, number] } }).data;
        return `<strong>${d.name}</strong><br/>Avg Price: ${formatBRL(d.value[0])}<br/>Avg Review: ${d.value[1].toFixed(2)}★<br/>GMV: ${formatBRL(d.value[2])}<br/>On-Time Rate: ${d.value[3].toFixed(1)}%`;
      },
    },
    grid: { left: 52, right: 24, top: 28, bottom: 44 },
    xAxis: { type: "log", name: "Avg Unit Price (R$)", nameLocation: "middle", nameGap: 26 },
    yAxis: { type: "value", name: "Avg Review Score", min: 3.3, max: 4.7 },
    series: [
      {
        type: "scatter",
        symbolSize: (val: number[]) => Math.max(10, Math.min(46, Math.sqrt(val[2] / 2200))),
        data: matrixCats.map((c) => ({
          name: c.name,
          slug: c.slug,
          value: [Math.max(10, c.avg_price), c.avg_review, c.gmv, c.on_time_pct],
          itemStyle: {
            color: c.avg_review < 3.95 ? "#FB7185" : c.gmv > 500_000 ? "#C9A45C" : "#D88FA6",
            opacity: 0.85,
          },
        })),
      },
    ],
  };

  const freightWeightOption: EChartsOption = {
    tooltip: {
      trigger: "item",
      formatter: (p: unknown) => {
        const d = (p as { data: { name: string; value: [number, number, number] } }).data;
        return `<strong>${d.name}</strong><br/>Avg Weight: ${formatNumber(d.value[0])}g<br/>Freight/Price Ratio: ${d.value[1].toFixed(1)}%<br/>Orders: ${formatNumber(d.value[2])}`;
      },
    },
    grid: { left: 54, right: 24, top: 24, bottom: 44 },
    xAxis: { type: "log", name: "Avg Product Weight (g)", nameLocation: "middle", nameGap: 26 },
    yAxis: { type: "value", name: "Freight / GMV %", axisLabel: { formatter: "{value}%" } },
    series: [
      {
        type: "scatter",
        symbolSize: (val: number[]) => Math.max(8, Math.min(38, Math.sqrt(val[2] / 12))),
        data: matrixCats
          .filter((c) => c.avg_weight_g > 0)
          .map((c) => ({
            name: c.name,
            value: [c.avg_weight_g, c.freight_ratio_pct, c.orders],
            itemStyle: { color: c.freight_ratio_pct > 25 ? "#F59E0B" : "#60A5FA", opacity: 0.82 },
          })),
      },
    ],
  };

  const productList = productTab === "top" ? data.top_products : data.challenged_products;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Merchandising & Assortment"
        title="Product & Category Intelligence"
        description="Dimensional evaluation of 74 marketplace categories and 32,951 SKUs across commercial contribution, freight sensitivity, delivery reliability, and satisfaction."
        actions={
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                "aurevia-category-performance.csv",
                ["Category", "Orders", "Items", "GMV_BRL", "Avg_Price", "Freight_Ratio_Pct", "Avg_Review", "On_Time_Pct", "Avg_Weight_g"],
                filteredCats.map((c) => [
                  c.name,
                  c.orders,
                  c.items,
                  c.gmv,
                  c.avg_price,
                  c.freight_ratio_pct,
                  c.avg_review,
                  c.on_time_pct,
                  c.avg_weight_g,
                ]),
                { title: "Product & Category Intelligence Scorecard", filters }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            Export Categories CSV
          </button>
        }
      />

      {/* Opportunity Matrix + Freight Sensitivity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard
          title="Category Opportunity Matrix (Price vs Review Score)"
          subtitle="Bubble size = GMV; Rose/Red highlights categories with <3.95★ satisfaction (click bubble to filter)"
          badge={<StatusBadge variant="gold">Min 50 Orders</StatusBadge>}
        >
          <EChartBox
            option={opportunityMatrixOption}
            height={340}
            title="Category Opportunity Matrix"
            ariaLabel="Scatter plot of category average unit price vs average review score sized by GMV"
            onChartClick={(p) => {
              const slug = (p as { data?: { slug?: string } })?.data?.slug;
              if (slug) toggleFilterValue("categories", slug);
            }}
          />
        </GlassCard>

        <GlassCard
          title="Physical Weight vs Freight-to-GMV Sensitivity"
          subtitle="Heavy categories (Furniture, Appliances) incur disproportionate freight ratios (>25%)"
        >
          <EChartBox
            option={freightWeightOption}
            height={340}
            title="Freight Weight Sensitivity"
            ariaLabel="Scatter plot of category average weight in grams versus freight-to-GMV percentage"
          />
        </GlassCard>
      </div>

      {/* Category Scorecard Table + Cross-Category Affinities */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard
          className="xl:col-span-8"
          title="Full Category Scorecard"
          subtitle="Click a category row to toggle global dashboard filtering"
          actions={
            <input
              type="search"
              placeholder="Filter category..."
              value={searchCat}
              onChange={(e) => setSearchCat(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-ink-primary"
            />
          }
        >
          <div className="max-h-96 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bg-elevated)]">
                <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-ink-muted">
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3 text-right">GMV</th>
                  <th className="py-2 pr-3 text-right">Items</th>
                  <th className="py-2 pr-3 text-right">Avg Price</th>
                  <th className="py-2 pr-3 text-right">Freight %</th>
                  <th className="py-2 pr-3 text-right">Review</th>
                  <th className="py-2 pr-3 text-right">On-Time</th>
                  <th className="py-2 text-right">YoY (8m)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredCats.map((c) => (
                  <tr
                    key={c.slug}
                    onClick={() => toggleFilterValue("categories", c.slug)}
                    className="cursor-pointer hover:bg-white/[0.04]"
                  >
                    <td className="py-2 pr-3 font-medium text-ink-primary">{c.name}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[var(--accent-gold)]">{formatBRL(c.gmv, true)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(c.items)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatBRL(c.avg_price)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatPct(c.freight_ratio_pct, 1)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatRating(c.avg_review)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatPct(c.on_time_pct, 1)}</td>
                    <td className="py-2 text-right tabular-nums">
                      {c.yoy_growth_pct !== null && c.yoy_growth_pct !== undefined
                        ? `${c.yoy_growth_pct > 0 ? "+" : ""}${c.yoy_growth_pct.toFixed(1)}%`
                        : "N/A"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>

        <GlassCard
          className="xl:col-span-4"
          title="Cross-Category Basket Affinities"
          subtitle="Top category pairs co-occurring in multi-item orders"
        >
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1 text-xs">
            {data.cross_category_pairs.map((pair, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-ink-primary">{pair.category_a}</div>
                  <div className="truncate text-[11px] text-ink-muted">+ {pair.category_b}</div>
                </div>
                <StatusBadge variant="rose" withIcon={false}>
                  {pair.co_orders} orders
                </StatusBadge>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Top vs Challenged SKUs */}
      <GlassCard
        title="Product SKU Performance Benchmarks"
        subtitle="Compare highest-GMV SKUs against high-volume products exhibiting low satisfaction (min 10 units)"
        actions={
          <div className="flex rounded-xl border border-[var(--border-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setProductTab("top")}
              className={`rounded-lg px-3 py-1 font-medium ${productTab === "top" ? "bg-[var(--accent-gold)]/20 text-ink-primary" : "text-ink-muted"}`}
            >
              Top GMV Products
            </button>
            <button
              type="button"
              onClick={() => setProductTab("challenged")}
              className={`rounded-lg px-3 py-1 font-medium ${productTab === "challenged" ? "bg-[var(--accent-rose)]/20 text-ink-primary" : "text-ink-muted"}`}
            >
              Low-Rated High-Volume
            </button>
          </div>
        }
      >
        <div className="max-h-80 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--bg-elevated)]">
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-ink-muted">
                <th className="py-2 pr-3">Product SKU</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3 text-right">Units</th>
                <th className="py-2 pr-3 text-right">GMV</th>
                <th className="py-2 pr-3 text-right">Avg Price</th>
                <th className="py-2 pr-3 text-right">Avg Review</th>
                <th className="py-2 text-right">On-Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {productList.slice(0, 40).map((p) => (
                <tr key={p.product_id} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-3 font-mono text-[11px] text-ink-primary">{p.short_id}</td>
                  <td className="py-2 pr-3 text-ink-secondary">{p.category}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{p.units}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-[var(--accent-gold)]">{formatBRL(p.gmv)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatBRL(p.avg_price)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatRating(p.avg_review)}</td>
                  <td className="py-2 text-right tabular-nums">{formatPct(p.on_time_pct, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <MethodNote title="Assortment & Inventory Scope">
        610 catalog products lack source category labels and are grouped as <code>Uncategorized</code>; two
        untranslated Portuguese categories are mapped explicitly. Because Olist does not disclose warehouse stock or SKU
        inventory snapshots, AUREVIA does not infer inventory availability.
      </MethodNote>
    </div>
  );
};
