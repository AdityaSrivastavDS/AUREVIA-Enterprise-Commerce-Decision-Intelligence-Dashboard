export type ThemeMode = "obsidian" | "pearl";

export interface GlobalFilters {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  states: string[];
  cities: string[];
  categories: string[];
  sellers: string[];
  statuses: string[];
  paymentTypes: string[];
  reviewScores: number[];
  searchQuery: string;
}

export interface MonthlyPoint {
  month: string;
  orders: number;
  unique_customers: number;
  gmv: number;
  freight: number;
  payment: number;
  aov: number;
  avg_review: number;
  on_time_pct: number | null;
  cancel_pct: number;
  items: number;
}

export interface QuarterlyPoint {
  quarter: string;
  orders: number;
  unique_customers: number;
  gmv: number;
  freight: number;
  payment: number;
  aov: number;
}

export interface DailyPoint {
  day: string;
  orders: number;
  gmv: number;
  freight: number;
  payment: number;
}

export interface CategoryMetric {
  slug: string;
  name: string;
  items: number;
  orders: number;
  gmv: number;
  freight: number;
  avg_price: number;
  freight_ratio_pct?: number;
  avg_review?: number;
  on_time_pct?: number;
  yoy_growth_pct?: number | null;
  catalog_skus?: number;
  avg_weight_g?: number;
  avg_volume_cm3?: number;
}

export interface StateMetric {
  state: string;
  name: string;
  region: string;
  orders: number;
  customers: number;
  gmv: number;
  freight: number;
  payment: number;
  avg_review: number;
  on_time_pct: number | null;
  avg_delivery_days?: number;
  late_pct?: number;
  lat?: number;
  lng?: number;
  sellers?: number;
  seller_gmv?: number;
}

export interface StatusMetric {
  status: string;
  orders: number;
  gmv: number;
  freight: number;
  payment: number;
}

export interface DataQualityRule {
  id: string;
  rule_name: string;
  dataset: string;
  target_field: string;
  business_definition: string;
  severity: "Critical" | "High" | "Medium" | "Low" | "Info";
  category: string;
  evaluated_records: number;
  affected_records: number;
  pass_rate: number;
  failure_rate: number;
  recommended_remediation: string;
}

export interface SchemaColumn {
  column: string;
  type: string;
  null_count: number;
  null_pct: number;
  distinct_count: number;
}

export interface SchemaTable {
  file: string;
  table: string;
  description: string;
  primary_key: string;
  row_count: number;
  column_count: number;
  columns: SchemaColumn[];
}

export interface TransformationAudit {
  id: string;
  step: string;
  source: string;
  transformation: string;
  reason: string;
}

export interface StructuredInsight {
  id: string;
  category: string;
  severity: "opportunity" | "risk" | "warning" | "info";
  title: string;
  observation: string;
  supporting_metric: string;
  comparison: string;
  implication: string;
  recommended_action: string;
  limitation: string;
}

export interface ExecutiveBootstrap {
  meta: {
    project: string;
    tagline: string;
    author: string;
    dataset_name: string;
    generated_at_utc: string;
    coverage: {
      purchase_min: string;
      purchase_max: string;
      active_commercial_window: string;
      note: string;
    };
    currency: string;
    currency_symbol: string;
  };
  baseline_kpis: {
    total_gmv: number;
    total_freight: number;
    total_payment: number;
    total_orders: number;
    unique_customers: number;
    repeat_customers: number;
    repeat_purchase_rate: number;
    active_sellers: number;
    total_items: number;
    aov_gmv: number;
    aov_payment: number;
    avg_review_score: number;
    on_time_delivery_rate: number;
    on_time_eligible_orders: number;
    on_time_orders: number;
    late_orders: number;
    cancellation_rate: number;
    canceled_orders: number;
    unavailable_orders: number;
    delivered_orders: number;
    seller_concentration: {
      top10_pct_gmv_share: number;
      top20_pct_gmv_share: number;
      top50_sellers_gmv_share: number;
    };
    pop: {
      current_period: string;
      previous_period: string;
      note: string;
      gmv_pct: number | null;
      payment_pct: number | null;
      orders_pct: number | null;
      customers_pct: number | null;
      aov_pct: number | null;
      freight_pct: number | null;
      review_diff: number | null;
      on_time_diff_pp: number | null;
      cancel_diff_pp: number | null;
    };
  };
  monthly: MonthlyPoint[];
  quarterly: QuarterlyPoint[];
  daily: DailyPoint[];
  top_categories: CategoryMetric[];
  order_statuses: StatusMetric[];
  states: StateMetric[];
  governance: {
    health_score: number;
    completeness_score: number;
    integrity_score: number;
    total_raw_records: number;
    rules: DataQualityRule[];
    schema_catalog: SchemaTable[];
    transformations: TransformationAudit[];
    er_model: {
      nodes: Array<{ id: string; kind: "fact" | "dim"; label: string; grain: string; rows: number; pk: string }>;
      edges: Array<{ from: string; to: string; cardinality: string; fk: string }>;
    };
  };
  insights: StructuredInsight[];
}

