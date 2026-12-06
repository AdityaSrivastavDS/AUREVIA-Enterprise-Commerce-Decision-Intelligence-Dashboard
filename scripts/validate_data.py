"""Automated ETL Reconciliation & Data Integrity Validation Suite for AUREVIA."""
from __future__ import annotations

import json
from pathlib import Path
import duckdb
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "datasets"
OUT_DATA = ROOT / "public" / "data"
PARQUET_DIR = OUT_DATA / "parquet"


def assert_close(a: float, b: float, tol: float, label: str) -> None:
    diff = abs(a - b)
    if diff > tol:
        raise AssertionError(f"{label}: expected {b}, got {a} (diff={diff})")


def run_validation() -> None:
    con = duckdb.connect(":memory:")

    # Raw CSV baseline
    raw_gmv, raw_frt = con.execute(
        f"SELECT ROUND(SUM(price),2), ROUND(SUM(freight_value),2) FROM read_csv_auto('{RAW_DIR / 'olist_order_items_dataset.csv'}')"
    ).fetchone()
    raw_pay = con.execute(
        f"SELECT ROUND(SUM(payment_value),2) FROM read_csv_auto('{RAW_DIR / 'olist_order_payments_dataset.csv'}')"
    ).fetchone()[0]
    raw_orders = con.execute(
        f"SELECT COUNT(*) FROM read_csv_auto('{RAW_DIR / 'olist_orders_dataset.csv'}')"
    ).fetchone()[0]

    # Parquet star schema checks
    expected_counts = {
        "fact_orders": 99441,
        "fact_order_items": 112650,
        "fact_order_payments": 103886,
        "fact_order_reviews": 99224,
        "dim_customers": 99441,
        "dim_products": 32951,
        "dim_sellers": 3095,
        "dim_geolocation": 19015,
    }
    for tbl, exp in expected_counts.items():
        cnt = con.execute(f"SELECT COUNT(*) FROM read_parquet('{PARQUET_DIR / f'{tbl}.parquet'}')").fetchone()[0]
        assert cnt == exp, f"{tbl}: expected {exp} rows, got {cnt}"

    fo_orders, fo_distinct, fo_gmv, fo_frt, fo_pay, fo_cust = con.execute(
        f"SELECT COUNT(*), COUNT(DISTINCT order_id), ROUND(SUM(total_gmv),2), ROUND(SUM(total_freight),2), ROUND(SUM(total_payment_value),2), COUNT(DISTINCT customer_unique_id) FROM read_parquet('{PARQUET_DIR / 'fact_orders.parquet'}')"
    ).fetchone()
    assert fo_orders == raw_orders == fo_distinct == 99441
    assert fo_cust == 96096
    assert_close(fo_gmv, raw_gmv, 0.05, "fact_orders GMV")
    assert_close(fo_frt, raw_frt, 0.05, "fact_orders Freight")
    assert_close(fo_pay, raw_pay, 0.05, "fact_orders Payment")

    # Binary worker cube reconciliation
    lookup = json.loads((OUT_DATA / "dim_lookup.json").read_text(encoding="utf-8"))
    assert lookup["orderCount"] == 99441
    assert lookup["itemCount"] == 112650
    obuf = (OUT_DATA / "orders_fact.bin").read_bytes()
    ibuf = (OUT_DATA / "items_fact.bin").read_bytes()

    def read_col(buf: bytes, meta: dict) -> np.ndarray:
        return np.frombuffer(buf, dtype="<" + meta["dtype"], count=meta["length"], offset=meta["offset"])

    o_gmv = read_col(obuf, lookup["orderLayout"]["gmv_cents"]).sum() / 100.0
    o_frt = read_col(obuf, lookup["orderLayout"]["freight_cents"]).sum() / 100.0
    o_pay = read_col(obuf, lookup["orderLayout"]["pay_cents"]).sum() / 100.0
    i_gmv = read_col(ibuf, lookup["itemLayout"]["price_cents"]).sum() / 100.0
    i_frt = read_col(ibuf, lookup["itemLayout"]["freight_cents"]).sum() / 100.0

    assert_close(o_gmv, raw_gmv, 0.50, "orders_fact.bin GMV")
    assert_close(o_frt, raw_frt, 0.50, "orders_fact.bin Freight")
    assert_close(o_pay, raw_pay, 0.50, "orders_fact.bin Payment")
    assert_close(i_gmv, raw_gmv, 0.50, "items_fact.bin GMV")
    assert_close(i_frt, raw_frt, 0.50, "items_fact.bin Freight")

    # Domain JSON reconciliation
    boot = json.loads((OUT_DATA / "executive_bootstrap.json").read_text(encoding="utf-8"))
    assert_close(boot["baseline_kpis"]["total_gmv"], raw_gmv, 0.05, "bootstrap GMV")
    assert_close(boot["baseline_kpis"]["total_payment"], raw_pay, 0.05, "bootstrap Payment")
    assert boot["baseline_kpis"]["total_orders"] == 99441
    assert boot["baseline_kpis"]["unique_customers"] == 96096

    cust = json.loads((OUT_DATA / "customers_rfm.json").read_text(encoding="utf-8"))
    assert sum(s["customers"] for s in cust["segments"]) == 96096

    prod = json.loads((OUT_DATA / "products_summary.json").read_text(encoding="utf-8"))
    assert_close(sum(c["gmv"] for c in prod["categories"]), raw_gmv, 0.50, "products categories GMV")

    sell = json.loads((OUT_DATA / "sellers_summary.json").read_text(encoding="utf-8"))
    assert len(sell["sellers"]) == 3095
    assert_close(sum(s["gmv"] for s in sell["sellers"]), raw_gmv, 0.50, "sellers GMV")

    pay = json.loads((OUT_DATA / "payments_summary.json").read_text(encoding="utf-8"))
    assert_close(sum(p["total_value"] for p in pay["payment_types"]), raw_pay, 0.50, "payments total")

    geo = json.loads((OUT_DATA / "geo_summary.json").read_text(encoding="utf-8"))
    assert len(geo["states"]) == 27
    assert sum(s["orders"] for s in geo["states"]) == 99441

    rev = json.loads((OUT_DATA / "reviews_nlp.json").read_text(encoding="utf-8"))
    assert sum(r["total"] for r in rev["score_distribution"]) == 99224
    non_empty_msgs = con.execute(
        f"SELECT COUNT(*) FROM read_parquet('{PARQUET_DIR / 'fact_order_reviews.parquet'}') WHERE review_comment_message IS NOT NULL AND LENGTH(TRIM(review_comment_message)) > 0"
    ).fetchone()[0]
    assert sum(t["count"] for t in rev["complaint_themes"]) == non_empty_msgs

    ml = json.loads((OUT_DATA / "ml_predictions.json").read_text(encoding="utf-8"))
    assert ml["delay_risk_model"]["models"]["HistGradientBoosting"]["roc_auc"] > 0.55

    print("ALL DATA VALIDATION & FINANCIAL RECONCILIATION CHECKS PASSED!")
    print(f"Reconciled: 99,441 orders | 112,650 items | GMV R$ {raw_gmv:,.2f} | Freight R$ {raw_frt:,.2f} | Payments R$ {raw_pay:,.2f}")


if __name__ == "__main__":
    run_validation()
