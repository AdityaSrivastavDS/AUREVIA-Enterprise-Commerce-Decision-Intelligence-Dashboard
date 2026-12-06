import React, { useMemo, useState } from "react";
import { Download, GitBranch, ShieldCheck } from "lucide-react";
import { GlassCard, MethodNote, PageHeader, StatusBadge } from "@/components/ui/Primitives";
import { useDashboardStore } from "@/store/useDashboardStore";
import type { ExecutiveBootstrap } from "@/types/analytics";
import { downloadCSV, formatNumber } from "@/utils/formatters";

const ER_COORDS: Record<string, { x: number; y: number }> = {
  dim_geolocation: { x: 40, y: 20 },
  dim_customers: { x: 40, y: 125 },
  dim_sellers: { x: 640, y: 20 },
  dim_products: { x: 640, y: 230 },
  fact_orders: { x: 340, y: 125 },
  fact_order_items: { x: 340, y: 230 },
  fact_order_payments: { x: 40, y: 230 },
  fact_order_reviews: { x: 340, y: 20 },
};

export const DataGovernancePage: React.FC<{ bootstrap: ExecutiveBootstrap }> = ({ bootstrap }) => {
  const gov = bootstrap.governance;
  const filters = useDashboardStore((s) => s.filters);

  const [severityFilter, setSeverityFilter] = useState<string>("All");
  const [selectedTable, setSelectedTable] = useState<string>(gov.schema_catalog[0]?.file || "");
  const [selectedErNode, setSelectedErNode] = useState<string>("fact_orders");

  const filteredRules = useMemo(
    () => gov.rules.filter((r) => severityFilter === "All" || r.severity === severityFilter),
    [gov.rules, severityFilter]
  );

  const activeSchema = gov.schema_catalog.find((s) => s.file === selectedTable) || gov.schema_catalog[0];
  const activeNode = gov.er_model.nodes.find((n) => n.id === selectedErNode) || gov.er_model.nodes[0];

  const severityBadge = (sev: string) => {
    if (sev === "Critical") return "negative" as const;
    if (sev === "High") return "warning" as const;
    if (sev === "Medium") return "rose" as const;
    if (sev === "Info") return "info" as const;
    return "neutral" as const;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Enterprise Master Data Management"
        title="Data Quality & Governance Cockpit"
        description="Automated quality rule registry, relational star-schema lineage, column profiling, and source-vs-transformation audit trail across 1,551,852 raw source rows."
        actions={
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                "aurevia-data-quality-registry.csv",
                ["Rule_ID", "Rule_Name", "Dataset", "Field", "Severity", "Evaluated_Records", "Affected_Records", "Pass_Rate_Pct", "Remediation"],
                gov.rules.map((r) => [
                  r.id,
                  r.rule_name,
                  r.dataset,
                  r.target_field,
                  r.severity,
                  r.evaluated_records,
                  r.affected_records,
                  r.pass_rate,
                  r.recommended_remediation,
                ]),
                { title: "Data Quality Rule Registry", filters }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
            Export Quality Report CSV
          </button>
        }
      />

      {/* Governance Scorecards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <GlassCard className="p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-ink-muted">
            <span>Dataset Health Index</span>
            <ShieldCheck className="h-4 w-4 text-[var(--status-positive)]" />
          </div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--status-positive)]">{gov.health_score}%</div>
          <div className="mt-1 text-[11px] text-ink-muted">Weighted across {gov.rules.length - 1} structural rules</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Schema Completeness</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-gold)]">{gov.completeness_score}%</div>
          <div className="mt-1 text-[11px] text-ink-muted">Mandatory lifecycle & SKU tags</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Referential Integrity</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">{gov.integrity_score}%</div>
          <div className="mt-1 text-[11px] text-ink-muted">0 orphaned items, payments, or reviews</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-ink-muted">Total Audited Source Rows</div>
          <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--accent-rose)]">
            {formatNumber(gov.total_raw_records)}
          </div>
          <div className="mt-1 text-[11px] text-ink-muted">Across 9 immutable Olist CSV files</div>
        </GlassCard>
      </div>

      {/* Interactive Star Schema ER Diagram */}
      <GlassCard
        title="Analytical Star Schema & Relational Lineage"
        subtitle="Click any fact or dimension table to inspect grain, primary key, and cardinalities"
        badge={<StatusBadge variant="gold">Interactive ER Model</StatusBadge>}
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="overflow-x-auto lg:col-span-8">
            <svg viewBox="0 0 880 310" className="h-72 min-w-[660px] w-full" role="img" aria-label="Star schema ER diagram">
              {/* Edges */}
              {gov.er_model.edges.map((e, i) => {
                const a = ER_COORDS[e.from];
                const b = ER_COORDS[e.to];
                if (!a || !b) return null;
                const x1 = a.x + 95;
                const y1 = a.y + 30;
                const x2 = b.x + 95;
                const y2 = b.y + 30;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                return (
                  <g key={i}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(201,164,92,0.42)" strokeWidth={1.6} strokeDasharray="4 3" />
                    <rect x={mx - 18} y={my - 9} width={36} height={18} rx={6} fill="#100D12" stroke="rgba(216,143,166,0.4)" />
                    <text x={mx} y={my + 4} textAnchor="middle" fill="#ECADC0" fontSize={10} fontWeight={600}>
                      {e.cardinality}
                    </text>
                  </g>
                );
              })}

              {/* Nodes */}
              {gov.er_model.nodes.map((node) => {
                const pos = ER_COORDS[node.id];
                if (!pos) return null;
                const isSel = selectedErNode === node.id;
                const isFact = node.kind === "fact";
                return (
                  <g
                    key={node.id}
                    onClick={() => setSelectedErNode(node.id)}
                    style={{ cursor: "pointer" }}
                  >
                    <rect
                      x={pos.x}
                      y={pos.y}
                      width={190}
                      height={60}
                      rx={12}
                      fill={isSel ? "#251E2B" : "#151118"}
                      stroke={isSel ? "#ECADC0" : isFact ? "#C9A45C" : "rgba(248,245,240,0.22)"}
                      strokeWidth={isSel ? 2.2 : 1.3}
                    />
                    <text x={pos.x + 12} y={pos.y + 22} fill={isFact ? "#E8D2A0" : "#F8F5F0"} fontSize={12} fontWeight={700}>
                      {node.label}
                    </text>
                    <text x={pos.x + 12} y={pos.y + 39} fill="#A1A1AA" fontSize={10}>
                      {formatNumber(node.rows)} rows · {node.kind.toUpperCase()}
                    </text>
                    <text x={pos.x + 12} y={pos.y + 52} fill="#D88FA6" fontSize={9}>
                      PK: {node.pk}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-4 text-xs lg:col-span-4">
            <div className="flex items-center gap-2 font-semibold text-[var(--accent-gold)]">
              <GitBranch className="h-4 w-4" />
              Selected Entity: {activeNode.label}
            </div>
            <dl className="mt-3 space-y-2">
              <div><dt className="text-ink-muted">Table Classification</dt><dd className="font-semibold uppercase text-ink-primary">{activeNode.kind} Table</dd></div>
              <div><dt className="text-ink-muted">Preserved Granularity</dt><dd className="text-ink-primary">{activeNode.grain}</dd></div>
              <div><dt className="text-ink-muted">Primary Key</dt><dd className="font-mono text-[var(--accent-rose)]">{activeNode.pk}</dd></div>
              <div><dt className="text-ink-muted">Record Count</dt><dd className="tabular-nums font-semibold text-ink-primary">{formatNumber(activeNode.rows)}</dd></div>
            </dl>
          </div>
        </div>
      </GlassCard>

      {/* Data Quality Rule Registry */}
      <GlassCard
        title="Data Quality Rule Registry"
        subtitle="16 automated validation rules measured directly against raw source tables (unmodified)"
        actions={
          <div className="flex flex-wrap gap-1 text-xs">
            {["All", "Critical", "High", "Medium", "Low", "Info"].map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  severityFilter === sev
                    ? "border-[var(--accent-rose)] bg-[var(--accent-rose)]/20 text-ink-primary"
                    : "border-[var(--border-subtle)] text-ink-muted"
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        }
      >
        <div className="max-h-96 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--bg-elevated)]">
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-ink-muted">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Rule & Definition</th>
                <th className="py-2 pr-3">Source Table / Field</th>
                <th className="py-2 pr-3">Severity</th>
                <th className="py-2 pr-3 text-right">Affected</th>
                <th className="py-2 pr-3 text-right">Pass Rate</th>
                <th className="py-2">Remediation Strategy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredRules.map((r) => (
                <tr key={r.id} className="align-top hover:bg-white/[0.03]">
                  <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--accent-gold)]">{r.id}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-ink-primary">{r.rule_name}</div>
                    <div className="mt-0.5 text-[11px] text-ink-muted">{r.business_definition}</div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px]">
                    <div className="text-ink-primary">{r.dataset}</div>
                    <div className="text-ink-muted">{r.target_field}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <StatusBadge variant={severityBadge(r.severity)}>{r.severity}</StatusBadge>
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{formatNumber(r.affected_records)}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums font-semibold">{r.pass_rate.toFixed(2)}%</td>
                  <td className="py-2.5 text-[11px] text-ink-secondary">{r.recommended_remediation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Schema Data Dictionary & Transformation Audit */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <GlassCard
          className="lg:col-span-7"
          title="Source Data Dictionary & Null Profiling"
          subtitle={activeSchema?.description}
          actions={
            <select
              aria-label="Select source dataset table"
              value={selectedTable}
              onChange={(e) => setSelectedTable(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-ink-primary"
            >
              {gov.schema_catalog.map((s) => (
                <option key={s.file} value={s.file}>
                  {s.file} ({formatNumber(s.row_count)} rows)
                </option>
              ))}
            </select>
          }
        >
          {activeSchema && (
            <div className="overflow-x-auto text-xs">
              <div className="mb-2 text-[11px] text-ink-muted">
                Primary Key: <code className="text-[var(--accent-rose)]">{activeSchema.primary_key}</code> ·{" "}
                {activeSchema.column_count} columns
              </div>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-ink-muted">
                    <th className="py-1.5 pr-3">Column</th>
                    <th className="py-1.5 pr-3">Type</th>
                    <th className="py-1.5 pr-3 text-right">Nulls</th>
                    <th className="py-1.5 pr-3 text-right">Null %</th>
                    <th className="py-1.5 text-right">Distinct</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {activeSchema.columns.map((c) => (
                    <tr key={c.column}>
                      <td className="py-1.5 pr-3 font-mono text-ink-primary">{c.column}</td>
                      <td className="py-1.5 pr-3 text-ink-muted">{c.type}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{formatNumber(c.null_count)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{c.null_pct}%</td>
                      <td className="py-1.5 text-right tabular-nums">{formatNumber(c.distinct_count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard className="lg:col-span-5" title="ETL Transformation Audit Log" subtitle="Explicit separation of source defects vs deterministic preprocessing">
          <div className="space-y-3 text-xs">
            {gov.transformations.map((t) => (
              <div key={t.id} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--accent-gold)]">{t.step}</span>
                  <span className="font-mono text-[10px] text-ink-muted">{t.id}</span>
                </div>
                <div className="mt-1 text-[11px] text-ink-primary">{t.transformation}</div>
                <div className="mt-1 text-[11px] text-ink-muted">Why: {t.reason}</div>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      <MethodNote title="Governance Immutability Principle">
        Original CSV datasets in <code>datasets/</code> remain strictly unmodified. Every quality metric above is
        measured directly on raw records before preprocessing, ensuring data defects are never masked.
      </MethodNote>
    </div>
  );
};