export interface DimLookup {
  baseDate: string;
  orderCount: number;
  itemCount: number;
  uniqueCustomerCount: number;
  statuses: string[];
  states: string[];
  cities: string[];
  categories: Array<{ slug: string; label: string }>;
  paymentTypes: string[];
  sellers: Array<{ id: string; short: string; state: string; city: string }>;
  orderLayout: Record<string, { offset: number; dtype: string; length: number }>;
  itemLayout: Record<string, { offset: number; dtype: string; length: number }>;
}

export interface FilteredAnalyticsResult {
  isFiltered: boolean;
  computeTimeMs: number;
  kpis: {
    total_gmv: number;
    total_freight: number;
    total_payment: number;
    total_orders: number;
    unique_customers: number;
    repeat_orders_count: number;
    repeat_customer_rate: number;
    active_sellers: number;
    total_items: number;
    aov_gmv: number;
    avg_review_score: number | null;
    on_time_delivery_rate: number | null;
    on_time_eligible_orders: number;
    late_orders: number;
    cancellation_rate: number;
    canceled_orders: number;
    delivered_orders: number;
    avg_delivery_days: number | null;
    pop: {
      current_period: string | null;
      previous_period: string | null;
      gmv_pct: number | null;
      orders_pct: number | null;
      aov_pct: number | null;
      review_diff: number | null;
      on_time_diff_pp: number | null;
      cancel_diff_pp: number | null;
    };
  };
  monthly: MonthlyPoint[];
  categories: CategoryMetric[];
  states: Array<{
    state: string;
    orders: number;
    gmv: number;
    freight: number;
    payment: number;
    avg_review: number | null;
    on_time_pct: number | null;
  }>;
  statuses: StatusMetric[];
  paymentMix: Array<{ type: string; orders: number; payment: number }>;
  reviewDist: Array<{ score: number; orders: number }>;
  topSellers: Array<{ seller_id: string; short: string; state: string; orders: number; gmv: number; freight: number }>;
}

export interface CustomersRfmData {
  snapshot_date: string;
  total_unique_customers: number;
  repeat_customers: number;
  segment_definitions: Array<{ segment: string; rule: string; strategy: string }>;
  segments: Array<{
    segment: string;
    customers: number;
    avg_recency_days: number;
    avg_frequency: number;
    avg_monetary: number;
    total_payment: number;
    total_gmv: number;
    avg_review: number;
  }>;
  frequency_distribution: Array<{ orders: string; customers: number; total_payment: number }>;
  spend_histogram: Array<{ bucket: string; customers: number }>;
  cohorts: Array<{ cohort: string; cohort_size: number; period: number; active_customers: number; retention_pct: number }>;
  top_customers: Array<{
    customer_ref: string;
    customer_unique_id: string;
    state: string;
    city: string;
    frequency: number;
    recency_days: number;
    monetary_payment: number;
    monetary_gmv: number;
    segment: string;
    avg_review: number;
  }>;
}

export interface ProductsSummaryData {
  categories: Required<CategoryMetric>[];
  top_products: Array<{
    product_id: string;
    short_id: string;
    category: string;
    units: number;
    orders: number;
    gmv: number;
    avg_price: number;
    avg_freight: number;
    avg_review: number;
    on_time_pct: number;
    weight_g: number;
  }>;
  challenged_products: ProductsSummaryData["top_products"];
  cross_category_pairs: Array<{ category_a: string; category_b: string; co_orders: number }>;
}

export interface SellerRecord {
  seller_id: string;
  short_id: string;
  state: string;
  city: string;
  primary_category: string;
  orders: number;
  items: number;
  gmv: number;
  freight: number;
  multi_seller_orders: number;
  canceled_orders: number;
  avg_review: number | null;
  reviewed_orders: number;
  eligible_deliveries: number;
  on_time_rate: number | null;
  avg_handover_hrs: number | null;
  avg_delivery_days: number | null;
  solo_avg_review: number | null;
}

export interface SellersSummaryData {
  total_sellers: number;
  methodology: {
    gmv_and_freight: string;
    order_outcomes: string;
    default_weights: { on_time: number; review: number; volume_gmv: number; fulfillment_reliability: number };
  };
  sellers: SellerRecord[];
}

export interface LogisticsSummaryData {
  funnel: {
    total_orders: number;
    approved: number;
    carrier_handover: number;
    delivered: number;
    canceled: number;
    unavailable: number;
    in_progress: number;
  };
  stage_durations: {
    approval_hours: { eligible_n: number; mean: number; median: number; p90: number };
    carrier_handover_hours: { eligible_n: number; mean: number; median: number; p90: number; excluded_inverted: number };
    last_mile_days: { eligible_n: number; mean: number; median: number; p90: number; excluded_inverted: number };
    total_delivery_days: { eligible_n: number; mean: number; median: number; p90: number; mean_estimated_days: number };
  };
  delay_vs_review: Array<{ bucket: string; orders: number; avg_review: number; low_review_pct: number }>;
  state_logistics: Array<{
    state: string;
    orders: number;
    mean_days: number;
    p10: number;
    q1: number;
    median: number;
    q3: number;
    p90: number;
    late_pct: number;
    avg_freight: number;
  }>;
  origin_dest_corridors: Array<{
    seller_state: string;
    customer_state: string;
    orders: number;
    avg_days: number;
    late_pct: number;
    avg_freight: number;
  }>;
  delivery_histogram: Array<{ day: number; orders: number }>;
}

