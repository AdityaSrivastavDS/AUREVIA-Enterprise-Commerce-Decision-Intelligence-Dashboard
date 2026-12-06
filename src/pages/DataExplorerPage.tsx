import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowUpDown, Database, Download, Eye, Play, Terminal } from "lucide-react";
import { GlassCard, MethodNote, PageHeader, StatusBadge } from "@/components/ui/Primitives";
import {
  fetchParquetTablePreview,
  runReadOnlySql,
  type ParquetTableName,
  type SqlQueryResult,
} from "@/services/duckdbService";
import { useDashboardStore } from "@/store/useDashboardStore";
import { downloadCSV, formatNumber } from "@/utils/formatters";

const TABLES: Array<{ name: ParquetTableName; label: string; rows: number }> = [
  { name: "fact_orders", label: "fact_orders (Order Grain)", rows: 99441 },
  { name: "fact_order_items", label: "fact_order_items (Item Grain)", rows: 112650 },
  { name: "fact_order_payments", label: "fact_order_payments (Payment Grain)", rows: 103886 },
  { name: "fact_order_reviews", label: "fact_order_reviews (Review Grain)", rows: 99224 },
  { name: "dim_customers", label: "dim_customers", rows: 99441 },
  { name: "dim_products", label: "dim_products", rows: 32951 },
  { name: "dim_sellers", label: "dim_sellers", rows: 3095 },
  { name: "dim_geolocation", label: "dim_geolocation (ZIP Centroids)", rows: 19015 },
];

const SQL_PRESETS = [
  {
    label: "Financial Reconciliation by Status",
    sql: `SELECT order_status, COUNT(*) AS orders, ROUND(SUM(total_gmv),2) AS gmv, ROUND(SUM(total_freight),2) AS freight, ROUND(SUM(total_payment_value),2) AS payments
FROM fact_orders
GROUP BY order_status
ORDER BY orders DESC`,
  },
  {
    label: "Top 15 Interstate Late Corridors",
    sql: `SELECT s.seller_state, o.customer_state, COUNT(*) AS orders,
       ROUND(100.0 * SUM(o.is_late) / COUNT(*), 2) AS late_pct,
       ROUND(AVG(o.total_delivery_days), 1) AS avg_days
FROM fact_orders o
JOIN dim_sellers s ON o.primary_seller_id = s.seller_id
WHERE o.is_delivered = 1 AND o.is_late IS NOT NULL
GROUP BY 1, 2
HAVING COUNT(*) >= 100
ORDER BY late_pct DESC
LIMIT 15`,
  },
  {
    label: "Top 15 Categories by Item GMV",
    sql: `SELECT product_category_display AS category, COUNT(*) AS items,
       COUNT(DISTINCT order_id) AS orders,
       ROUND(SUM(price), 2) AS gmv,
       ROUND(AVG(price), 2) AS avg_price
FROM fact_order_items
GROUP BY 1
ORDER BY gmv DESC
LIMIT 15`,
  },
];

