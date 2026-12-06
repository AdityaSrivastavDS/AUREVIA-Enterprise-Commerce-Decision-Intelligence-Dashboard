import React, { Suspense, lazy, useEffect, useState } from "react";
import * as echarts from "echarts";
import type { EChartsOption } from "echarts";
import { Box, Layers, MapPin } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard, StatusBadge } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadBrazilGeoJson, loadGeoSummary } from "@/services/dataService";
import { useDashboardStore } from "@/store/useDashboardStore";
import type { GeoMetricKey } from "@/components/three/BrazilMap3D";
import { formatBRL, formatNumber, formatPct } from "@/utils/formatters";

const BrazilMap3D = lazy(() => import("@/components/three/BrazilMap3D"));

function supportsWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext && (canvas.getContext("webgl2") || canvas.getContext("webgl")));
  } catch {
    return false;
  }
}

export const GeographicIntelligencePage: React.FC = () => {
  const { data: geoData, loading: loadingGeo, error: geoErr } = useLazyAsset(loadGeoSummary);
  const { data: geojson, loading: loadingShape, error: shapeErr } = useLazyAsset(loadBrazilGeoJson);

  const theme = useDashboardStore((s) => s.theme);
  const reducedMotion = useDashboardStore((s) => s.reducedMotion);
  const filters = useDashboardStore((s) => s.filters);
  const toggleFilterValue = useDashboardStore((s) => s.toggleFilterValue);

  const [metric, setMetric] = useState<GeoMetricKey>("gmv");
  const [showFlows, setShowFlows] = useState(true);
  const [viewMode, setViewMode] = useState<"3d" | "2d">(() => (supportsWebGL() ? "3d" : "2d"));
  const [mapRegistered, setMapRegistered] = useState(false);

  const selectedState = filters.states.length === 1 ? filters.states[0] : null;

  useEffect(() => {
    if (!geojson || mapRegistered) return;
    // Register map using uf as feature name for clean 2D choropleth matching
    const patched: GeoJSON.FeatureCollection = {
      ...geojson,
      features: geojson.features.map((f) => ({
        ...f,
        properties: { ...f.properties, name: f.properties?.uf },
      })),
    };
    echarts.registerMap("brazil_uf", patched as unknown as Parameters<typeof echarts.registerMap>[1]);
    setMapRegistered(true);
  }, [geojson, mapRegistered]);

  if (loadingGeo || loadingShape) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <SkeletonCard height="h-[500px]" />
      </div>
    );
  }
  if (geoErr || shapeErr || !geoData || !geojson) {
    return <DataErrorPanel message={geoErr || shapeErr || "Missing geographic assets"} />;
  }

  const metricLabels: Record<GeoMetricKey, string> = {
    gmv: "Merchandise GMV (BRL)",
    orders: "Order Volume",
    sellers: "Active Sellers",
    late_pct: "Late Delivery Rate %",
    avg_delivery_days: "Avg Delivery Days",
  };

  const maxVal = Math.max(...geoData.states.map((s) => Number(s[metric] ?? 0)), 1);

  const map2dOption: EChartsOption = {
    tooltip: {
      trigger: "item",
      formatter: (p: unknown) => {
        const uf = (p as { name: string }).name;
        const st = geoData.states.find((x) => x.state === uf);
        if (!st) return uf;
        return `<strong>${st.name} (${st.state})</strong><br/>GMV: ${formatBRL(st.gmv)}<br/>Orders: ${formatNumber(st.orders)}<br/>Sellers: ${st.sellers}<br/>Late Rate: ${st.late_pct}%`;
      },
    },
    visualMap: {
      min: 0,
      max: maxVal,
      left: 14,
      bottom: 14,
      text: ["High", "Low"],
      inRange: {
        color:
          metric === "late_pct" || metric === "avg_delivery_days"
            ? ["#1F1A24", "#D88FA6", "#FB7185"]
            : ["#1F1A24", "#C9A45C", "#E8D2A0"],
      },
      textStyle: { fontSize: 10 },
    },
    series: [
      {
        name: metricLabels[metric],
        type: "map",
        map: "brazil_uf",
        roam: true,
        emphasis: { label: { show: true, color: "#F8F5F0" } },
        data: geoData.states.map((s) => ({ name: s.state, value: Number(s[metric] ?? 0) })),
      },
    ],
  };

  const activeDetail = selectedState ? geoData.states.find((s) => s.state === selectedState) : geoData.states[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Spatial & Corridor Intelligence"
        title="Geographic Intelligence — Brazil 3D & 2D Explorer"
        description="Interactive extruded Three.js map of all 27 Brazilian federative units with animated origin-to-destination commercial arcs and lightweight 2D choropleth fallback."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("3d")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                  viewMode === "3d" ? "bg-[var(--accent-gold)]/20 text-ink-primary" : "text-ink-muted"
                }`}
              >
                <Box className="h-3.5 w-3.5" /> 3D View
              </button>
              <button
                type="button"
                onClick={() => setViewMode("2d")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                  viewMode === "2d" ? "bg-[var(--accent-rose)]/20 text-ink-primary" : "text-ink-muted"
                }`}
              >
                <Layers className="h-3.5 w-3.5" /> 2D Fallback
              </button>
            </div>

            {viewMode === "3d" && (
              <button
                type="button"
                onClick={() => setShowFlows((v) => !v)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium ${
                  showFlows
                    ? "border-[var(--accent-rose)]/45 bg-[var(--accent-rose)]/15 text-ink-primary"
                    : "border-[var(--border-subtle)] text-ink-muted"
                }`}
              >
                {showFlows ? "Arcs: On" : "Arcs: Off"}
              </button>
            )}
          </div>
        }
      />

      {/* Metric switcher */}
      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(metricLabels) as GeoMetricKey[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMetric(m)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
              metric === m
                ? "border-[var(--accent-gold)] bg-[var(--accent-gold)]/18 text-ink-primary"
                : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
            }`}
          >
            {metricLabels[m]}
          </button>
        ))}
      </div>

      {/* Main Map + Inspector */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-8">
          {viewMode === "3d" ? (
            <Suspense fallback={<SkeletonCard height="h-[500px]" />}>
              <BrazilMap3D
                geojson={geojson}
                geoData={geoData}
                metric={metric}
                selectedState={selectedState}
                onSelectState={(uf) => toggleFilterValue("states", uf)}
                showFlows={showFlows}
                reducedMotion={reducedMotion}
                theme={theme}
              />
            </Suspense>
          ) : (
            <GlassCard title={`Brazil 2D Choropleth — ${metricLabels[metric]}`} subtitle="Click any state to toggle global filter">
              {mapRegistered ? (
                <EChartBox
                  option={map2dOption}
                  height={440}
                  title="Brazil 2D State Choropleth"
                  ariaLabel="2D choropleth map of Brazil showing state-level commercial or logistics metrics"
                  onChartClick={(p) => {
                    const name = (p as { name?: string })?.name;
                    if (name) toggleFilterValue("states", name);
                  }}
                />
              ) : (
                <SkeletonCard height="h-[440px]" />
              )}
            </GlassCard>
          )}
        </div>

        {/* Selected State & Top Cities Inspector */}
        <div className="space-y-4 xl:col-span-4">
          {activeDetail && (
            <GlassCard
              title={`${activeDetail.name} (${activeDetail.state})`}
              subtitle={`${activeDetail.region} Region · ${selectedState ? "Filtered State" : "Leading Market Benchmark"}`}
              badge={<StatusBadge variant="gold">{formatNumber(activeDetail.orders)} orders</StatusBadge>}
            >
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                  <dt className="text-ink-muted">Merchandise GMV</dt>
                  <dd className="mt-0.5 tabular-nums font-bold text-[var(--accent-gold)]">{formatBRL(activeDetail.gmv, true)}</dd>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                  <dt className="text-ink-muted">Active Sellers</dt>
                  <dd className="mt-0.5 tabular-nums font-bold text-ink-primary">{formatNumber(activeDetail.sellers)}</dd>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                  <dt className="text-ink-muted">Avg Delivery Time</dt>
                  <dd className="mt-0.5 tabular-nums font-bold text-ink-primary">{activeDetail.avg_delivery_days} days</dd>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                  <dt className="text-ink-muted">Late SLA Rate</dt>
                  <dd className="mt-0.5 tabular-nums font-bold text-[var(--accent-rose)]">{formatPct(activeDetail.late_pct)}</dd>
                </div>
              </dl>
            </GlassCard>
          )}

          <GlassCard title="Top Seller → Customer Corridors" subtitle="Aggregated interstate origin-destination volume">
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1 text-xs">
              {geoData.flows.slice(0, 15).map((f, idx) => (
                <div key={idx} className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] px-3 py-2">
                  <div>
                    <span className="font-semibold text-[var(--accent-gold)]">{f.origin}</span>
                    <span className="mx-1.5 text-ink-muted">→</span>
                    <span className="font-semibold text-[var(--accent-rose)]">{f.destination}</span>
                    <div className="text-[10px] text-ink-muted">
                      Avg {f.avg_delivery_days}d · Late {f.late_pct}%
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="font-semibold text-ink-primary">{formatNumber(f.orders)} orders</div>
                    <div className="text-[10px] text-ink-muted">{formatBRL(f.gmv, true)}</div>
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      </div>

      {/* Top Cities Table */}
      <GlassCard title="Major Brazilian Commercial Cities (Top 30)" subtitle="Aggregated at deduplicated ZIP-prefix median coordinates">
        <div className="max-h-72 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--bg-elevated)]">
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-ink-muted">
                <th className="py-2 pr-3">City</th>
                <th className="py-2 pr-3">State</th>
                <th className="py-2 pr-3 text-right">Orders</th>
                <th className="py-2 pr-3 text-right">GMV</th>
                <th className="py-2 pr-3 text-right">Avg Freight</th>
                <th className="py-2 pr-3 text-right">Delivery Days</th>
                <th className="py-2 text-right">Late %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {geoData.top_cities.slice(0, 30).map((c, idx) => (
                <tr key={idx} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-3 font-medium text-ink-primary">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3 w-3 text-[var(--accent-rose)]" />
                      {c.city}
                    </span>
                  </td>
                  <td className="py-2 pr-3">{c.state}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(c.orders)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-[var(--accent-gold)]">{formatBRL(c.gmv)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatBRL(c.avg_freight)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{c.avg_delivery_days}d</td>
                  <td className="py-2 text-right tabular-nums">{formatPct(c.late_pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <MethodNote title="Spatial Integrity & Flow Attribution">
        {geoData.note} Map polygons use official public-domain IBGE Brazilian federative unit boundaries (27 UFs); raw
        geolocation points (1,000,163 rows) are compressed offline into 19,015 bounded median ZIP centroids after removing
        42 out-of-Brazil geocoding outliers.
      </MethodNote>
    </div>
  );
};
