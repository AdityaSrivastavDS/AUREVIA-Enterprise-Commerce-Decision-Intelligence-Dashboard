"""Comprehensive Phase 1 Exploratory Data Analysis for AUREVIA (Olist Dataset)."""
from pathlib import Path
import json
import duckdb

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "datasets"
OUT_PATH = ROOT / "scripts" / "eda_report.json"

FILES = {
    "orders": "olist_orders_dataset.csv",
    "order_items": "olist_order_items_dataset.csv",
    "order_payments": "olist_order_payments_dataset.csv",
    "order_reviews": "olist_order_reviews_dataset.csv",
    "customers": "olist_customers_dataset.csv",
    "products": "olist_products_dataset.csv",
    "sellers": "olist_sellers_dataset.csv",
    "geolocation": "olist_geolocation_dataset.csv",
    "category_translation": "product_category_name_translation.csv",
}


def run_eda() -> dict:
    con = duckdb.connect(database=":memory:")
    report: dict = {"datasets": {}, "keys_and_integrity": {}, "financials": {}, "temporal": {}, "anomalies": {}}

    # Load all CSVs preserving zip_code_prefix as VARCHAR so leading zeros aren't lost
    for name, fname in FILES.items():
        path = str((DATA_DIR / fname).resolve()).replace("'", "''")
        if name in ("customers", "sellers", "geolocation"):
            zip_col = (
                "customer_zip_code_prefix" if name == "customers"
                else "seller_zip_code_prefix" if name == "sellers"
                else "geolocation_zip_code_prefix"
            )
            con.execute(
                f"CREATE VIEW {name} AS SELECT * FROM read_csv_auto('{path}', types={{'{zip_col}': 'VARCHAR'}})"
            )
        else:
            con.execute(f"CREATE VIEW {name} AS SELECT * FROM read_csv_auto('{path}')")

    # 1. Dimensions, columns, nulls
    for name in FILES:
        row_count = con.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0]
        cols = con.execute(f"DESCRIBE {name}").fetchall()
        col_stats = []
        for col_name, col_type, *_ in cols:
            null_cnt = con.execute(
                f'SELECT COUNT(*) FROM {name} WHERE "{col_name}" IS NULL'
            ).fetchone()[0]
            distinct_cnt = con.execute(
                f'SELECT COUNT(DISTINCT "{col_name}") FROM {name}'
            ).fetchone()[0]
            col_stats.append({
                "column": col_name,
                "type": col_type,
                "null_count": int(null_cnt),
                "null_pct": round(null_cnt * 100.0 / row_count, 4) if row_count else 0.0,
                "distinct_count": int(distinct_cnt),
            })
        report["datasets"][name] = {
            "file": FILES[name],
            "row_count": int(row_count),
            "column_count": len(cols),
            "columns": col_stats,
        }

    # 2. Duplicate & Primary Key Checks
    pk_checks = {
        "orders_order_id_dups": "SELECT COUNT(*) - COUNT(DISTINCT order_id) FROM orders",
        "order_items_pk_dups": "SELECT COUNT(*) - COUNT(DISTINCT (order_id || '::' || order_item_id)) FROM order_items",
        "order_payments_pk_dups": "SELECT COUNT(*) - COUNT(DISTINCT (order_id || '::' || payment_sequential)) FROM order_payments",
        "order_reviews_review_id_dups": "SELECT COUNT(*) - COUNT(DISTINCT review_id) FROM order_reviews",
        "order_reviews_pair_dups": "SELECT COUNT(*) - COUNT(DISTINCT (review_id || '::' || order_id)) FROM order_reviews",
        "orders_with_multiple_reviews": "SELECT COUNT(*) FROM (SELECT order_id FROM order_reviews GROUP BY order_id HAVING COUNT(*) > 1)",
        "customers_customer_id_dups": "SELECT COUNT(*) - COUNT(DISTINCT customer_id) FROM customers",
        "customers_unique_id_count": "SELECT COUNT(DISTINCT customer_unique_id) FROM customers",
        "repeat_unique_customers": "SELECT COUNT(*) FROM (SELECT customer_unique_id FROM customers GROUP BY customer_unique_id HAVING COUNT(*) > 1)",
        "products_product_id_dups": "SELECT COUNT(*) - COUNT(DISTINCT product_id) FROM products",
        "sellers_seller_id_dups": "SELECT COUNT(*) - COUNT(DISTINCT seller_id) FROM sellers",
        "geolocation_exact_row_dups": "SELECT COUNT(*) - COUNT(DISTINCT (geolocation_zip_code_prefix || '|' || geolocation_lat || '|' || geolocation_lng || '|' || geolocation_city || '|' || geolocation_state)) FROM geolocation",
        "geolocation_unique_zips": "SELECT COUNT(DISTINCT geolocation_zip_code_prefix) FROM geolocation",
    }
    for k, q in pk_checks.items():
        report["keys_and_integrity"][k] = int(con.execute(q).fetchone()[0])

    # 3. Foreign Key & Coverage Checks
    fk_checks = {
        "orders_missing_customer": "SELECT COUNT(*) FROM orders o LEFT JOIN customers c ON o.customer_id = c.customer_id WHERE c.customer_id IS NULL",
        "orders_without_items": "SELECT COUNT(*) FROM orders o LEFT JOIN (SELECT DISTINCT order_id FROM order_items) i ON o.order_id = i.order_id WHERE i.order_id IS NULL",
        "orders_without_payments": "SELECT COUNT(*) FROM orders o LEFT JOIN (SELECT DISTINCT order_id FROM order_payments) p ON o.order_id = p.order_id WHERE p.order_id IS NULL",
        "orders_without_reviews": "SELECT COUNT(*) FROM orders o LEFT JOIN (SELECT DISTINCT order_id FROM order_reviews) r ON o.order_id = r.order_id WHERE r.order_id IS NULL",
        "items_missing_order": "SELECT COUNT(*) FROM order_items i LEFT JOIN orders o ON i.order_id = o.order_id WHERE o.order_id IS NULL",
        "items_missing_product": "SELECT COUNT(*) FROM order_items i LEFT JOIN products p ON i.product_id = p.product_id WHERE p.product_id IS NULL",
        "items_missing_seller": "SELECT COUNT(*) FROM order_items i LEFT JOIN sellers s ON i.seller_id = s.seller_id WHERE s.seller_id IS NULL",
        "payments_missing_order": "SELECT COUNT(*) FROM order_payments p LEFT JOIN orders o ON p.order_id = o.order_id WHERE o.order_id IS NULL",
        "reviews_missing_order": "SELECT COUNT(*) FROM order_reviews r LEFT JOIN orders o ON r.order_id = o.order_id WHERE o.order_id IS NULL",
        "products_untranslated_nonnull_categories": "SELECT COUNT(*) FROM products p LEFT JOIN category_translation t ON p.product_category_name = t.product_category_name WHERE p.product_category_name IS NOT NULL AND t.product_category_name IS NULL",
        "customers_zip_not_in_geo": "SELECT COUNT(*) FROM customers c LEFT JOIN (SELECT DISTINCT geolocation_zip_code_prefix FROM geolocation) g ON c.customer_zip_code_prefix = g.geolocation_zip_code_prefix WHERE g.geolocation_zip_code_prefix IS NULL",
        "sellers_zip_not_in_geo": "SELECT COUNT(*) FROM sellers s LEFT JOIN (SELECT DISTINCT geolocation_zip_code_prefix FROM geolocation) g ON s.seller_zip_code_prefix = g.geolocation_zip_code_prefix WHERE g.geolocation_zip_code_prefix IS NULL",
        "orders_with_multiple_sellers": "SELECT COUNT(*) FROM (SELECT order_id FROM order_items GROUP BY order_id HAVING COUNT(DISTINCT seller_id) > 1)",
        "orders_with_multiple_items": "SELECT COUNT(*) FROM (SELECT order_id FROM order_items GROUP BY order_id HAVING COUNT(*) > 1)",
        "orders_with_multiple_payments": "SELECT COUNT(*) FROM (SELECT order_id FROM order_payments GROUP BY order_id HAVING COUNT(*) > 1)",
    }
    for k, q in fk_checks.items():
        report["keys_and_integrity"][k] = int(con.execute(q).fetchone()[0])

    untranslated_cats = con.execute(
        "SELECT DISTINCT p.product_category_name, COUNT(*) AS cnt FROM products p LEFT JOIN category_translation t ON p.product_category_name = t.product_category_name WHERE p.product_category_name IS NOT NULL AND t.product_category_name IS NULL GROUP BY 1"
    ).fetchall()
    report["keys_and_integrity"]["untranslated_categories_list"] = [
        {"category": r[0], "product_count": int(r[1])} for r in untranslated_cats
    ]

    # 4. Order Status Breakdown & Financial Reconciliation
    status_rows = con.execute("""
        WITH item_agg AS (
            SELECT order_id, COUNT(*) AS item_cnt, SUM(price) AS gmv, SUM(freight_value) AS freight
            FROM order_items GROUP BY order_id
        ),
        pay_agg AS (
            SELECT order_id, SUM(payment_value) AS pay_val
            FROM order_payments GROUP BY order_id
        )
        SELECT
            o.order_status,
            COUNT(*) AS order_cnt,
            COUNT(i.order_id) AS orders_with_items,
            COALESCE(SUM(i.item_cnt), 0) AS total_items,
            ROUND(COALESCE(SUM(i.gmv), 0), 2) AS total_gmv,
            ROUND(COALESCE(SUM(i.freight), 0), 2) AS total_freight,
            ROUND(COALESCE(SUM(p.pay_val), 0), 2) AS total_payment
        FROM orders o
        LEFT JOIN item_agg i ON o.order_id = i.order_id
        LEFT JOIN pay_agg p ON o.order_id = p.order_id
        GROUP BY o.order_status
        ORDER BY order_cnt DESC
    """).fetchall()
    report["financials"]["by_order_status"] = [
        {
            "order_status": r[0],
            "order_count": int(r[1]),
            "orders_with_items": int(r[2]),
            "total_items": int(r[3]),
            "total_gmv": float(r[4]),
            "total_freight": float(r[5]),
            "total_payment": float(r[6]),
        }
        for r in status_rows
    ]

    totals = con.execute("""
        SELECT
            (SELECT ROUND(SUM(price), 2) FROM order_items) AS raw_gmv,
            (SELECT ROUND(SUM(freight_value), 2) FROM order_items) AS raw_freight,
            (SELECT ROUND(SUM(price + freight_value), 2) FROM order_items) AS raw_item_total,
            (SELECT ROUND(SUM(payment_value), 2) FROM order_payments) AS raw_payment_total
    """).fetchone()
    report["financials"]["raw_totals"] = {
        "gmv_price_sum": float(totals[0]),
        "freight_sum": float(totals[1]),
        "price_plus_freight_sum": float(totals[2]),
        "payment_value_sum": float(totals[3]),
    }

    # Payment types & installments
    pay_types = con.execute("""
        SELECT payment_type, COUNT(*) AS rows_cnt, COUNT(DISTINCT order_id) AS orders_cnt,
               ROUND(SUM(payment_value), 2) AS total_val,
               MIN(payment_installments) AS min_inst, MAX(payment_installments) AS max_inst,
               SUM(CASE WHEN payment_installments = 0 THEN 1 ELSE 0 END) AS zero_inst_cnt
        FROM order_payments
        GROUP BY payment_type
        ORDER BY total_val DESC
    """).fetchall()
    report["financials"]["payment_types"] = [
        {
            "payment_type": r[0],
            "row_count": int(r[1]),
            "order_count": int(r[2]),
            "total_value": float(r[3]),
            "min_installments": int(r[4]),
            "max_installments": int(r[5]),
            "zero_installment_rows": int(r[6]),
        }
        for r in pay_types
    ]

    # 5. Temporal bounds and monthly counts
    tbounds = con.execute("""
        SELECT
            MIN(order_purchase_timestamp)::VARCHAR,
            MAX(order_purchase_timestamp)::VARCHAR,
            MIN(order_approved_at)::VARCHAR,
            MAX(order_approved_at)::VARCHAR,
            MIN(order_delivered_carrier_date)::VARCHAR,
            MAX(order_delivered_carrier_date)::VARCHAR,
            MIN(order_delivered_customer_date)::VARCHAR,
            MAX(order_delivered_customer_date)::VARCHAR,
            MIN(order_estimated_delivery_date)::VARCHAR,
            MAX(order_estimated_delivery_date)::VARCHAR
        FROM orders
    """).fetchone()
    report["temporal"]["bounds"] = {
        "purchase_min": tbounds[0], "purchase_max": tbounds[1],
        "approved_min": tbounds[2], "approved_max": tbounds[3],
        "carrier_min": tbounds[4], "carrier_max": tbounds[5],
        "delivered_min": tbounds[6], "delivered_max": tbounds[7],
        "estimated_min": tbounds[8], "estimated_max": tbounds[9],
    }
    monthly = con.execute("""
        SELECT strftime(order_purchase_timestamp, '%Y-%m') AS ym, COUNT(*) AS orders_cnt
        FROM orders GROUP BY 1 ORDER BY 1
    """).fetchall()
    report["temporal"]["monthly_order_counts"] = [{"month": r[0], "orders": int(r[1])} for r in monthly]

    # 6. Anomalies: timestamp ordering, missing delivered dates, geo bounds, zero prices/weights
    anomalies = con.execute("""
        SELECT
            (SELECT COUNT(*) FROM orders WHERE order_status = 'delivered' AND order_approved_at IS NULL) AS delivered_missing_approved,
            (SELECT COUNT(*) FROM orders WHERE order_status = 'delivered' AND order_delivered_carrier_date IS NULL) AS delivered_missing_carrier,
            (SELECT COUNT(*) FROM orders WHERE order_status = 'delivered' AND order_delivered_customer_date IS NULL) AS delivered_missing_customer_date,
            (SELECT COUNT(*) FROM orders WHERE order_approved_at < order_purchase_timestamp) AS approved_before_purchase,
            (SELECT COUNT(*) FROM orders WHERE order_delivered_carrier_date < order_approved_at) AS carrier_before_approved,
            (SELECT COUNT(*) FROM orders WHERE order_delivered_customer_date < order_delivered_carrier_date) AS delivered_before_carrier,
            (SELECT COUNT(*) FROM orders WHERE order_delivered_customer_date < order_purchase_timestamp) AS delivered_before_purchase,
            (SELECT COUNT(*) FROM order_items WHERE price <= 0) AS nonpositive_price,
            (SELECT COUNT(*) FROM order_items WHERE freight_value < 0) AS negative_freight,
            (SELECT COUNT(*) FROM order_items WHERE freight_value = 0) AS zero_freight,
            (SELECT COUNT(*) FROM order_payments WHERE payment_value <= 0) AS nonpositive_payment,
            (SELECT COUNT(*) FROM products WHERE product_weight_g <= 0) AS nonpositive_weight,
            (SELECT COUNT(*) FROM geolocation WHERE geolocation_lat < -34 OR geolocation_lat > 6 OR geolocation_lng < -75 OR geolocation_lng > -34) AS geo_outside_brazil,
            (SELECT COUNT(DISTINCT geolocation_state) FROM geolocation) AS geo_distinct_states
    """).fetchone()
    keys = [
        "delivered_missing_approved", "delivered_missing_carrier", "delivered_missing_customer_date",
        "approved_before_purchase", "carrier_before_approved", "delivered_before_carrier",
        "delivered_before_purchase", "nonpositive_price", "negative_freight", "zero_freight",
        "nonpositive_payment", "nonpositive_weight", "geo_outside_brazil", "geo_distinct_states",
    ]
    report["anomalies"] = {k: int(v) for k, v in zip(keys, anomalies)}

    # Review score summary
    rev_scores = con.execute("""
        SELECT review_score, COUNT(*) AS cnt,
               SUM(CASE WHEN review_comment_title IS NOT NULL THEN 1 ELSE 0 END) AS with_title,
               SUM(CASE WHEN review_comment_message IS NOT NULL THEN 1 ELSE 0 END) AS with_msg
        FROM order_reviews GROUP BY review_score ORDER BY review_score
    """).fetchall()
    report["anomalies"]["review_scores"] = [
        {"score": int(r[0]), "count": int(r[1]), "with_title": int(r[2]), "with_message": int(r[3])}
        for r in rev_scores
    ]

    OUT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Wrote EDA report to {OUT_PATH}")


if __name__ == "__main__":
    run_eda()
