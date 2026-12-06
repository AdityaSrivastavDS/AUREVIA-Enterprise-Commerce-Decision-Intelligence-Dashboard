import type { GlobalFilters } from "@/types/analytics";

export function formatBRL(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  if (compact) {
    const abs = Math.abs(value);
    if (abs >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `R$ ${(value / 1_000).toFixed(1)}K`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(value)
    .replace("BRL", "R$");
}

export function formatNumber(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  if (compact) {
    const abs = Math.abs(value);
    if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  }
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatPct(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  return `${value.toFixed(decimals)}%`;
}

export function formatRating(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  return `${value.toFixed(2)} / 5.0`;
}

export function formatSignedDelta(value: number | null | undefined, suffix = "%"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}${suffix}`;
}

export function downloadCSV(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  metadata?: { title: string; filters: GlobalFilters; notes?: string }
): void {
  const escape = (cell: string | number | boolean | null | undefined) => {
    const str = cell === null || cell === undefined ? "" : String(cell);
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const lines: string[] = [];
  if (metadata) {
    lines.push(`# AUREVIA Enterprise Commerce & Decision Intelligence Report`);
    lines.push(`# Report Title: ${metadata.title}`);
    lines.push(`# Source Dataset: Brazilian E-Commerce Public Dataset by Olist (2016-09-04 to 2018-10-17)`);
    lines.push(`# Generated UTC: ${new Date().toISOString()}`);
    lines.push(
      `# Active Filters: Date=${metadata.filters.startDate}..${metadata.filters.endDate} | States=${
        metadata.filters.states.join("|") || "All"
      } | Categories=${metadata.filters.categories.join("|") || "All"} | Status=${
        metadata.filters.statuses.join("|") || "All"
      } | Payment=${metadata.filters.paymentTypes.join("|") || "All"}`
    );
    if (metadata.notes) lines.push(`# Methodology Note: ${metadata.notes}`);
  }
  lines.push(headers.map(escape).join(","));
  for (const row of rows) {
    lines.push(row.map(escape).join(","));
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function summarizeActiveFilters(filters: GlobalFilters): string[] {
  const badges: string[] = [];
  if (filters.startDate !== "2016-09-04" || filters.endDate !== "2018-10-17") {
    badges.push(`${filters.startDate} → ${filters.endDate}`);
  }
  if (filters.states.length) badges.push(`States: ${filters.states.join(", ")}`);
  if (filters.cities.length) badges.push(`Cities: ${filters.cities.slice(0, 2).join(", ")}${filters.cities.length > 2 ? ` +${filters.cities.length - 2}` : ""}`);
  if (filters.categories.length) badges.push(`Categories: ${filters.categories.length}`);
  if (filters.sellers.length) badges.push(`Sellers: ${filters.sellers.length}`);
  if (filters.statuses.length) badges.push(`Status: ${filters.statuses.join(", ")}`);
  if (filters.paymentTypes.length) badges.push(`Payment: ${filters.paymentTypes.join(", ")}`);
  if (filters.reviewScores.length) badges.push(`Review: ${filters.reviewScores.join(", ")}★`);
  if (filters.searchQuery.trim()) badges.push(`Query: "${filters.searchQuery.trim()}"`);
  return badges;
}
