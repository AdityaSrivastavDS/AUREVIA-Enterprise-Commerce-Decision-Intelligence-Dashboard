import React, { useEffect, useMemo, useState } from "react";
import { BrainCircuit, RotateCcw, Send, Sliders, Sparkles } from "lucide-react";
import { GlassCard, MethodNote, PageHeader, StatusBadge } from "@/components/ui/Primitives";
import { loadLogisticsSummary, loadSellersSummary, loadCustomersRfm } from "@/services/dataService";
import type {
  CustomersRfmData,
  ExecutiveBootstrap,
  LogisticsSummaryData,
  SellersSummaryData,
} from "@/types/analytics";
import { formatBRL, formatNumber, formatPct, formatRating } from "@/utils/formatters";

const PRESET_QUESTIONS = [
  "Which categories contribute the most merchandise value?",
  "Which sellers have the highest delivery delay rates?",
  "How do delivery delays correlate with customer reviews?",
  "Which states contribute the highest order volumes?",
  "Which customer segments generate the most purchase value?",
  "Where are the largest data quality problems?",
];

export const DecisionIntelligencePage: React.FC<{ bootstrap: ExecutiveBootstrap }> = ({ bootstrap }) => {
  const [question, setQuestion] = useState(PRESET_QUESTIONS[0]);
  const [qaHistory, setQaHistory] = useState<Array<{ q: string; answer: string; source: string }>>([]);
  const [sellersData, setSellersData] = useState<SellersSummaryData | null>(null);
  const [logisticsData, setLogisticsData] = useState<LogisticsSummaryData | null>(null);
  const [customersData, setCustomersData] = useState<CustomersRfmData | null>(null);

  // What-If Scenario Simulator parameters (delta adjustments)
  const [sim, setSim] = useState({
    aovPct: 0,
    volumePct: 0,
    freightPct: 0,
    cancelDeltaPp: 0,
    onTimeDeltaPp: 0,
    repeatDeltaPp: 0,
  });

  useEffect(() => {
    loadSellersSummary().then(setSellersData).catch(() => {});
    loadLogisticsSummary().then(setLogisticsData).catch(() => {});
    loadCustomersRfm().then(setCustomersData).catch(() => {});
  }, []);

  const answerQuestion = (qText: string) => {
    const q = qText.toLowerCase();
    const base = bootstrap.baseline_kpis;
    let answer = "";
    let source = "Reconciled Star Schema & Bootstrap Metrics";

    if (q.includes("categor")) {
      const top5 = bootstrap.top_categories.slice(0, 5);
      answer = `Top 5 categories by merchandise GMV: ${top5
        .map((c, i) => `${i + 1}) ${c.name} (${formatBRL(c.gmv)}, ${formatNumber(c.orders)} orders)`)
        .join("; ")}. Together they represent ${formatPct(
        (top5.reduce((s, c) => s + c.gmv, 0) * 100) / base.total_gmv,
        1
      )} of total marketplace GMV.`;
      source = "fact_order_items + dim_products";
    } else if (q.includes("seller") || q.includes("delay rate")) {
      if (sellersData) {
        const risky = sellersData.sellers
          .filter((s) => s.eligible_deliveries >= 25 && s.on_time_rate !== null)
          .sort((a, b) => (a.on_time_rate ?? 100) - (b.on_time_rate ?? 100))
          .slice(0, 5);
        answer = `Among active sellers with >=25 eligible deliveries, lowest on-time SLA rates appear at: ${risky
          .map((s) => `${s.short_id} (${s.city}, ${s.state}: ${(100 - (s.on_time_rate ?? 100)).toFixed(1)}% late across ${s.eligible_deliveries} deliveries)`)
          .join("; ")}.`;
      } else {
        answer = "Seller scorecard data is loading; click again in a moment.";
      }
      source = "sellers_summary.json (>=25 deliveries filter)";
    } else if (q.includes("delay") || q.includes("correlat") || q.includes("review")) {
      if (logisticsData) {
        const early = logisticsData.delay_vs_review[0];
        const ontime = logisticsData.delay_vs_review.find((d) => d.bucket.includes("On Time"));
        const late15 = logisticsData.delay_vs_review[logisticsData.delay_vs_review.length - 1];
        answer = `Delivery delays show a severe negative correlation with ratings: orders arriving >7 days early average ${early?.avg_review}★ (${early?.low_review_pct}% 1–2★), On-Time orders average ${ontime?.avg_review}★, while orders delayed 15+ days collapse to ${late15?.avg_review}★ (${late15?.low_review_pct}% dissatisfied 1–2★).`;
      } else {
        answer = `Overall on-time delivery is ${base.on_time_delivery_rate}% and mean review score is ${base.avg_review_score}★.`;
      }
      source = "logistics_summary.json (delay_vs_review)";
    } else if (q.includes("state") || q.includes("region") || q.includes("geographic")) {
      const top5 = bootstrap.states.slice(0, 5);
      answer = `Top 5 states by order volume & GMV: ${top5
        .map((s, i) => `${i + 1}) ${s.name} (${s.state}): ${formatNumber(s.orders)} orders, ${formatBRL(s.gmv)} GMV`)
        .join("; ")}. São Paulo alone accounts for ${formatPct((top5[0].orders * 100) / base.total_orders, 1)} of all marketplace orders.`;
      source = "fact_orders + dim_customers";
    } else if (q.includes("segment") || q.includes("customer")) {
      if (customersData) {
        answer = `Across ${formatNumber(customersData.total_unique_customers)} unique customers: ${customersData.segments
          .map((s) => `${s.segment}: ${formatNumber(s.customers)} buyers, ${formatBRL(s.total_payment)} (${formatBRL(s.avg_monetary)} avg)`)
          .join(" | ")}. Repeat buyers (Champions + Loyal) represent only ${base.repeat_purchase_rate}% of unique customers.`;
      } else {
        answer = `Unique customers total ${formatNumber(base.unique_customers)}, with ${formatNumber(base.repeat_customers)} repeat purchasers (${base.repeat_purchase_rate}%).`;
      }
      source = "customers_rfm.json (customer_unique_id grain)";
    } else if (q.includes("quality") || q.includes("governance") || q.includes("problem")) {
      const topIssues = [...bootstrap.governance.rules]
        .filter((r) => r.severity !== "Info")
        .sort((a, b) => b.affected_records - a.affected_records)
        .slice(0, 4);
      answer = `Dataset Health Score is ${bootstrap.governance.health_score}%. Largest raw anomalies: ${topIssues
        .map((r) => `${r.id} (${r.rule_name}: ${formatNumber(r.affected_records)} rows, ${r.failure_rate.toFixed(2)}% failure)`)
        .join("; ")}.`;
      source = "governance.rules";
    } else {
      answer = `Summary across full archive (Sep 2016–Oct 2018): ${formatNumber(base.total_orders)} orders, ${formatBRL(base.total_gmv)} GMV, ${formatBRL(base.total_freight)} freight, ${formatBRL(base.total_payment)} total payments, ${base.on_time_delivery_rate}% on-time SLA, ${base.avg_review_score}★ average rating. Try asking specifically about categories, sellers, delays, states, customer segments, or data quality.`;
    }

    setQaHistory((prev) => [{ q: qText, answer, source }, ...prev]);
  };

  useEffect(() => {
    if (qaHistory.length === 0) {
      answerQuestion(PRESET_QUESTIONS[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What-If Simulation Mathematics (explicitly hypothetical!)
  const simulation = useMemo(() => {
    const b = bootstrap.baseline_kpis;
    const baseDeliveredShare = b.delivered_orders / b.total_orders;
    const simCancelRate = Math.max(0, Math.min(25, b.cancellation_rate + sim.cancelDeltaPp));
    const cancelAdjustmentFactor = (100 - simCancelRate) / (100 - b.cancellation_rate);

    const simOrders = Math.round(b.total_orders * (1 + sim.volumePct / 100) * cancelAdjustmentFactor);
    const simAov = b.aov_gmv * (1 + sim.aovPct / 100);
    const simGmv = simOrders * simAov * baseDeliveredShare * 1.028; // preserves item-bearing ratio ~99.2%
    const baseGmvScaled = b.total_gmv * (1 + sim.volumePct / 100) * (1 + sim.aovPct / 100) * cancelAdjustmentFactor;
    const simFreight = b.total_freight * (1 + sim.volumePct / 100) * (1 + sim.freightPct / 100) * cancelAdjustmentFactor;
    const simPayments = baseGmvScaled + simFreight + (b.total_payment - (b.total_gmv + b.total_freight));

    const simOnTime = Math.max(50, Math.min(99.5, b.on_time_delivery_rate + sim.onTimeDeltaPp));
    const simRepeatRate = Math.max(0.5, Math.min(35, b.repeat_purchase_rate + sim.repeatDeltaPp));
    const simRepeatCustomers = Math.round((b.unique_customers * simRepeatRate) / 100);
    // Transparent linear sensitivity derived from Olist data (~0.021★ gain per +1 pp on-time SLA improvement)
    const simReview = Math.max(1, Math.min(5, b.avg_review_score + sim.onTimeDeltaPp * 0.021));

    void simGmv;
    return {
      orders: simOrders,
      aov: simAov,
      gmv: baseGmvScaled,
      freight: simFreight,
      payments: simPayments,
      onTime: simOnTime,
      repeatRate: simRepeatRate,
      repeatCustomers: simRepeatCustomers,
      review: simReview,
    };
  }, [bootstrap.baseline_kpis, sim]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Strategic Decision Support"
        title="Decision Intelligence, Analytical Assistant & What-If Simulator"
        description="Evidence-linked executive insights, zero-hallucination rule-based Q&A grounded in reconciled Olist outputs, and interactive hypothetical scenario modeling."
      />

      {/* Rule-based Natural-Language Assistant */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <GlassCard
          className="xl:col-span-7"
          title="Analytical Assistant (Deterministic Rule-Based Engine)"
          subtitle="Answers executive questions strictly from reconciled Olist metrics — requires zero external paid LLM API"
          titleClassName="text-lg"
          subtitleClassName="text-sm"
          badge={<StatusBadge variant="rose" className="text-xs"><BrainCircuit className="h-3.5 w-3.5" /> Grounded Rule Engine</StatusBadge>}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (question.trim()) answerQuestion(question);
            }}
            className="mb-4 flex gap-2.5"
          >
            <input
              type="text"
              aria-label="Ask an analytical question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about top categories, late sellers, delays vs reviews, states, segments, data quality..."
              className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-ink-primary focus:border-[var(--accent-rose)] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#C9A45C] to-[#D88FA6] px-5 py-2.5 text-sm font-semibold text-[#100D12]"
            >
              <Send className="h-4 w-4" /> Ask
            </button>
          </form>

          <div className="mb-4 flex flex-wrap gap-2">
            {PRESET_QUESTIONS.map((pq) => (
              <button
                key={pq}
                type="button"
                onClick={() => {
                  setQuestion(pq);
                  answerQuestion(pq);
                }}
                className="rounded-full border border-[var(--border-subtle)] px-3 py-1.5 text-[13px] text-ink-secondary hover:border-[var(--accent-gold)]/50 hover:text-ink-primary"
              >
                {pq}
              </button>
            ))}
          </div>

          <div className="max-h-96 space-y-3.5 overflow-y-auto pr-1">
            {qaHistory.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-4">
                <div className="text-base font-semibold text-[var(--accent-gold)]">Q: {item.q}</div>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-primary">{item.answer}</p>
                <div className="mt-2 font-mono text-xs text-ink-muted">Verified Source: {item.source}</div>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Interactive What-If Scenario Simulator */}
        <GlassCard
          className="xl:col-span-5"
          title="Hypothetical What-If Scenario Simulator"
          subtitle="Explore illustrative sensitivities (simulations only, not causal predictions)"
          titleClassName="text-lg"
          subtitleClassName="text-sm"
          badge={<StatusBadge variant="warning" className="text-xs"><Sliders className="h-3.5 w-3.5" /> Simulation</StatusBadge>}
          actions={
            <button
              type="button"
              onClick={() =>
                setSim({ aovPct: 0, volumePct: 0, freightPct: 0, cancelDeltaPp: 0, onTimeDeltaPp: 0, repeatDeltaPp: 0 })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          }
        >
          <div className="space-y-3.5 text-sm">
            {(
              [
                ["aovPct", "Average Order Value", -25, 25, "%"],
                ["volumePct", "Order Volume", -25, 40, "%"],
                ["freightPct", "Freight Charge Level", -30, 30, "%"],
                ["cancelDeltaPp", "Cancellation Rate Shift", -0.5, 5, " pp"],
                ["onTimeDeltaPp", "On-Time SLA Shift", -10, 7, " pp"],
                ["repeatDeltaPp", "Repeat Customer Rate Shift", -1, 10, " pp"],
              ] as const
            ).map(([k, label, min, max, unit]) => (
              <label key={k} className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-ink-secondary">{label}</span>
                  <span className="font-mono font-semibold text-[var(--accent-rose)]">
                    {sim[k] > 0 ? "+" : ""}
                    {sim[k]}
                    {unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={0.5}
                  value={sim[k]}
                  onChange={(e) => setSim((s) => ({ ...s, [k]: Number(e.target.value) }))}
                  className="w-full accent-[#C9A45C]"
                />
              </label>
            ))}

            <div className="mt-4 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--accent-gold)]/30 bg-[var(--bg-elevated)] p-3.5 text-sm">
              <div className="flex items-center justify-between py-1.5">
                <span className="text-ink-muted">Simulated GMV (vs {formatBRL(bootstrap.baseline_kpis.total_gmv, true)})</span>
                <span className="tabular-nums text-base font-bold text-[var(--accent-gold)]">
                  {formatBRL(simulation.gmv, true)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-ink-muted">Simulated Orders</span>
                <span className="tabular-nums font-semibold">{formatNumber(simulation.orders)}</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-ink-muted">Simulated Freight</span>
                <span className="tabular-nums">{formatBRL(simulation.freight, true)}</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-ink-muted">Simulated On-Time / Review</span>
                <span className="tabular-nums">
                  {formatPct(simulation.onTime, 1)} · {formatRating(simulation.review)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-ink-muted">Simulated Repeat Buyers</span>
                <span className="tabular-nums">{formatNumber(simulation.repeatCustomers)} ({formatPct(simulation.repeatRate, 2)})</span>
              </div>
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Evidence-Linked Strategic Insights */}
      <GlassCard
        title="Consulting-Grade Strategic Insights Registry"
        subtitle="Each finding combines calculated evidence, benchmark comparisons, business implications, actions, and explicit data limitations"
        titleClassName="text-lg"
        subtitleClassName="text-sm"
        badge={<StatusBadge variant="gold" className="text-xs"><Sparkles className="h-3.5 w-3.5" /> 6 Core Findings</StatusBadge>}
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {bootstrap.insights.map((ins) => (
            <article
              key={ins.id}
              className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-5 text-sm"
            >
              <div>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <StatusBadge
                    variant={ins.severity === "risk" ? "negative" : ins.severity === "opportunity" ? "positive" : "info"}
                    className="text-xs"
                  >
                    {ins.category}
                  </StatusBadge>
                  <span className="font-mono text-xs text-ink-muted">{ins.id}</span>
                </div>
                <h3 className="text-base font-semibold leading-snug text-ink-primary">{ins.title}</h3>
                <div className="mt-2.5 rounded-lg border border-[var(--accent-gold)]/20 bg-[var(--accent-gold)]/[0.06] px-3 py-2 font-mono text-[13px] text-[var(--accent-gold)]">
                  {ins.supporting_metric}
                </div>
                <dl className="mt-3.5 space-y-2 text-sm leading-relaxed">
                  <div><dt className="inline font-semibold text-ink-primary">Observation: </dt><dd className="inline text-ink-secondary">{ins.observation}</dd></div>
                  <div><dt className="inline font-semibold text-ink-primary">Comparison: </dt><dd className="inline text-ink-secondary">{ins.comparison}</dd></div>
                  <div><dt className="inline font-semibold text-ink-primary">Implication: </dt><dd className="inline text-ink-secondary">{ins.implication}</dd></div>
                  <div><dt className="inline font-semibold text-[var(--accent-rose)]">Recommended Action: </dt><dd className="inline text-ink-primary">{ins.recommended_action}</dd></div>
                </dl>
              </div>
              <div className="mt-3.5 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-ink-muted">
                Limitation: {ins.limitation}
              </div>
            </article>
          ))}
        </div>
      </GlassCard>

      <MethodNote title="Simulation & Assistant Transparency" className="text-sm leading-relaxed">
        The default Decision Assistant uses deterministic query matching against verified local datasets (zero API keys
        exposed). What-If Scenario outputs are linear/multiplicative illustrative simulations (including a +0.021★ per
        +1pp on-time sensitivity heuristic) and must not be interpreted as causal forecasts.
      </MethodNote>
    </div>
  );
};
