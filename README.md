# AUREVIA — Enterprise Commerce & Decision Intelligence Dashboard

> **Transforming marketplace data into strategic business decisions.**  
> An independent, production-grade enterprise analytics & decision intelligence platform powered by the **Brazilian E-Commerce Public Dataset by Olist**.

**Project Developer:** Aditya Srivastav  
**Disclaimer:** AUREVIA is an independent analytical portfolio case study. It is not an official Olist product or affiliated with Olist Serviços Digitais Ltda.

---

## 1. Executive Problem Statement & Objectives

Marketplace platforms generate multi-grain relational telemetry spanning orders, item baskets, split payment authorizations, customer satisfaction reviews, seller networks, and raw geographic samples. Naive SQL joins or uncleaned datasets systematically distort revenue, double-count multi-seller orders, mask repeat customers, and inject spatial/timestamp errors into executive reporting.

**AUREVIA** solves this with a consulting-grade architecture combining:
- **Strict Star-Schema Granularity Separation** preventing 1-to-many join inflation across 99,441 orders and 112,650 items
- **Offline ETL & Machine Learning Pipeline** (Python, DuckDB, Polars, PyArrow, scikit-learn) producing ZSTD Apache Parquet tables and zero-copy binary analytical cubes
- **Sub-30ms In-Browser Cross-Filtering** via a dedicated Web Worker operating over typed columnar buffers (`orders_fact.bin`, `items_fact.bin`)
- **Multi-Engine Data Visualization** pairing Apache ECharts, D3.js Sankey diagrams, and Three.js / React Three Fiber 3D geographic mapping (with 2D WebGL fallback)
- **Self-Hosted DuckDB-Wasm SQL Playground** and TanStack Virtual Data Explorer for direct browser querying without a persistent backend server
- **Dual Luxury Theme System**: *Obsidian Luxury* (dark default) and *Pearl Executive* (light mode)

---

## 2. System Architecture

```mermaid
flowchart LR
  subgraph Offline["Offline Python Pipeline (scripts/)"]
    Raw["9 Immutable Olist CSVs (1.55M rows)"] --> EDA["eda_inspect.py"]
    Raw --> ETL["preprocess.py (DuckDB + PyArrow)"]
    ETL --> Parquet["Star Schema Parquet (8 tables)"]
    ETL --> Cubes["Binary Worker Cubes (orders_fact.bin, items_fact.bin)"]
    ETL --> JSONs["Precomputed Domain Summaries & Bootstrap JSON"]
    Parquet --> ML["train_models.py (Chronological ML + PT NLP)"]
    ML --> MLOut["ml_predictions.json & reviews_nlp.json"]
    Parquet & Cubes & JSONs & MLOut --> Val["validate_data.py (Reconciliation Gate)"]
  end

  subgraph Frontend["Static Netlify SPA (React + Vite + TypeScript)"]
    Boot["executive_bootstrap.json (<100 KB)"] --> UI["Executive Command Center"]
    Worker["Web Worker (analytics.worker.ts)"] --> Cross["Global Multi-Dimensional Cross-Filtering"]
    Cubes --> Worker
    UI & Cross --> Views["14 Analytical Workspaces + 3D Brazil Map"]
    Parquet --> Duck["Self-Hosted DuckDB-Wasm (/wasm/)"]
    Duck --> Explorer["Virtualized Data Explorer & Read-Only SQL"]
  end
```

---

## 3. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend Core** | React 18, TypeScript (strict), Vite 5, Tailwind CSS, Zustand, React Router |
| **UI & Motion** | Custom AUREVIA glassmorphism system, Lucide icons, Framer Motion, GSAP |
| **Visualizations** | Apache ECharts 5, D3.js v7 (Sankey), Three.js, React Three Fiber, Drei |
| **In-Browser Data** | Dedicated Web Worker (`TypedArray` cubes), Self-Hosted `@duckdb/duckdb-wasm`, TanStack Table & Virtual |
| **Offline ETL & ML** | Python 3.14, DuckDB, Polars, PyArrow (ZSTD Parquet), scikit-learn, SciPy, NumPy |
| **Testing & Hosting** | Vitest, React Testing Library, Playwright, Netlify Static CDN (`netlify.toml`) |

---

## 4. Dataset Description, Star Schema & Reconciliation

- **Source:** *Brazilian E-Commerce Public Dataset by Olist* (Kaggle, CC BY-NC-SA 4.0)
- **Historical Coverage:** `2016-09-04 21:15:19` to `2018-10-17 17:30:18` (20 complete active commercial months `2017-01` to `2018-08`; `2016-11` has 0 orders; `2018-09`–`2018-10` contain 20 trailing orders).
- **Geography:** Official public-domain IBGE Brazilian federative unit polygons (`27 UFs`).

### Reconciled Baseline Totals (Verified via `scripts/validate_data.py`)

