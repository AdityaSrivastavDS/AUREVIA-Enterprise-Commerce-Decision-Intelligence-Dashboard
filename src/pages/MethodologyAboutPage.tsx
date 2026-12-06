import React from "react";
import { Award, BookOpen, Cpu, Database, Layers, ShieldCheck } from "lucide-react";
import { GlassCard, PageHeader, StatusBadge } from "@/components/ui/Primitives";
import type { ExecutiveBootstrap } from "@/types/analytics";
import { formatBRL, formatNumber } from "@/utils/formatters";

export const MethodologyAboutPage: React.FC<{ bootstrap: ExecutiveBootstrap }> = ({ bootstrap }) => {
  const b = bootstrap.baseline_kpis;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Architecture, Attribution & Standards"
        title="Methodology & About AUREVIA"
        description="Independent consulting-grade enterprise analytics portfolio case study built by Aditya Srivastav on the Brazilian E-Commerce Public Dataset by Olist."
        actions={<StatusBadge variant="gold"><Award className="h-3 w-3" /> Aditya Srivastav · Project Developer</StatusBadge>}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard title="Independent Portfolio & Attribution" subtitle="Dataset licensing and independence notice">
          <div className="space-y-3 text-xs leading-relaxed text-ink-secondary">
            <p>
              <strong>AUREVIA — Enterprise Commerce & Decision Intelligence Dashboard</strong> is an independent portfolio
              case study created by <strong>Aditya Srivastav</strong>. It is NOT an official Olist product or affiliated
              with Olist Serviços Digitais Ltda.
            </p>
            <p>
              <strong>Dataset Source & Attribution:</strong> Powered by the{" "}
              <em>Brazilian E-Commerce Public Dataset by Olist</em> (100k historical orders from Sep 2016 to Oct 2018),
              distributed publicly on Kaggle under CC BY-NC-SA 4.0 terms. Brazilian state geographic polygons are sourced
              from official public-domain IBGE <em>Malhas Territoriais</em> APIs.
            </p>
            <p>
              <strong>Scope Discipline:</strong> All visualizations display historical archive metrics (Sep 2016 – Oct
              2018). Revenue figures represent gross merchandise value (GMV) excluding seller take-rates or costs;
              profitability, EBITDA, NPS, fraud labels, demographics, and real-time inventory are never fabricated.
            </p>
          </div>
        </GlassCard>

        <GlassCard title="Static Serverless Architecture (Netlify-Ready)" subtitle="Zero persistent backend required">
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--border-subtle)] p-3">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--accent-gold)]">
                <Database className="h-3.5 w-3.5" /> Offline Python ETL
              </div>
              <p className="text-[11px] text-ink-muted">
                DuckDB + Polars + PyArrow process 1.55M raw rows into ZSTD Star Schema Parquet tables & zero-copy binary
                TypedArray cubes.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] p-3">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--accent-rose)]">
                <Cpu className="h-3.5 w-3.5" /> Web Worker Engine
              </div>
              <p className="text-[11px] text-ink-muted">
                Filters all 99,441 orders and 112,650 items in &lt;30ms off the main UI thread without join inflation.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] p-3">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--accent-gold)]">
                <Layers className="h-3.5 w-3.5" /> Multi-Engine Visuals
              </div>
              <p className="text-[11px] text-ink-muted">
                Apache ECharts for 2D analytical precision, D3.js for custom Sankey flows, and Three.js / R3F for 3D
                spatial Brazil analytics with 2D fallback.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] p-3">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--accent-rose)]">
                <ShieldCheck className="h-3.5 w-3.5" /> Self-Hosted SQL
              </div>
              <p className="text-[11px] text-ink-muted">
                Single-threaded DuckDB-Wasm served from <code>/wasm/</code> enables read-only SQL querying on Parquet
                files inside the browser.
              </p>
            </div>
          </div>
        </GlassCard>
      </div>

      <GlassCard title="Reconciled KPI Dictionary" subtitle="Exact formulas verified against raw CSV files via scripts/validate_data.py">
        <div className="overflow-x-auto text-xs">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-ink-muted">
                <th className="py-2 pr-4">KPI</th>
                <th className="py-2 pr-4">Baseline Value</th>
                <th className="py-2 pr-4">Grain</th>
                <th className="py-2">Exact Formula & Safeguard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              <tr>
                <td className="py-2 pr-4 font-semibold">Merchandise GMV</td>
                <td className="py-2 pr-4 tabular-nums text-[var(--accent-gold)]">{formatBRL(b.total_gmv)}</td>
                <td className="py-2 pr-4 font-mono">order_items</td>
                <td className="py-2 text-ink-muted">SUM(price) across 112,650 items; pre-aggregated before joining payments or reviews.</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-semibold">Freight Charges</td>
                <td className="py-2 pr-4 tabular-nums">{formatBRL(b.total_freight)}</td>
                <td className="py-2 pr-4 font-mono">order_items</td>
                <td className="py-2 text-ink-muted">SUM(freight_value) across 112,650 items.</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-semibold">Total Authorized Payments</td>
                <td className="py-2 pr-4 tabular-nums text-[var(--accent-rose)]">{formatBRL(b.total_payment)}</td>
                <td className="py-2 pr-4 font-mono">order_payments</td>
                <td className="py-2 text-ink-muted">SUM(payment_value) across 103,886 split records; includes canceled/unavailable pre-authorizations.</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-semibold">Unique Customers & Repeat Rate</td>
                <td className="py-2 pr-4 tabular-nums">{formatNumber(b.unique_customers)} ({b.repeat_purchase_rate}%)</td>
                <td className="py-2 pr-4 font-mono">customer_unique_id</td>
                <td className="py-2 text-ink-muted">COUNT(DISTINCT customer_unique_id); 2,997 individuals placed &gt;=2 orders.</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-semibold">On-Time Delivery Rate</td>
                <td className="py-2 pr-4 tabular-nums">{b.on_time_delivery_rate}%</td>
                <td className="py-2 pr-4 font-mono">orders (delivered)</td>
                <td className="py-2 text-ink-muted">Delivered orders with non-null customer delivery date &lt;= estimated_delivery_date (n={formatNumber(b.on_time_eligible_orders)}).</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-semibold">Average Review Score</td>
                <td className="py-2 pr-4 tabular-nums">{b.avg_review_score} / 5.0</td>
                <td className="py-2 pr-4 font-mono">orders (reviewed)</td>
                <td className="py-2 text-ink-muted">Mean of per-order averaged 1–5 star scores across 98,673 reviewed orders; not Net Promoter Score.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </GlassCard>

      <GlassCard title="Key Known Limitations" subtitle="Methodological disclosures">
        <ul className="list-disc space-y-1.5 pl-5 text-xs text-ink-secondary">
          <li><strong>Archive Cutoff:</strong> Sep–Oct 2018 contain only 20 trailing orders and Nov 2016 contains 0 orders; monthly growth comparisons omit partial trailing tail months.</li>
          <li><strong>No Financial Cost Data:</strong> Commission rates, seller wholesale COGS, fulfillment carrier invoices, and marketing CAC are absent.</li>
          <li><strong>Silent Reviews:</strong> 58.71% of reviews omit written comments; Portuguese NLP models evaluate only the 40,968 populated messages.</li>
          <li><strong>Spatial Bounds:</strong> 42 raw geolocation samples fell outside Brazil and were excluded before ZIP centroid aggregation; 278 customer ZIPs fall back to state medians.</li>
        </ul>
      </GlassCard>

      <div className="flex items-center gap-2 text-xs text-ink-muted">
        <BookOpen className="h-4 w-4 text-[var(--accent-gold)]" />
        <span>Built with React 18, TypeScript, Vite, Tailwind CSS, Apache ECharts, D3.js, Three.js, DuckDB-Wasm, Python DuckDB & scikit-learn.</span>
      </div>
    </div>
  );
};
