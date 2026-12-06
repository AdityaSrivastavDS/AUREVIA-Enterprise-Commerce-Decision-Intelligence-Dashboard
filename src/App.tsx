import { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { DataErrorPanel, SkeletonCard } from "@/components/ui/Primitives";
import { useBootstrapData, useFilteredAnalytics } from "@/hooks/useAnalytics";
import { useDashboardStore } from "@/store/useDashboardStore";
import { ExecutiveOverviewPage } from "@/pages/ExecutiveOverviewPage";

// Route-based lazy loading so initial Executive boot avoids heavy 3D, DuckDB-Wasm, or large domain payloads
const RevenueIntelligencePage = lazy(() =>
  import("@/pages/RevenueIntelligencePage").then((m) => ({ default: m.RevenueIntelligencePage }))
);
const CustomerIntelligencePage = lazy(() =>
  import("@/pages/CustomerIntelligencePage").then((m) => ({ default: m.CustomerIntelligencePage }))
);
const ProductIntelligencePage = lazy(() =>
  import("@/pages/ProductIntelligencePage").then((m) => ({ default: m.ProductIntelligencePage }))
);
const SellerPerformancePage = lazy(() =>
  import("@/pages/SellerPerformancePage").then((m) => ({ default: m.SellerPerformancePage }))
);
const LogisticsFulfillmentPage = lazy(() =>
  import("@/pages/LogisticsFulfillmentPage").then((m) => ({ default: m.LogisticsFulfillmentPage }))
);
const PaymentIntelligencePage = lazy(() =>
  import("@/pages/PaymentIntelligencePage").then((m) => ({ default: m.PaymentIntelligencePage }))
);
const CustomerExperiencePage = lazy(() =>
  import("@/pages/CustomerExperiencePage").then((m) => ({ default: m.CustomerExperiencePage }))
);
const GeographicIntelligencePage = lazy(() =>
  import("@/pages/GeographicIntelligencePage").then((m) => ({ default: m.GeographicIntelligencePage }))
);
const DataGovernancePage = lazy(() =>
  import("@/pages/DataGovernancePage").then((m) => ({ default: m.DataGovernancePage }))
);
const PredictiveIntelligencePage = lazy(() =>
  import("@/pages/PredictiveIntelligencePage").then((m) => ({ default: m.PredictiveIntelligencePage }))
);
const DecisionIntelligencePage = lazy(() =>
  import("@/pages/DecisionIntelligencePage").then((m) => ({ default: m.DecisionIntelligencePage }))
);
const DataExplorerPage = lazy(() =>
  import("@/pages/DataExplorerPage").then((m) => ({ default: m.DataExplorerPage }))
);
const MethodologyAboutPage = lazy(() =>
  import("@/pages/MethodologyAboutPage").then((m) => ({ default: m.MethodologyAboutPage }))
);

function RouteSkeleton() {
  return (
    <div className="space-y-4">
      <SkeletonCard height="h-28" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SkeletonCard height="h-80" />
        <SkeletonCard height="h-80" />
      </div>
    </div>
  );
}

export function App() {
  const theme = useDashboardStore((s) => s.theme);
  const hydrateFromUrl = useDashboardStore((s) => s.hydrateFromUrl);
  const { data: bootstrap, loading, error } = useBootstrapData();
  const { filtered, computing, workerError } = useFilteredAnalytics();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    hydrateFromUrl();
  }, [hydrateFromUrl]);

  return (
    <BrowserRouter>
      <AppShell bootstrap={bootstrap} computing={computing}>
        {workerError && (
          <div className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-[var(--status-warning)]">
            Filter computation notice: {workerError}. Displaying baseline values.
          </div>
        )}
        {loading ? (
          <RouteSkeleton />
        ) : error || !bootstrap ? (
          <DataErrorPanel
            message={error || "Required analytical asset /data/executive_bootstrap.json could not be loaded."}
            onRetry={() => window.location.reload()}
          />
        ) : (
          <Suspense fallback={<RouteSkeleton />}>
            <Routes>
              <Route
                path="/"
                element={<ExecutiveOverviewPage bootstrap={bootstrap} filtered={filtered} computing={computing} />}
              />
              <Route
                path="/revenue"
                element={<RevenueIntelligencePage bootstrap={bootstrap} filtered={filtered} />}
              />
              <Route path="/customers" element={<CustomerIntelligencePage />} />
              <Route path="/products" element={<ProductIntelligencePage />} />
              <Route path="/sellers" element={<SellerPerformancePage />} />
              <Route path="/logistics" element={<LogisticsFulfillmentPage />} />
              <Route path="/payments" element={<PaymentIntelligencePage />} />
              <Route path="/experience" element={<CustomerExperiencePage />} />
              <Route path="/geography" element={<GeographicIntelligencePage />} />
              <Route path="/governance" element={<DataGovernancePage bootstrap={bootstrap} />} />
              <Route path="/predictive" element={<PredictiveIntelligencePage />} />
              <Route path="/decision" element={<DecisionIntelligencePage bootstrap={bootstrap} />} />
              <Route path="/explorer" element={<DataExplorerPage />} />
              <Route path="/methodology" element={<MethodologyAboutPage bootstrap={bootstrap} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        )}
      </AppShell>
    </BrowserRouter>
  );
}

export default App;