| Metric | Reconciled Value | Source Grain |
| :--- | :--- | :--- |
| **Total Orders** | `99,441` | `olist_orders_dataset.csv` (`order_id`) |
| **Total Line Items** | `112,650` | `olist_order_items_dataset.csv` (`order_id, order_item_id`) |
| **Merchandise Value (GMV)** | `R$ 13,591,643.70` | `SUM(order_items.price)` |
| **Total Freight Charges** | `R$ 2,251,909.54` | `SUM(order_items.freight_value)` |
| **Total Authorized Payments** | `R$ 16,008,872.12` | `SUM(order_payments.payment_value)` (`103,886` rows) |
| **Unique Customers** | `96,096` (`2,997` repeat, `3.12%`) | `DISTINCT customer_unique_id` |
| **Active Sellers** | `3,095` | `olist_sellers_dataset.csv` (`seller_id`) |
| **Reviews** | `99,224` (`40,968` non-empty messages) | `(review_id, order_id)` |
| **Geolocation Centroids** | `19,015` unique ZIP prefixes | Median bounded Brazil coords from `1,000,163` raw rows |

### Star Schema Model
- **Fact Tables:** `fact_orders` (1 row/order), `fact_order_items` (item grain), `fact_order_payments` (payment sequence grain), `fact_order_reviews` (review-order grain).
- **Dimension Tables:** `dim_customers`, `dim_products`, `dim_sellers`, `dim_geolocation`.
- **Financial Accounting Note:** Payments (`R$ 16.01M`) exceed Item GMV + Freight (`R$ 15.84M`) because `609` `unavailable` and `625` `canceled` orders retain `R$ 269,735.11` in authorized payment records despite mostly lacking active line items. GMV excludes seller take-rates and never represents Olist net corporate revenue.

---

## 5. Analytical Workspaces

1. **Executive Command Center** — 12 primary KPIs with sparklines, PoP deltas (`N/A` when unavailable), metric tooltips, click-to-drill-down drawers, and cross-filtering charts.
2. **Revenue Intelligence** — Year → Quarter → Month → Day drill-down, Financial Reconciliation Waterfall, Category Treemap, 80/20 Pareto Curve, and Regional Table.
3. **Customer Intelligence** — `customer_unique_id` identity disambiguation, 6-tier RFM segmentation, M+1 to M+12 Cohort Retention Matrix, Spend Histogram, and High-Value Leaderboard.
4. **Product & Category Intelligence** — Opportunity Matrix (Price vs Review vs GMV), Weight vs Freight Sensitivity, Cross-Category Co-Purchase Pairs, and Top vs Challenged SKUs.
5. **Seller Performance** — Configurable weighted composite scorecard across 3,095 sellers, Performance Quadrant, Side-by-Side Comparison Matrix, and direct vs shared multi-seller attribution.
6. **Logistics & Fulfillment** — Custom D3.js Lifecycle Sankey diagram, stage duration percentiles (excluding 1,359 inverted carrier & 23 inverted delivery rows), State Box Plots, Delay vs Review impact, and Origin-Destination Heatmaps.
7. **Payment Intelligence** — Tender mix, 1x–24x credit card installment curves, multi-payment combinations, and monthly tender evolution.
8. **Customer Experience** — Actual 1–5 star ratings vs Portuguese TF-IDF Logistic Regression sentiment (`ROC-AUC 0.9742`), complaint theme detection, top Portuguese bigrams with English glosses, and verified review excerpts.
9. **Geographic Intelligence (3D & 2D)** — Extruded Three.js / R3F 3D map of Brazil with animated origin-destination flow arcs and instant 2D ECharts choropleth fallback.
10. **Data Quality & Governance** — 16-rule Data Quality Registry (`97.97%+` structural health), interactive ER diagram, column null profiling, and Transformation Audit Log.
11. **Predictive Intelligence** — Chronologically validated offline ML models with baseline benchmarks, calibration curves, permutation importance, and state slices.
12. **Decision Intelligence & What-If Simulator** — Grounded deterministic Q&A assistant, structured consulting insights, and hypothetical scenario simulation.
13. **Data Explorer & SQL Playground** — TanStack Virtual 3,000-row Parquet browser + self-hosted read-only DuckDB-Wasm SQL editor.
14. **Methodology & About** — Attribution, KPI dictionary, architecture, and limitations.

---

## 6. Machine Learning Evaluation (Chronological Holdouts)

- **Delivery Delay Risk (`HistGradientBoosting` vs Baselines, Train ≤ `2018-04-30`, Test `2018-05`–`2018-08`):** Test `ROC-AUC = 0.7081` (vs `0.50` majority baseline), using strictly pre-dispatch features (no target leakage).
- **Dissatisfaction Risk (1–2★):** Checkout-only features achieve `ROC-AUC = 0.6217`; adding post-delivery transit & delay features lifts `ROC-AUC = 0.7090`.
- **Portuguese Review Sentiment (`TF-IDF + LogisticRegression`):** Chronological test `ROC-AUC = 0.9742` evaluated strictly on the `40,968` populated Portuguese review comments.
- **Daily Order Volume Forecaster (`Ridge Calendar + Lag`):** 90-day chronological holdout achieves `MAE = 36.28` orders/day.
- **Seller Operational Anomaly Detection (`IsolationForest`):** Identifies statistical outlier sellers across late rate, low review share, cancel rate, handover hours, and freight ratio.