export interface PaymentsSummaryData {
  payment_types: Array<{
    type: string;
    transactions: number;
    orders: number;
    total_value: number;
    avg_value: number;
    avg_installments: number;
  }>;
  installment_curve: Array<{ installments: number; transactions: number; total_value: number; avg_ticket: number }>;
  multi_payment_patterns: Array<{ pattern: string; orders: number; total_value: number; avg_value: number }>;
  monthly_mix: Array<{ month: string; type: string; value: number; tx_count: number }>;
  state_mix: Array<{
    state: string;
    credit_card: number;
    boleto: number;
    voucher: number;
    debit_card: number;
    avg_cc_installments: number;
  }>;
}

export interface GeoSummaryData {
  note: string;
  states: Required<StateMetric>[];
  top_cities: Array<{
    city: string;
    state: string;
    orders: number;
    customers: number;
    gmv: number;
    avg_freight: number;
    avg_delivery_days: number;
    late_pct: number;
    lat: number;
    lng: number;
  }>;
  flows: Array<{
    origin: string;
    destination: string;
    orders: number;
    gmv: number;
    avg_freight: number;
    avg_delivery_days: number;
    late_pct: number;
  }>;
}

export interface ReviewsNlpData {
  methodology: {
    distinction: string;
    comment_coverage: string;
    nlp_model: {
      algorithm: string;
      train_split: string;
      test_split: string;
      test_accuracy: number;
      test_roc_auc: number;
      test_f1_positive: number;
      test_f1_negative: number;
    };
  };
  multi_review_summary: {
    total_review_rows: number;
    unique_orders_reviewed: number;
    orders_with_multiple_reviews: number;
  };
  score_distribution: Array<{ score: number; total: number; with_message: number; with_title: number }>;
  monthly_trend: Array<{ month: string; reviews: number; avg_score: number; positive_pct: number; negative_pct: number }>;
  freight_vs_review: Array<{ bucket: string; orders: number; avg_review: number; negative_pct: number }>;
  complaint_themes: Array<{
    theme: string;
    count: number;
    share_pct: number;
    avg_review_score: number;
    late_order_share_pct: number;
  }>;
  sentiment_vs_actual_score: Array<{
    actual_review_score: number;
    comment_count: number;
    model_positive_pct: number;
    mean_predicted_pos_prob: number;
  }>;
  top_terms: {
    positive: Array<{ term: string; gloss: string; weight: number }>;
    negative: Array<{ term: string; gloss: string; weight: number }>;
  };
  sample_excerpts: Array<{
    review_score: number;
    category: string;
    state: string;
    is_late: boolean;
    comment: string;
    theme: string;
    model_sentiment: string;
    model_pos_prob: number;
  }>;
}

export interface ClassifierEval {
  n_test: number;
  positive_rate: number;
  roc_auc: number;
  pr_auc: number;
  accuracy?: number;
  precision?: number;
  recall?: number;
  f1?: number;
  brier_score: number;
  confusion_matrix?: number[][];
  calibration?: Array<{ predicted_prob: number; observed_rate: number }>;
}

export interface MlPredictionsData {
  methodology_notes: string[];
  delay_risk_model: {
    name: string;
    target: string;
    train_period: string;
    test_period: string;
    models: Record<string, ClassifierEval>;
    feature_importance: Array<{ feature: string; auc_drop: number; std: number }>;
    state_slices: Array<{ state: string; n: number; actual_late_pct: number; mean_pred_prob_pct: number; roc_auc: number }>;
    sample_predictions: Array<{
      order_id: string;
      purchase_date: string;
      origin_state: string;
      dest_state: string;
      category: string;
      distance_km: number;
      estimated_window_days: number;
      predicted_late_prob: number;
      actual_late: boolean;
    }>;
    limitations: string;
  };
  dissatisfaction_model: {
    name: string;
    train_n: number;
    test_n: number;
    pre_delivery_only: ClassifierEval;
    post_delivery_operational: ClassifierEval;
    feature_importance: Array<{ feature: string; auc_drop: number }>;
    finding: string;
  };
  volume_forecaster: {
    name: string;
    train_period: string;
    test_period: string;
    metrics: Record<string, { mae: number; rmse: number; mape_pct: number; r2: number }>;
    test_series: Array<{ day: string; actual: number; ridge_pred: number; naive7_pred: number }>;
  };
  seller_anomaly_detection: {
    name: string;
    evaluated_sellers: number;
    eligibility: string;
    anomaly_count: number;
    sellers: Array<{
      seller_id: string;
      short_id: string;
      state: string;
      city: string;
      orders: number;
      gmv: number;
      late_pct: number;
      low_review_pct: number;
      cancel_pct: number;
      avg_handover_hrs: number;
      freight_ratio_pct: number;
      avg_review: number;
      anomaly_score: number;
      is_anomaly: boolean;
    }>;
  };
}