export const DataExplorerPage: React.FC = () => {
  const filters = useDashboardStore((s) => s.filters);

  const [selectedTable, setSelectedTable] = useState<ParquetTableName>("fact_orders");
  const [tableData, setTableData] = useState<SqlQueryResult | null>(null);
  const [loadingTable, setLoadingTable] = useState(false);
  const [tableErr, setTableErr] = useState<string | null>(null);

  const [globalSearch, setGlobalSearch] = useState("");
  const [colFilterName, setColFilterName] = useState<string>("");
  const [colFilterVal, setColFilterVal] = useState<string>("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [showColPicker, setShowColPicker] = useState(false);

  // SQL Playground state
  const [sqlInput, setSqlInput] = useState(SQL_PRESETS[0].sql);
  const [sqlResult, setSqlResult] = useState<SqlQueryResult | null>(null);
  const [sqlLoading, setSqlLoading] = useState(false);
  const [sqlError, setSqlError] = useState<string | null>(null);

  const tableContainerRef = useRef<HTMLDivElement | null>(null);

  const loadTable = async (tbl: ParquetTableName) => {
    setLoadingTable(true);
    setTableErr(null);
    setSorting([]);
    setColumnVisibility({});
    setColFilterName("");
    setColFilterVal("");
    try {
      const res = await fetchParquetTablePreview(tbl, 3000);
      setTableData(res);
    } catch (e) {
      setTableErr(e instanceof Error ? e.message : "Failed to load Parquet table via DuckDB-Wasm");
    } finally {
      setLoadingTable(false);
    }
  };

  useEffect(() => {
    loadTable(selectedTable);
  }, [selectedTable]);

  const filteredRows = useMemo(() => {
    if (!tableData) return [];
    const q = globalSearch.trim().toLowerCase();
    const cf = colFilterVal.trim().toLowerCase();
    return tableData.rows.filter((row) => {
      if (colFilterName && cf) {
        const val = String(row[colFilterName] ?? "").toLowerCase();
        if (!val.includes(cf)) return false;
      }
      if (q) {
        return Object.values(row).some((v) => String(v ?? "").toLowerCase().includes(q));
      }
      return true;
    });
  }, [tableData, globalSearch, colFilterName, colFilterVal]);

  const columns = useMemo<ColumnDef<Record<string, unknown>>[]>(() => {
    if (!tableData) return [];
    return tableData.columns.map((col) => ({
      id: col,
      accessorKey: col,
      header: col,
      cell: (info) => {
        const v = info.getValue();
        if (v === null || v === undefined) return <span className="text-ink-muted italic">null</span>;
        if (v instanceof Date) return v.toISOString().slice(0, 19).replace("T", " ");
        return String(v);
      },
    }));
  }, [tableData]);

  const table = useReactTable({
    data: filteredRows,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const { rows } = table.getRowModel();
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 34,
    overscan: 14,
  });

  const fieldStats = useMemo(() => {
    if (!tableData || filteredRows.length === 0) return [];
    return tableData.columns.slice(0, 8).map((col) => {
      let nulls = 0;
      const distinct = new Set<string>();
      for (const r of filteredRows) {
        const v = r[col];
        if (v === null || v === undefined || v === "") nulls += 1;
        else if (distinct.size < 500) distinct.add(String(v));
      }
      const sampleVal = filteredRows.find((r) => r[col] !== null && r[col] !== undefined)?.[col];
      return {
        col,
        type: typeof sampleVal,
        nullPct: ((nulls * 100) / filteredRows.length).toFixed(1),
        distinct: distinct.size >= 500 ? "500+" : String(distinct.size),
      };
    });
  }, [tableData, filteredRows]);

  const executeSql = async () => {
    setSqlLoading(true);
    setSqlError(null);
    try {
      const res = await runReadOnlySql(sqlInput, 500);
      setSqlResult(res);
    } catch (e) {
      setSqlError(e instanceof Error ? e.message : "SQL execution error");
    } finally {
      setSqlLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Virtualized Table & In-Browser DuckDB-Wasm"
        title="Advanced Data Explorer & SQL Playground"
        description="Inspect compressed Apache Parquet star-schema tables with virtualized scrolling, multi-column filtering, field statistics, CSV export, and self-hosted read-only SQL."
        actions={
          tableData && (
            <button
              type="button"
              onClick={() =>
                downloadCSV(
                  `aurevia-${selectedTable}.csv`,
                  tableData.columns,
                  filteredRows.map((r) => tableData.columns.map((c) => r[c] as string | number | boolean | null)),
                  { title: `Data Explorer Export — ${selectedTable}`, filters }
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/12 px-3 py-1.5 text-xs font-medium text-ink-primary"
            >
              <Download className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
              Export Filtered CSV ({formatNumber(filteredRows.length)})
            </button>
          )
        }
      />

      {/* Table Selector & Controls */}
      <GlassCard
        title="Star Schema Parquet Explorer"
        subtitle="Loads 3,000-row Parquet sample per table via self-hosted DuckDB-Wasm and virtualizes DOM rows"
        badge={<StatusBadge variant="gold"><Database className="h-3 w-3" /> Apache Parquet + TanStack Virtual</StatusBadge>}
      >
        <div className="mb-4 flex flex-wrap items-center gap-2.5 text-xs">
          <select
            aria-label="Select Parquet table"
            value={selectedTable}
            onChange={(e) => setSelectedTable(e.target.value as ParquetTableName)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-medium text-ink-primary"
          >
            {TABLES.map((t) => (
              <option key={t.name} value={t.name}>
                {t.label} — {formatNumber(t.rows)} total rows
              </option>
            ))}
          </select>

          <input
            type="search"
            placeholder="Search across visible rows..."
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            className="w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-ink-primary"
          />

          {tableData && (
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Filter specific column"
                value={colFilterName}
                onChange={(e) => setColFilterName(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-ink-primary"
              >
                <option value="">Column filter...</option>
                {tableData.columns.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              {colFilterName && (
                <input
                  type="text"
                  placeholder={`Match ${colFilterName}...`}
                  value={colFilterVal}
                  onChange={(e) => setColFilterVal(e.target.value)}
                  className="w-36 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-ink-primary"
                />
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowColPicker((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-ink-secondary hover:text-ink-primary"
          >
            <Eye className="h-3.5 w-3.5" /> Columns
          </button>

          {tableData && (
            <span className="ml-auto text-[11px] text-ink-muted">
              Showing {formatNumber(filteredRows.length)} rows · Loaded in {tableData.elapsedMs}ms
            </span>
          )}
        </div>

        {showColPicker && tableData && (
          <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-[11px]">
            {table.getAllLeafColumns().map((col) => (
              <label key={col.id} className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={col.getIsVisible()}
                  onChange={col.getToggleVisibilityHandler()}
                  className="accent-[#D88FA6]"
                />
                <span className="font-mono">{col.id}</span>
              </label>
            ))}
          </div>
        )}

        {/* Field-level quick statistics */}
        {fieldStats.length > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {fieldStats.map((fs) => (
              <div key={fs.col} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-2 text-[10px]">
                <div className="truncate font-mono font-semibold text-[var(--accent-gold)]" title={fs.col}>{fs.col}</div>
                <div className="mt-0.5 text-ink-muted">{fs.type} · {fs.nullPct}% null · {fs.distinct} uniq</div>
              </div>
            ))}
          </div>
        )}

        {loadingTable ? (
          <div className="flex h-72 items-center justify-center text-xs text-ink-muted">
            Initializing self-hosted DuckDB-Wasm and scanning Parquet buffer...
          </div>
        ) : tableErr ? (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-[var(--status-negative)]">
            {tableErr}
          </div>
        ) : (
          <div
            ref={tableContainerRef}
            className="h-80 overflow-auto rounded-xl border border-[var(--border-subtle)]"
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--bg-elevated)]">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id} className="border-b border-[var(--border-subtle)]">
                    {hg.headers.map((header) => (
                      <th
                        key={header.id}
                        onClick={header.column.getToggleSortingHandler()}
                        className="cursor-pointer select-none whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted hover:text-ink-primary"
                      >
                        <span className="inline-flex items-center gap-1">
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </span>
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: "relative" }}>
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const row = rows[vRow.index];
                  return (
                    <tr
                      key={row.id}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      className="flex border-b border-[var(--border-subtle)] hover:bg-white/[0.03]"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          className="w-40 shrink-0 truncate px-3 py-2 font-mono text-[11px] text-ink-secondary"
                          title={String(cell.getValue() ?? "")}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Read-only SQL Analytics Playground */}
      <GlassCard
        title="Read-Only SQL Analytics Playground (DuckDB-Wasm)"
        subtitle="Query full star-schema Parquet tables directly in browser memory (`SELECT`, `WITH`, `DESCRIBE`, `SHOW` only; max 500 rows)"
        badge={<StatusBadge variant="rose"><Terminal className="h-3 w-3" /> Sandboxed Read-Only SQL</StatusBadge>}
      >
        <div className="mb-3 flex flex-wrap gap-1.5">
          {SQL_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setSqlInput(p.sql)}
              className="rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-ink-muted hover:border-[var(--accent-gold)]/50 hover:text-ink-primary"
            >
              {p.label}
            </button>
          ))}
        </div>

        <textarea
          aria-label="Read-only SQL query editor"
          rows={5}
          value={sqlInput}
          onChange={(e) => setSqlInput(e.target.value)}
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[#09090B]/90 p-3 font-mono text-xs text-[#E8D2A0] focus:border-[var(--accent-rose)] focus:outline-none"
        />

        <div className="mt-2.5 flex items-center justify-between">
          <span className="text-[11px] text-ink-muted">
            Available views: <code>fact_orders</code>, <code>fact_order_items</code>, <code>fact_order_payments</code>,{" "}
            <code>fact_order_reviews</code>, <code>dim_customers</code>, <code>dim_products</code>,{" "}
            <code>dim_sellers</code>, <code>dim_geolocation</code>
          </span>
          <button
            type="button"
            disabled={sqlLoading}
            onClick={executeSql}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#C9A45C] to-[#D88FA6] px-4 py-1.5 text-xs font-semibold text-[#100D12] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {sqlLoading ? "Running..." : "Run Query"}
          </button>
        </div>

        {sqlError && (
          <div role="alert" className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-[var(--status-negative)]">
            {sqlError}
          </div>
        )}

        {sqlResult && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-ink-muted">
              <span>
                Returned {sqlResult.rowCount} rows in {sqlResult.elapsedMs}ms
                {sqlResult.truncated ? " (capped at 500 rows)" : ""}
              </span>
              <button
                type="button"
                onClick={() =>
                  downloadCSV(
                    "aurevia-sql-result.csv",
                    sqlResult.columns,
                    sqlResult.rows.map((r) => sqlResult.columns.map((c) => r[c] as string | number | boolean | null)),
                    { title: "DuckDB-Wasm SQL Playground Export", filters }
                  )
                }
                className="text-[var(--accent-gold)] hover:underline"
              >
                Export Query CSV
              </button>
            </div>
            <div className="max-h-72 overflow-auto rounded-xl border border-[var(--border-subtle)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-[var(--bg-elevated)]">
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-ink-muted">
                    {sqlResult.columns.map((c) => (
                      <th key={c} className="whitespace-nowrap px-3 py-2">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {sqlResult.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-white/[0.03]">
                      {sqlResult.columns.map((c) => (
                        <td key={c} className="whitespace-nowrap px-3 py-1.5 font-mono text-[11px] text-ink-secondary">
                          {r[c] === null || r[c] === undefined ? "null" : String(r[c])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </GlassCard>

      <MethodNote title="Self-Hosted WASM & Virtualization">
        DuckDB-Wasm runs strictly inside the client browser using self-hosted assets in <code>/wasm/</code>. DDL/DML
        statements, system pragmas, and external HTTP file readers are blocked, and DOM tables are virtualized via
        TanStack Virtual so large datasets never overwhelm browser memory.
      </MethodNote>
    </div>
  );
};