---

## 7. Local Setup & Offline Data Pipeline

### Prerequisites
- Node.js `>= 20` and npm `>= 10`
- Python `>= 3.11` (for re-running offline ETL / ML scripts; prebuilt artifacts are already included in `public/data/`)

### 1. Re-run Offline ETL & Validation (Optional — Artifacts Prebuilt)
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe scripts/eda_inspect.py
.\.venv\Scripts\python.exe scripts/preprocess.py
.\.venv\Scripts\python.exe scripts/train_models.py
.\.venv\Scripts\python.exe scripts/validate_data.py
```

### 2. Run Frontend Locally
```powershell
npm install
npm run dev
```

### 3. Build & Test
```powershell
npm run typecheck
npm run build
npm test
```

---

## 8. Netlify Deployment Instructions

AUREVIA is preconfigured for zero-backend static deployment on Netlify via `netlify.toml`:
- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **SPA routing:** `/* -> /index.html (200)`
- **Self-hosted WASM:** `/wasm/duckdb-mvp.wasm` and `/wasm/duckdb-browser-mvp.worker.js` are served directly from `public/wasm/` with `Content-Type = application/wasm` and no `COOP/COEP` dependency.

### Option A — GitHub to Netlify CI/CD
1. Push the repository (excluding `.venv/`, `node_modules/`, and optionally `datasets/*.csv` if keeping repo lightweight, while keeping `public/data/`, `public/geography/`, and `public/wasm/`).
2. In Netlify, select **Add new site → Import an existing project → GitHub**.
3. Netlify automatically reads `netlify.toml` (`npm run build` → `dist`). Click **Deploy site**.

### Option B — Manual Netlify CLI / Drag-and-Drop
```bash
npm run build
npx netlify-cli deploy --prod --dir=dist
```

---

## 9. Measured Performance & Quality Verification

All benchmarks below were directly measured on the production Vite build (`vite preview` + headless Chrome via Playwright and Vitest):

- **Initial Executive Boot Transfer:** `767,980 bytes` (~`750 KB`, strictly below the `1.5 MB` target; `executive_bootstrap.json` is `99.3 KB` raw)
- **Initial Production Load Timing (Local Preview):** `domContentLoaded = 285 ms`, `load = 286 ms`
- **Web Worker Cross-Filtering Latency:** `30.7 ms` worker compute across all `99,441` orders & `112,650` items (`434 ms` UI interaction roundtrip, well within the `500 ms` target)
- **Vite Code-Split Chunks (Gzipped):** `index.js` `30.84 kB`, `react-vendor` `53.62 kB`, `motion-vendor` `65.00 kB`, `echarts-vendor` `343.51 kB`; lazy-loaded route chunks (`three-vendor` `232.28 kB`, `d3-vendor` `18.29 kB`, `table-vendor` `24.80 kB`, `DataExplorerPage` `50.33 kB`) defer until visited
- **Automated Verification Suites:**
  - `scripts/validate_data.py`: All Star Schema counts, binary cubes, domain JSONs, and exact financial totals reconciled (`99,441` orders, `112,650` items, `R$ 13,591,643.70` GMV, `R$ 2,251,909.54` freight, `R$ 16,008,872.12` payments)
  - `npm test` (Vitest + React Testing Library): `9 / 9` passed
  - `npm run test:e2e` (Playwright Chrome): `2 / 2` passed across all 14 routes, theme toggling, Web Worker filtering, DuckDB-Wasm Parquet SQL execution, 2D/3D geography fallback, mobile responsiveness, and `0` console/page errors

### Dashboard Preview
- [Executive Command Center — Obsidian Luxury](docs/screenshots/executive-obsidian.png)
- [Executive Command Center — Pearl Executive](docs/screenshots/executive-pearl.png)
- [Geographic Intelligence 3D Map](docs/screenshots/geography-3d.png)
- [Decision Intelligence & What-If Simulator](docs/screenshots/decision-ai.png)

---

## 10. Known Limitations & Future Improvements

- **Known Limitations:** Archive terminates with partial data in Sep–Oct 2018; lacks seller COGS/margins, marketing CAC, customer demographics, carrier route legs, and warehouse stock levels; 58.71% of reviews omit written text.
- **Future Improvements:** Interactive cohort survival curves, seller-level geographic distance breakdown in the Web Worker, and optional serverless Netlify Function connector for external LLM narrative synthesis.
