import React from "react";
import type { EChartsOption } from "echarts";
import { CreditCard, Download } from "lucide-react";
import { EChartBox } from "@/components/charts/EChartBox";
import { DataErrorPanel, GlassCard, MethodNote, PageHeader, SkeletonCard } from "@/components/ui/Primitives";
import { useLazyAsset } from "@/hooks/useAnalytics";
import { loadPaymentsSummary } from "@/services/dataService";
import { useDashboardStore } from "@/store/useDashboardStore";
import { downloadCSV, formatBRL, formatNumber, formatPct } from "@/utils/formatters";

export const PaymentIntelligencePage: React.FC = () => {
  const { data, loading, error } = useLazyAsset(loadPaymentsSummary);
  const filters = useDashboardStore((s) => s.filters);

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard height="h-28" />
        <SkeletonCard height="h-80" />
      </div>
    );
  }
  if (error || !data) return <DataErrorPanel message={error || "Missing payments summary dataset"} />;

  const totalPay = data.payment_types.reduce((acc, p) => acc + p.total_value, 0) || 1;
  const credit = data.payment_types.find((p) => p.type === "credit_card");

  const methodOption: EChartsOption = {
    tooltip: { trigger: "item" },
    legend: { bottom: 0, textStyle: { fontSize: 11 } },
    series: [
      {
        name: "Payment Method Value",
        type: "pie",
        radius: ["48%", "74%"],
        center: ["50%", "44%"],
        label: { formatter: "{b}\n{d}%", fontSize: 11 },
        data: data.payment_types
          .filter((p) => p.total_value > 0)
          .map((p) => ({ name: p.type.replace("_", " "), value: p.total_value })),
      },
    ],
  };

  const installmentOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    grid: { left: 54, right: 54, top: 34, bottom: 38 },
    xAxis: { type: "category", data: data.installment_curve.map((i) => `${i.installments}x`) },
    yAxis: [
      { type: "value", name: "Transactions", axisLabel: { formatter: (v: number) => formatNumber(v, true) } },
      { type: "value", name: "Avg Ticket (R$)", splitLine: { show: false } },
    ],
    series: [
      {
        name: "Transactions",
        type: "bar",
        data: data.installment_curve.map((i) => i.transactions),
        itemStyle: { color: "#D88FA6", borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "Avg Ticket (R$)",
        type: "line",
        yAxisIndex: 1,
        smooth: true,
        data: data.installment_curve.map((i) => i.avg_ticket),
        lineStyle: { color: "#C9A45C", width: 2.5 },
        itemStyle: { color: "#C9A45C" },
      },
    ],
  };

  const months = Array.from(new Set(data.monthly_mix.map((m) => m.month))).sort();
  const types = ["credit_card", "boleto", "voucher", "debit_card"];
  const monthlyMixOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    grid: { left: 58, right: 20, top: 36, bottom: 36 },
    xAxis: { type: "category", data: months },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => formatBRL(v, true) } },
    series: types.map((t, idx) => ({
      name: t.replace("_", " "),
      type: "bar",
      stack: "pay",
      data: months.map((mo) => data.monthly_mix.find((m) => m.month === mo && m.type === t)?.value || 0),
      itemStyle: { color: ["#C9A45C", "#D88FA6", "#60A5FA", "#4ADE80"][idx] },
    })),
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payment Telemetry"
        title="Payment Methods & Installment Intelligence"
        description="Payment-grain analysis across 103,886 split transactions, credit card parcelamento behavior (0x–24x), and multi-tender order combinations."
        actions={
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                "aurevia-payment-installments.csv",
                ["Installments", "Transactions", "Total_Value_BRL", "Avg_Ticket_BRL"],
                data.installment_curve.map((i) => [i.installments, i.transactions, i.total_value, i.avg_ticket]),
                { title: "Credit Card Installment Behavior", filters }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            Export Installments CSV
          </button>
        }
      />

      {/* Payment method KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Total Payment Value</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-gold)]">{formatBRL(totalPay, true)}</div>
          <div className="mt-1 text-[11px] text-ink-muted">Across 103,886 payment records</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Credit Card Adoption</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">
            {formatPct(((credit?.total_value || 0) * 100) / totalPay)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">
            {formatNumber(credit?.orders)} orders · Avg {credit?.avg_installments}x installments
          </div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Boleto Bancário Share</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-rose)]">
            {formatPct(((data.payment_types.find((p) => p.type === "boleto")?.total_value || 0) * 100) / totalPay)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">19,784 single-payment cash slips</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Multi-Payment Orders</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">2,961 orders</div>
          <div className="mt-1 text-[11px] text-ink-muted">Voucher + Credit Card & split payments</div>
        </GlassCard>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <GlassCard className="lg:col-span-5" title="Payment Value Mix" subtitle="Share of R$ 16.01M total authorized payments">
          <EChartBox option={methodOption} height={320} title="Payment Method Distribution" ariaLabel="Pie chart of payment value by payment method" />
        </GlassCard>

        <GlassCard
          className="lg:col-span-7"
          title="Credit Card Installments (1x–24x) vs Average Ticket"
          subtitle="Higher installment plans strongly track higher ticket sizes (2 zero-installment rows reflect source anomalies)"
        >
          <EChartBox option={installmentOption} height={320} title="Credit Card Installment Curve" ariaLabel="Bar and line chart of credit card installment frequency and average ticket value" />
        </GlassCard>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <GlassCard className="lg:col-span-7" title="Monthly Payment Volume by Tender" subtitle="Historical shift across credit card, boleto, voucher, and debit">
          <EChartBox option={monthlyMixOption} height={300} title="Monthly Payment Mix" ariaLabel="Stacked monthly bar chart of payment values by payment type" />
        </GlassCard>

        <GlassCard className="lg:col-span-5" title="Multi-Payment & Tender Patterns" subtitle="Top tender combinations preserving payment_sequential granularity">
          <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
            {data.multi_payment_patterns.map((p, i) => (
              <div key={i} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] px-3 py-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                  <span className="font-medium text-ink-primary">{p.pattern}</span>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-semibold text-ink-primary">{formatNumber(p.orders)} orders</div>
                  <div className="text-[10px] text-ink-muted">Avg {formatBRL(p.avg_value)}</div>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      <MethodNote title="Payment Governance & Risk Disclaimer">
        All metrics preserve payment-sequential grain (`103,886` rows across `99,440` orders; 1 order has no payment
        row). The Olist dataset contains no fraud labels or chargeback flags, so AUREVIA never classifies split-payment
        or canceled orders as fraudulent.
      </MethodNote>
    </div>
  );
};
