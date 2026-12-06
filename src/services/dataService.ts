import type {
  CustomersRfmData,
  DimLookup,
  ExecutiveBootstrap,
  FilteredAnalyticsResult,
  GeoSummaryData,
  GlobalFilters,
  LogisticsSummaryData,
  MlPredictionsData,
  PaymentsSummaryData,
  ProductsSummaryData,
  ReviewsNlpData,
  SellersSummaryData,
} from "@/types/analytics";

const jsonCache = new Map<string, Promise<unknown>>();

export async function fetchJsonAsset<T>(path: string): Promise<T> {
  const cached = jsonCache.get(path);
  if (cached) return cached as Promise<T>;
  const promise = (async () => {
    const res = await fetch(path);
    if (!res.ok) {
      throw new Error(`Analytical asset missing or unreadable (${res.status}): ${path}`);
    }
    return (await res.json()) as T;
  })();
  jsonCache.set(path, promise);
  return promise;
}

export const loadBootstrap = () => fetchJsonAsset<ExecutiveBootstrap>("/data/executive_bootstrap.json");
export const loadDimLookup = () => fetchJsonAsset<DimLookup>("/data/dim_lookup.json");
export const loadCustomersRfm = () => fetchJsonAsset<CustomersRfmData>("/data/customers_rfm.json");
export const loadProductsSummary = () => fetchJsonAsset<ProductsSummaryData>("/data/products_summary.json");
export const loadSellersSummary = () => fetchJsonAsset<SellersSummaryData>("/data/sellers_summary.json");
export const loadLogisticsSummary = () => fetchJsonAsset<LogisticsSummaryData>("/data/logistics_summary.json");
export const loadPaymentsSummary = () => fetchJsonAsset<PaymentsSummaryData>("/data/payments_summary.json");
export const loadGeoSummary = () => fetchJsonAsset<GeoSummaryData>("/data/geo_summary.json");
export const loadReviewsNlp = () => fetchJsonAsset<ReviewsNlpData>("/data/reviews_nlp.json");
export const loadMlPredictions = () => fetchJsonAsset<MlPredictionsData>("/data/ml_predictions.json");
export const loadBrazilGeoJson = () => fetchJsonAsset<GeoJSON.FeatureCollection>("/geography/brazil_states.geojson");

// Singleton Web Worker client for sub-30ms global cross-filtering
let workerInstance: Worker | null = null;
let reqCounter = 0;
const pending = new Map<number, { resolve: (val: FilteredAnalyticsResult) => void; reject: (err: Error) => void }>();

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL("../workers/analytics.worker.ts", import.meta.url), {
      type: "module",
    });
    workerInstance.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: FilteredAnalyticsResult; error?: string }>) => {
      const handler = pending.get(e.data.id);
      if (!handler) return;
      pending.delete(e.data.id);
      if (e.data.ok && e.data.result) {
        handler.resolve(e.data.result);
      } else if (e.data.ok) {
        // Warmup ack
      } else {
        handler.reject(new Error(e.data.error || "Analytics worker error"));
      }
    };
    workerInstance.onerror = (err) => {
      for (const [, h] of pending) h.reject(new Error(err.message || "Worker runtime error"));
      pending.clear();
    };
  }
  return workerInstance;
}

export function warmupAnalyticsWorker(): void {
  if (typeof Worker === "undefined") return;
  try {
    const w = getWorker();
    w.postMessage({ id: ++reqCounter, type: "WARMUP" });
  } catch {
    // Graceful no-op in non-worker test environments
  }
}

export function queryAnalyticsWorker(filters: GlobalFilters): Promise<FilteredAnalyticsResult> {
  if (typeof Worker === "undefined") {
    return Promise.reject(new Error("Web Workers unavailable in this environment"));
  }
  return new Promise((resolve, reject) => {
    const w = getWorker();
    const id = ++reqCounter;
    pending.set(id, { resolve, reject });
    w.postMessage({ id, type: "QUERY", filters });
  });
}
