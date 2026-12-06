import * as duckdb from "@duckdb/duckdb-wasm";

export interface SqlQueryResult {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  elapsedMs: number;
  truncated: boolean;
}

const PARQUET_TABLES = [
  "fact_orders",
  "fact_order_items",
  "fact_order_payments",
  "fact_order_reviews",
  "dim_customers",
  "dim_products",
  "dim_sellers",
  "dim_geolocation",
] as const;

export type ParquetTableName = (typeof PARQUET_TABLES)[number];

const FORBIDDEN_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|COPY|EXPORT|IMPORT|PRAGMA|SET|INSTALL|LOAD|CALL|READ_CSV|READ_PARQUET|READ_JSON|HTTPFS|GLOB)\b/i;

export function validateReadOnlySql(sql: string): { valid: boolean; reason?: string; sanitized: string } {
  const cleaned = sql.trim().replace(/;+\s*$/, "");
  if (!cleaned) return { valid: false, reason: "Query cannot be empty.", sanitized: "" };
  if (cleaned.includes(";")) {
    return { valid: false, reason: "Only a single read-only SQL statement is permitted.", sanitized: "" };
  }
  if (!/^(SELECT|WITH|DESCRIBE|SHOW|EXPLAIN)\b/i.test(cleaned)) {
    return { valid: false, reason: "Only SELECT, WITH, DESCRIBE, SHOW, and EXPLAIN statements are permitted.", sanitized: "" };
  }
  if (FORBIDDEN_KEYWORDS.test(cleaned) || /https?:\/\//i.test(cleaned)) {
    return {
      valid: false,
      reason: "DDL, DML, system pragmas, and external file/network readers are blocked in read-only mode.",
      sanitized: "",
    };
  }
  return { valid: true, sanitized: cleaned };
}

let dbPromise: Promise<duckdb.AsyncDuckDB> | null = null;

async function getDuckDb(): Promise<duckdb.AsyncDuckDB> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    // Use self-hosted single-threaded MVP WASM bundle for reliable Netlify deployment without COOP/COEP headers
    const mainModule = "/wasm/duckdb-mvp.wasm";
    const mainWorker = "/wasm/duckdb-browser-mvp.worker.js";
    const worker = new Worker(mainWorker);
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    const db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(mainModule);

    const conn = await db.connect();
    try {
      for (const tbl of PARQUET_TABLES) {
        const res = await fetch(`/data/parquet/${tbl}.parquet`);
        if (!res.ok) throw new Error(`Failed to fetch /data/parquet/${tbl}.parquet (${res.status})`);
        const buf = new Uint8Array(await res.arrayBuffer());
        await db.registerFileBuffer(`${tbl}.parquet`, buf);
        await conn.query(`CREATE OR REPLACE VIEW ${tbl} AS SELECT * FROM parquet_scan('${tbl}.parquet')`);
      }
    } finally {
      await conn.close();
    }
    return db;
  })();

  return dbPromise;
}

export async function runReadOnlySql(sql: string, maxRows = 500): Promise<SqlQueryResult> {
  const check = validateReadOnlySql(sql);
  if (!check.valid) throw new Error(check.reason);

  const db = await getDuckDb();
  const conn = await db.connect();
  const t0 = performance.now();
  try {
    const isSelect = /^(SELECT|WITH)\b/i.test(check.sanitized);
    const wrapped = isSelect ? `SELECT * FROM (${check.sanitized}) AS _q LIMIT ${maxRows + 1}` : check.sanitized;
    const arrow = await conn.query(wrapped);
    const columns = arrow.schema.fields.map((f) => f.name);
    const allRows = arrow.toArray().map((row) => {
      const obj: Record<string, unknown> = {};
      for (const col of columns) {
        const val = row[col];
        obj[col] = typeof val === "bigint" ? Number(val) : val;
      }
      return obj;
    });
    const truncated = isSelect && allRows.length > maxRows;
    const rows = truncated ? allRows.slice(0, maxRows) : allRows;
    return {
      columns,
      rows,
      rowCount: rows.length,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      truncated,
    };
  } finally {
    await conn.close();
  }
}

export async function fetchParquetTablePreview(table: ParquetTableName, limit = 5000): Promise<SqlQueryResult> {
  return runReadOnlySql(`SELECT * FROM ${table} LIMIT ${limit}`, limit);
}
