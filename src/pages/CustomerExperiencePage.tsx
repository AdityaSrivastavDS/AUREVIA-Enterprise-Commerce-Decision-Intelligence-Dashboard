import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { MessageSquareQuote, Star } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard, StatusBadge } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadReviewsNlp } from "@/services/dataService";
import { formatNumber, formatPct } from "@/utils/formatters";

export const CustomerExperiencePage: React.FC = () => {
  const { data, loading, error } = useLazyAsset(loadReviewsNlp);
  const [selectedTheme, setSelectedTheme] = useState<string>("All");

  const filteredExcerpts = useMemo(() => {
    if (!data) return [];
    return data.sample_excerpts.filter((ex) => selectedTheme === "All" || ex.theme === selectedTheme);
  }, [data, selectedTheme]);

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <SkeletonCard height="h-80" />
      </div>
    );
  }
  if (error || !data) return <DataErrorPanel message={error || "Missing review NLP dataset"} />;

  const totalReviews = data.score_distribution.reduce((acc, r) => acc + r.total, 0);
  const posReviews = data.score_distribution.filter((r) => r.score >= 4).reduce((acc, r) => acc + r.total, 0);
  const negReviews = data.score_distribution.filter((r) => r.score <= 2).reduce((acc, r) => acc + r.total, 0);

  const scoreDistOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    grid: { left: 54, right: 20, top: 34, bottom: 32 },
    xAxis: { type: "category", data: data.score_distribution.map((r) => `${r.score} ★`) },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => formatNumber(v, true) } },
    series: [
      {
        name: "With Text Comment",
        type: "bar",
        stack: "rev",
        data: data.score_distribution.map((r) => r.with_message),
        itemStyle: { color: "#C9A45C" },
      },
      {
        name: "Rating Only (No Comment)",
        type: "bar",
        stack: "rev",
        data: data.score_distribution.map((r) => r.total - r.with_message),
        itemStyle: { color: "#D88FA6" },
      },
    ],
  };

  const freightOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    grid: { left: 50, right: 50, top: 34, bottom: 36 },
    xAxis: { type: "category", data: data.freight_vs_review.map((f) => f.bucket) },
    yAxis: [
      { type: "value", name: "Avg Score", min: 3.4, max: 4.4 },
      { type: "value", name: "1–2★ %", splitLine: { show: false } },
    ],
    series: [
      {
        name: "Avg Review Score",
        type: "bar",
        data: data.freight_vs_review.map((f) => f.avg_review),
        itemStyle: { color: "#C9A45C", borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "1–2★ Share %",
        type: "line",
        yAxisIndex: 1,
        smooth: true,
        data: data.freight_vs_review.map((f) => f.negative_pct),
        lineStyle: { color: "#FB7185", width: 2.5 },
        itemStyle: { color: "#FB7185" },
      },
    ],
  };

  const sentimentComparisonOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    grid: { left: 52, right: 20, top: 24, bottom: 36 },
    xAxis: { type: "category", data: data.sentiment_vs_actual_score.map((s) => `Actual ${s.actual_review_score}★`) },
    yAxis: { type: "value", name: "Model Positive %", max: 100, axisLabel: { formatter: "{value}%" } },
    series: [
      {
        name: "NLP Predicted Positive %",
        type: "bar",
        data: data.sentiment_vs_actual_score.map((s) => s.model_positive_pct),
        itemStyle: {
          borderRadius: [5, 5, 0, 0],
          color: (p) => (p.dataIndex >= 3 ? "#4ADE80" : p.dataIndex === 2 ? "#F59E0B" : "#FB7185"),
        },
      },
    ],
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Voice of Customer & Portuguese NLP"
        title="Customer Experience Intelligence"
        description="Star rating distributions across 99,224 reviews paired with Portuguese-language TF-IDF sentiment modeling and complaint theme extraction across 40,968 written messages."
      />

      {/* Experience KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Positive Reviews (4–5★)</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--status-positive)]">
            {formatPct((posReviews * 100) / totalReviews)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">{formatNumber(posReviews)} of {formatNumber(totalReviews)} rows</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Negative Reviews (1–2★)</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--status-negative)]">
            {formatPct((negReviews * 100) / totalReviews)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">{formatNumber(negReviews)} dissatisfied ratings</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Portuguese NLP Test ROC-AUC</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-gold)]">
            {data.methodology.nlp_model.test_roc_auc}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">
            Chronological test accuracy {formatPct(data.methodology.nlp_model.test_accuracy * 100, 1)}
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Written Comment Coverage</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-rose)]">41.29%</div>
          <div className="mt-1 text-[11px] text-ink-muted">
            {data.multi_review_summary.orders_with_multiple_reviews} orders have &gt;1 review
          </div>
        </GlassCard>
      </div>

      {/* Distribution + Sentiment vs Actual Score */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard
          title="Actual Review Score Distribution (Comment vs Silent)"
          subtitle="1-star reviews carry far higher written comment density (76.5%) than 5-star reviews (35.9%)"
        >
          <EChartBox
            option={scoreDistOption}
            height={310}
            title="Review Score Distribution"
            ariaLabel="Stacked bar chart of 1 to 5 star review counts split by text comment availability"
          />
        </GlassCard>

        <GlassCard
          title="Model-Predicted Sentiment vs Actual Star Rating"
          subtitle="Demonstrates calibration of Portuguese TF-IDF Logistic Regression (strictly distinct from actual scores)"
          badge={<StatusBadge variant="rose">Model vs Ground Truth</StatusBadge>}
        >
          <EChartBox
            option={sentimentComparisonOption}
            height={310}
            title="Model Sentiment vs Actual Stars"
            ariaLabel="Comparison of NLP model positive probability rate across actual 1 to 5 star review tiers"
          />
        </GlassCard>
      </div>

      {/* Complaint Themes + Freight Ratio */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard
          className="xl:col-span-7"
          title="Portuguese Review Themes & Late-Delivery Overlap"
          subtitle="Click a theme to filter verified Portuguese review excerpts below"
        >
          <div className="space-y-2.5 text-xs">
            {data.complaint_themes.map((t) => (
              <div
                key={t.theme}
                onClick={() => setSelectedTheme((cur) => (cur === t.theme ? "All" : t.theme))}
                className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                  selectedTheme === t.theme
                    ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/15"
                    : "border-[var(--border-subtle)] hover:border-[var(--accent-gold)]/45"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink-primary">{t.theme}</span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-ink-muted">{formatNumber(t.count)} msgs ({t.share_pct}%)</span>
                    <span className="font-semibold text-[var(--accent-gold)]">{t.avg_review_score}★</span>
                    <StatusBadge variant={t.late_order_share_pct > 25 ? "negative" : "neutral"} withIcon={false}>
                      {t.late_order_share_pct}% late orders
                    </StatusBadge>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard
          className="xl:col-span-5"
          title="Freight-to-Price Ratio vs Satisfaction"
          subtitle="Orders where freight exceeds 35% of item price show elevated dissatisfaction"
        >
          <EChartBox
            option={freightOption}
            height={340}
            title="Freight Ratio vs Review Score"
            ariaLabel="Bar and line chart comparing freight-to-GMV percentage buckets against average review scores"
          />
        </GlassCard>
      </div>

      {/* Portuguese Signal Terms + Real Excerpts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <GlassCard className="lg:col-span-5" title="Top Portuguese Predictive Bigrams (TF-IDF)" subtitle="Highest positive and negative model coefficients with English glosses">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="mb-2 font-semibold text-[var(--status-positive)]">Positive Drivers</div>
              <div className="space-y-1.5">
                {data.top_terms.positive.slice(0, 10).map((w) => (
                  <div key={w.term} className="flex justify-between rounded-lg border border-[var(--border-subtle)] px-2.5 py-1">
                    <span className="font-medium text-ink-primary">{w.term}</span>
                    <span className="text-[10px] text-ink-muted">{w.gloss || `+${w.weight}`}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 font-semibold text-[var(--status-negative)]">Complaint Drivers</div>
              <div className="space-y-1.5">
                {data.top_terms.negative.slice(0, 10).map((w) => (
                  <div key={w.term} className="flex justify-between rounded-lg border border-[var(--border-subtle)] px-2.5 py-1">
                    <span className="font-medium text-ink-primary">{w.term}</span>
                    <span className="text-[10px] text-ink-muted">{w.gloss || w.weight}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </GlassCard>

        <GlassCard
          className="lg:col-span-7"
          title="Verified Customer Review Excerpts (Portuguese)"
          subtitle={`Showing theme: ${selectedTheme} (actual star score alongside NLP model prediction)`}
          actions={
            selectedTheme !== "All" && (
              <button type="button" onClick={() => setSelectedTheme("All")} className="text-xs text-[var(--accent-rose)] underline">
                Show All Themes
              </button>
            )
          }
        >
          <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1 text-xs">
            {filteredExcerpts.map((ex, i) => (
              <div key={i} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-bold text-[var(--accent-gold)]">
                      <Star className="h-3 w-3 fill-current" /> {ex.review_score}
                    </span>
                    <span className="text-[11px] text-ink-muted">{ex.category} · {ex.state}</span>
                    {ex.is_late && <StatusBadge variant="negative" withIcon={false}>Late Delivery</StatusBadge>}
                  </div>
                  <StatusBadge variant={ex.model_sentiment === "Positive" ? "positive" : "negative"} withIcon={false}>
                    NLP: {ex.model_sentiment} ({Math.round(ex.model_pos_prob * 100)}%)
                  </StatusBadge>
                </div>
                <p className="flex items-start gap-2 italic text-ink-secondary">
                  <MessageSquareQuote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-rose)]" />
                  “{ex.comment}”
                </p>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      <MethodNote title="Satisfaction Rating & NLP Boundaries">
        {data.methodology.distinction} {data.methodology.comment_coverage}
      </MethodNote>
    </div>
  );
};
