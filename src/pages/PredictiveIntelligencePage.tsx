import React, { useState } from "react";
import type { EChartsOption } from "echarts";
import { Activity, AlertOctagon, CheckCircle2 } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard, StatusBadge } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadMlPredictions } from "@/services/dataService";
import { formatNumber, formatPct } from "@/utils/formatters";

export const PredictiveIntelligencePage: React.FC = () => {
  const { data, loading, error } = useLazyAsset(loadMlPredictions);
  const [activeTab, setActiveTab] = useState<"delay" | "dissat" | "forecast" | "anomaly">("delay");

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <SkeletonCard height="h-96" />
      </div>
    );
  }
  if (error || !data) return <DataErrorPanel message={error || "Missing ML evaluation dataset"} />;

  const delay = data.delay_risk_model;
  const hgb = delay.models.HistGradientBoosting;
  const lr = delay.models.LogisticRegression;
  const heur = delay.models.InterstateHeuristicBaseline;
  const maj = delay.models.MajorityRateBaseline;

  const delayImportanceOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    grid: { left: 165, right: 24, top: 18, bottom: 32 },
    xAxis: { type: "value", name: "ROC-AUC Drop" },
    yAxis: {
      type: "category",
      inverse: true,
      data: delay.feature_importance.slice(0, 10).map((f) => f.feature),
      axisLabel: { fontSize: 11 },
    },
    series: [
      {
        name: "Permutation Importance",
        type: "bar",
        data: delay.feature_importance.slice(0, 10).map((f) => f.auc_drop),
        itemStyle: { color: "#C9A45C", borderRadius: [0, 4, 4, 0] },
      },
    ],
  };

  const calibrationOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    grid: { left: 52, right: 20, top: 24, bottom: 40 },
    xAxis: { type: "value", name: "Predicted Prob", min: 0, max: 0.5 },
    yAxis: { type: "value", name: "Observed Late Rate", min: 0, max: 0.5 },
    series: [
      {
        name: "Ideal Calibration",
        type: "line",
        data: [[0, 0], [0.5, 0.5]],
        lineStyle: { type: "dashed", color: "#A1A1AA" },
        symbol: "none",
      },
      {
        name: "HistGradientBoosting",
        type: "line",
        smooth: true,
        data: (hgb.calibration || []).map((c) => [c.predicted_prob, c.observed_rate]),
        lineStyle: { color: "#D88FA6", width: 2.5 },
        itemStyle: { color: "#D88FA6" },
      },
    ],
  };

  const forecastOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    grid: { left: 52, right: 20, top: 36, bottom: 44 },
    xAxis: { type: "category", data: data.volume_forecaster.test_series.map((d) => d.day) },
    yAxis: { type: "value", name: "Daily Orders" },
    series: [
      {
        name: "Actual Daily Orders",
        type: "line",
        data: data.volume_forecaster.test_series.map((d) => d.actual),
        lineStyle: { color: "#F8F5F0", width: 2 },
        itemStyle: { color: "#F8F5F0" },
      },
      {
        name: "Ridge Calendar+Lag Forecast",
        type: "line",
        smooth: true,
        data: data.volume_forecaster.test_series.map((d) => d.ridge_pred),
        lineStyle: { color: "#C9A45C", width: 2.2 },
        itemStyle: { color: "#C9A45C" },
      },
      {
        name: "7-Day Seasonal Naive Baseline",
        type: "line",
        data: data.volume_forecaster.test_series.map((d) => d.naive7_pred),
        lineStyle: { color: "#D88FA6", width: 1.4, type: "dashed" },
        itemStyle: { color: "#D88FA6" },
      },
    ],
  };

  const dissat = data.dissatisfaction_model;
  const dissatCompareOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    legend: { top: 0 },
    grid: { left: 50, right: 20, top: 34, bottom: 32 },
    xAxis: { type: "category", data: ["ROC-AUC", "PR-AUC", "F1 Score", "Precision", "Recall"] },
    yAxis: { type: "value", max: 1 },
    series: [
      {
        name: "Checkout-Only (Pre-Delivery)",
        type: "bar",
        data: [
          dissat.pre_delivery_only.roc_auc,
          dissat.pre_delivery_only.pr_auc,
          dissat.pre_delivery_only.f1,
          dissat.pre_delivery_only.precision,
          dissat.pre_delivery_only.recall,
        ],
        itemStyle: { color: "#60A5FA" },
      },
      {
        name: "Post-Delivery Operational",
        type: "bar",
        data: [
          dissat.post_delivery_operational.roc_auc,
          dissat.post_delivery_operational.pr_auc,
          dissat.post_delivery_operational.f1,
          dissat.post_delivery_operational.precision,
          dissat.post_delivery_operational.recall,
        ],
        itemStyle: { color: "#C9A45C" },
      },
    ],
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Offline Machine Learning Suite"
        title="Predictive Intelligence & Model Evaluation"
        description="Chronologically validated models trained offline with strict baseline comparisons, zero target leakage, calibration checks, and transparent performance disclosures."
        actions={
          <StatusBadge variant="gold">
            <Activity className="h-3 w-3" /> Chronological Splits Only
          </StatusBadge>
        }
      />

      {/* Model Switcher */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["delay", "1. Delivery Delay Risk"],
            ["dissat", "2. Dissatisfaction Risk"],
            ["forecast", "3. Order Volume Forecaster"],
            ["anomaly", "4. Seller Anomaly Detection"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
              activeTab === id
                ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/20 text-ink-primary"
                : "border-[var(--border-subtle)] text-ink-muted hover:text-ink-primary"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === "delay" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">HGB Test ROC-AUC</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-gold)]">{hgb.roc_auc}</div>
              <div className="mt-1 text-[11px] text-ink-muted">vs {heur.roc_auc} heuristic / 0.50 majority</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">PR-AUC (Late Base {formatPct(hgb.positive_rate * 100, 1)})</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">{hgb.pr_auc}</div>
              <div className="mt-1 text-[11px] text-ink-muted">vs {maj.pr_auc} naive base rate</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">Brier Calibration Score</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--status-positive)]">{hgb.brier_score}</div>
              <div className="mt-1 text-[11px] text-ink-muted">Lower is better vs {maj.brier_score} baseline</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">Chronological Split</div>
              <div className="mt-1 tabular-nums text-lg font-bold text-[var(--accent-rose)]">n={formatNumber(hgb.n_test)} test</div>
              <div className="mt-1 text-[11px] text-ink-muted">{delay.test_period}</div>
            </GlassCard>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <GlassCard title="Permutation Feature Importance (Test Set)" subtitle="Pre-dispatch features only (no target leakage)">
              <EChartBox option={delayImportanceOption} height={310} title="Delay Risk Feature Importance" ariaLabel="Horizontal bar chart of ROC-AUC permutation importance for delivery delay model" />
            </GlassCard>
            <GlassCard title="Probability Calibration & Model Comparison" subtitle="Observed late rate across predicted probability quantiles">
              <EChartBox option={calibrationOption} height={310} title="Delay Probability Calibration" ariaLabel="Calibration curve comparing predicted delay probability against observed late rate" />
            </GlassCard>
          </div>

          <GlassCard title="Benchmark Comparison & State-Slice Evaluation" subtitle="May–Aug 2018 out-of-time test evaluation">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-ink-muted">
                    <th className="py-2">Model</th>
                    <th className="py-2 text-right">ROC-AUC</th>
                    <th className="py-2 text-right">PR-AUC</th>
                    <th className="py-2 text-right">Brier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr><td className="py-2 font-semibold text-[var(--accent-gold)]">HistGradientBoosting</td><td className="py-2 text-right tabular-nums">{hgb.roc_auc}</td><td className="py-2 text-right tabular-nums">{hgb.pr_auc}</td><td className="py-2 text-right tabular-nums">{hgb.brier_score}</td></tr>
                  <tr><td className="py-2">LogisticRegression (Balanced)</td><td className="py-2 text-right tabular-nums">{lr.roc_auc}</td><td className="py-2 text-right tabular-nums">{lr.pr_auc}</td><td className="py-2 text-right tabular-nums">{lr.brier_score}</td></tr>
                  <tr><td className="py-2 text-ink-muted">Interstate Heuristic Baseline</td><td className="py-2 text-right tabular-nums">{heur.roc_auc}</td><td className="py-2 text-right tabular-nums">{heur.pr_auc}</td><td className="py-2 text-right tabular-nums">{heur.brier_score}</td></tr>
                  <tr><td className="py-2 text-ink-muted">Majority Class Baseline</td><td className="py-2 text-right tabular-nums">0.5000</td><td className="py-2 text-right tabular-nums">{maj.pr_auc}</td><td className="py-2 text-right tabular-nums">{maj.brier_score}</td></tr>
                </tbody>
              </table>

              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-ink-muted">
                    <th className="py-2">State Slice</th>
                    <th className="py-2 text-right">Test N</th>
                    <th className="py-2 text-right">Actual Late %</th>
                    <th className="py-2 text-right">ROC-AUC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {delay.state_slices.map((s) => (
                    <tr key={s.state}>
                      <td className="py-1.5 font-semibold">{s.state}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatNumber(s.n)}</td>
                      <td className="py-1.5 text-right tabular-nums">{s.actual_late_pct}%</td>
                      <td className="py-1.5 text-right tabular-nums text-[var(--accent-gold)]">{s.roc_auc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>

          <GlassCard title="Sample Out-of-Time Test Predictions" subtitle="Actual historical test-set orders scored by HistGradientBoosting">
            <div className="max-h-72 overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-[var(--bg-elevated)]">
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-ink-muted">
                    <th className="py-2 pr-3">Order Ref</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Corridor</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3 text-right">Est Window</th>
                    <th className="py-2 pr-3 text-right">Pred Delay Prob</th>
                    <th className="py-2 text-right">Actual Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {delay.sample_predictions.slice(0, 30).map((sp) => (
                    <tr key={sp.order_id}>
                      <td className="py-1.5 pr-3 font-mono text-[11px]">{sp.order_id.slice(0, 10)}…</td>
                      <td className="py-1.5 pr-3 tabular-nums">{sp.purchase_date}</td>
                      <td className="py-1.5 pr-3">{sp.origin_state} → {sp.dest_state} ({sp.distance_km}km)</td>
                      <td className="py-1.5 pr-3 text-ink-muted">{sp.category}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{sp.estimated_window_days}d</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums font-semibold text-[var(--accent-gold)]">
                        {(sp.predicted_late_prob * 100).toFixed(1)}%
                      </td>
                      <td className="py-1.5 text-right">
                        <StatusBadge variant={sp.actual_late ? "negative" : "positive"}>
                          {sp.actual_late ? "Late" : "On Time"}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>

          <MethodNote title="Pre-Dispatch Predictability Disclosure">{delay.limitations}</MethodNote>
        </div>
      )}

      {activeTab === "dissat" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <GlassCard title="Pre-Delivery vs Post-Delivery Dissatisfaction Lift" subtitle={dissat.finding}>
              <EChartBox option={dissatCompareOption} height={320} title="Dissatisfaction Risk Model Comparison" ariaLabel="Bar chart comparing checkout-only versus post-delivery dissatisfaction prediction metrics" />
            </GlassCard>

            <GlassCard title="Top Drivers of 1–2 Star Reviews" subtitle="Permutation ROC-AUC drop on chronological test set">
              <div className="space-y-2 text-xs">
                {dissat.feature_importance.map((fi) => (
                  <div key={fi.feature} className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] px-3 py-2">
                    <span className="font-mono text-ink-primary">{fi.feature}</span>
                    <span className="tabular-nums font-semibold text-[var(--accent-gold)]">+{fi.auc_drop.toFixed(4)} AUC</span>
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>
          <MethodNote title="Prediction Timing Disclosure">
            Checkout-only features achieve ROC-AUC {dissat.pre_delivery_only.roc_auc} (modest lift), whereas knowing
            actual transit duration and delivery delay raises ROC-AUC to {dissat.post_delivery_operational.roc_auc}.
            Unobserved product defects and seller communication explain the remaining variance.
          </MethodNote>
        </div>
      )}

      {activeTab === "forecast" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">Ridge Test MAE</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-gold)]">
                {data.volume_forecaster.metrics.RidgeCalendarLag.mae} orders/d
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">
                vs {data.volume_forecaster.metrics.SeasonalNaive7Day.mae} 7-day naive baseline
              </div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">Ridge Test RMSE</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">
                {data.volume_forecaster.metrics.RidgeCalendarLag.rmse}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">vs {data.volume_forecaster.metrics.SeasonalNaive7Day.rmse} naive</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">Test MAPE</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-rose)]">
                {data.volume_forecaster.metrics.RidgeCalendarLag.mape_pct}%
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">{data.volume_forecaster.test_period}</div>
            </GlassCard>
            <GlassCard className="p-4">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted">Explained Variance (R²)</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--status-positive)]">
                {data.volume_forecaster.metrics.RidgeCalendarLag.r2}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">vs {data.volume_forecaster.metrics.SeasonalNaive7Day.r2} naive</div>
            </GlassCard>
          </div>

          <GlassCard title="Historical Holdout Daily Order Forecast (Jun–Aug 2018)" subtitle="90-day out-of-time backtest (historical evaluation only, not live Olist projection)">
            <EChartBox option={forecastOption} height={360} title="Historical Order Forecast" ariaLabel="Line chart comparing actual daily order volume against Ridge regression forecast and 7-day naive baseline" />
          </GlassCard>
        </div>
      )}

      {activeTab === "anomaly" && (
        <div className="space-y-5">
          <GlassCard
            title={`Seller Operational Anomaly Detection (${data.seller_anomaly_detection.anomaly_count} flagged of ${data.seller_anomaly_detection.evaluated_sellers})`}
            subtitle={`Unsupervised Isolation Forest on standardized late rate, low-review rate, cancel rate, handover hours, and freight ratio (${data.seller_anomaly_detection.eligibility})`}
          >
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-[var(--bg-elevated)]">
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-ink-muted">
                    <th className="py-2 pr-3">Seller</th>
                    <th className="py-2 pr-3">Location</th>
                    <th className="py-2 pr-3 text-right">Orders</th>
                    <th className="py-2 pr-3 text-right">Late %</th>
                    <th className="py-2 pr-3 text-right">1–2★ %</th>
                    <th className="py-2 pr-3 text-right">Cancel %</th>
                    <th className="py-2 pr-3 text-right">Handover</th>
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.seller_anomaly_detection.sellers.map((s) => (
                    <tr key={s.seller_id} className="hover:bg-white/[0.03]">
                      <td className="py-2 pr-3 font-mono font-semibold text-ink-primary">{s.short_id}</td>
                      <td className="py-2 pr-3 text-ink-muted">{s.city}, {s.state}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{s.orders}</td>
                      <td className="py-2 pr-3 text-right tabular-nums font-semibold text-[var(--status-negative)]">{s.late_pct}%</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{s.low_review_pct}%</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{s.cancel_pct}%</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{s.avg_handover_hrs}h</td>
                      <td className="py-2 text-right">
                        {s.is_anomaly ? (
                          <StatusBadge variant="negative"><AlertOctagon className="h-3 w-3" /> Outlier ({s.anomaly_score})</StatusBadge>
                        ) : (
                          <StatusBadge variant="neutral"><CheckCircle2 className="h-3 w-3" /> Watch ({s.anomaly_score})</StatusBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      <MethodNote title="Machine Learning Rigor">
        {data.methodology_notes.join(" ")}
      </MethodNote>
    </div>
  );
};
