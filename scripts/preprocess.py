"""AUREVIA Offline ETL, Star Schema Builder & Precomputed Analytical Asset Pipeline.

Reads the 9 immutable Olist CSV files from datasets/, builds a clean star schema
in Apache Parquet (public/data/parquet/), produces zero-copy binary fact arrays
for sub-30ms Web Worker cross-filtering, and writes domain analytical JSONs.
"""
from __future__ import annotations

import json
import math
import struct
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
import duckdb
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "datasets"
OUT_DATA = ROOT / "public" / "data"
OUT_PARQUET = OUT_DATA / "parquet"
OUT_DATA.mkdir(parents=True, exist_ok=True)
OUT_PARQUET.mkdir(parents=True, exist_ok=True)

BRAZIL_REGIONS = {
    "AC": "North", "AM": "North", "AP": "North", "PA": "North", "RO": "North", "RR": "North", "TO": "North",
    "AL": "Northeast", "BA": "Northeast", "CE": "Northeast", "MA": "Northeast", "PB": "Northeast",
    "PE": "Northeast", "PI": "Northeast", "RN": "Northeast", "SE": "Northeast",
    "DF": "Central-West", "GO": "Central-West", "MS": "Central-West", "MT": "Central-West",
    "ES": "Southeast", "MG": "Southeast", "RJ": "Southeast", "SP": "Southeast",
    "PR": "South", "RS": "South", "SC": "South",
}

STATE_NAMES = {
    "AC": "Acre", "AL": "Alagoas", "AM": "Amazonas", "AP": "Amapá", "BA": "Bahia",
    "CE": "Ceará", "DF": "Distrito Federal", "ES": "Espírito Santo", "GO": "Goiás",
    "MA": "Maranhão", "MG": "Minas Gerais", "MS": "Mato Grosso do Sul", "MT": "Mato Grosso",
    "PA": "Pará", "PB": "Paraíba", "PE": "Pernambuco", "PI": "Piauí", "PR": "Paraná",
    "RJ": "Rio de Janeiro", "RN": "Rio Grande do Norte", "RO": "Rondônia", "RR": "Roraima",
    "RS": "Rio Grande do Sul", "SC": "Santa Catarina", "SE": "Sergipe", "SP": "São Paulo",
    "TO": "Tocantins",
}

ENGLISH_TYPO_FIX = {
    "costruction_tools_garden": "construction_tools_garden",
    "costruction_tools_tools": "construction_tools_tools",
    "home_confort": "home_comfort",
    "fashio_female_clothing": "fashion_female_clothing",
}

UNTRANSLATED_MAP = {
    "pc_gamer": "pc_gamer",
    "portateis_cozinha_e_preparadores_de_alimentos": "kitchen_portable_appliances",
}


def clean_city_name(val: str | None) -> str:
    if not val:
        return "unknown"
    nfkd = unicodedata.normalize("NFKD", val.strip().lower())
    ascii_only = "".join(c for c in nfkd if not unicodedata.combining(c))
    return " ".join(ascii_only.split())


def format_cat_label(slug: str) -> str:
    return slug.replace("_", " ").title()


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def setup_duckdb() -> duckdb.DuckDBPyConnection:
    con = duckdb.connect(database=":memory:")
    files = {
        "raw_orders": ("olist_orders_dataset.csv", None),
        "raw_items": ("olist_order_items_dataset.csv", None),
        "raw_payments": ("olist_order_payments_dataset.csv", None),
        "raw_reviews": ("olist_order_reviews_dataset.csv", None),
        "raw_customers": ("olist_customers_dataset.csv", {"customer_zip_code_prefix": "VARCHAR"}),
        "raw_products": ("olist_products_dataset.csv", None),
        "raw_sellers": ("olist_sellers_dataset.csv", {"seller_zip_code_prefix": "VARCHAR"}),
        "raw_geo": ("olist_geolocation_dataset.csv", {"geolocation_zip_code_prefix": "VARCHAR"}),
        "raw_cat_trans": ("product_category_name_translation.csv", None),
    }
    for view, (fname, types) in files.items():
        path = str((DATA_DIR / fname).resolve()).replace("'", "''")
        if types:
            con.execute(f"CREATE TABLE {view} AS SELECT * FROM read_csv_auto('{path}', types={types})")
        else:
            con.execute(f"CREATE TABLE {view} AS SELECT * FROM read_csv_auto('{path}')")
    return con


def build_star_schema(con: duckdb.DuckDBPyConnection) -> None:
    # 1. Clean Geolocation Dimension (deduplicated & bounded to Brazil including Fernando de Noronha)
    con.execute("""
        CREATE TABLE dim_geolocation AS
        WITH flagged AS (
            SELECT
                geolocation_zip_code_prefix AS zip_code_prefix,
                geolocation_lat AS lat,
                geolocation_lng AS lng,
                geolocation_city AS city,
                geolocation_state AS state,
                CASE
                    WHEN geolocation_lat BETWEEN -34.0 AND 5.5
                     AND geolocation_lng BETWEEN -74.5 AND -32.0
                    THEN 1 ELSE 0
                END AS is_in_brazil
            FROM raw_geo
        )
        SELECT
            zip_code_prefix,
            MEDIAN(CASE WHEN is_in_brazil = 1 THEN lat END) AS lat,
            MEDIAN(CASE WHEN is_in_brazil = 1 THEN lng END) AS lng,
            MODE(city) AS primary_city,
            MODE(state) AS state,
            COUNT(*) AS raw_point_count,
            SUM(is_in_brazil) AS valid_point_count,
            COUNT(*) - SUM(is_in_brazil) AS outlier_point_count
        FROM flagged
        GROUP BY zip_code_prefix
    """)

    # State-level fallback centroids from valid geo points
    con.execute("""
        CREATE TABLE state_centroids AS
        SELECT
            state,
            MEDIAN(lat) AS state_lat,
            MEDIAN(lng) AS state_lng
        FROM dim_geolocation
        WHERE lat IS NOT NULL AND lng IS NOT NULL
        GROUP BY state
    """)

    # 2. Clean Product Dimension
    prod_rows = con.execute("""
        SELECT
            p.product_id,
            p.product_category_name,
            t.product_category_name_english,
            p.product_name_lenght,
            p.product_description_lenght,
            p.product_photos_qty,
            p.product_weight_g,
            p.product_length_cm,
            p.product_height_cm,
            p.product_width_cm
        FROM raw_products p
        LEFT JOIN raw_cat_trans t ON p.product_category_name = t.product_category_name
    """).fetchall()

    prod_records = []
    for r in prod_rows:
        pid, pt_cat, en_cat, nlen, dlen, photos, wt, ln, ht, wd = r
        if pt_cat is None:
            slug = "uncategorized"
            en_raw = None
        elif en_cat is not None:
            en_raw = en_cat
            slug = ENGLISH_TYPO_FIX.get(en_cat, en_cat)
        else:
            en_raw = None
            slug = UNTRANSLATED_MAP.get(pt_cat, pt_cat)
        vol = (ln * ht * wd) if (ln is not None and ht is not None and wd is not None) else None
        prod_records.append((
            pid,
            pt_cat,
            en_raw,
            slug,
            format_cat_label(slug),
            nlen,
            dlen,
            photos,
            wt,
            ln,
            ht,
            wd,
            vol,
        ))
    prod_table = pa.table({
        "product_id": [x[0] for x in prod_records],
        "product_category_name": pa.array([x[1] for x in prod_records], type=pa.string()),
        "product_category_english": pa.array([x[2] for x in prod_records], type=pa.string()),
        "product_category_slug": [x[3] for x in prod_records],
        "product_category_display": [x[4] for x in prod_records],
        "product_name_length": pa.array([x[5] for x in prod_records], type=pa.int64()),
        "product_description_length": pa.array([x[6] for x in prod_records], type=pa.int64()),
        "product_photos_qty": pa.array([x[7] for x in prod_records], type=pa.int64()),
        "product_weight_g": pa.array([x[8] for x in prod_records], type=pa.int64()),
        "product_length_cm": pa.array([x[9] for x in prod_records], type=pa.int64()),
        "product_height_cm": pa.array([x[10] for x in prod_records], type=pa.int64()),
        "product_width_cm": pa.array([x[11] for x in prod_records], type=pa.int64()),
        "product_volume_cm3": pa.array([x[12] for x in prod_records], type=pa.int64()),
    })
    con.register("dim_products_arrow", prod_table)
    con.execute("CREATE TABLE dim_products AS SELECT * FROM dim_products_arrow")

    # 3. Clean Customer & Seller Dimensions
    cust_rows = con.execute("""
        SELECT
            c.customer_id,
            c.customer_unique_id,
            c.customer_zip_code_prefix,
            c.customer_city,
            c.customer_state,
            COALESCE(g.lat, sc.state_lat) AS lat,
            COALESCE(g.lng, sc.state_lng) AS lng
        FROM raw_customers c
        LEFT JOIN dim_geolocation g ON c.customer_zip_code_prefix = g.zip_code_prefix
        LEFT JOIN state_centroids sc ON c.customer_state = sc.state
    """).fetchall()
    cust_table = pa.table({
        "customer_id": [x[0] for x in cust_rows],
        "customer_unique_id": [x[1] for x in cust_rows],
        "customer_zip_code_prefix": [x[2] for x in cust_rows],
        "customer_city": [x[3] for x in cust_rows],
        "customer_city_clean": [clean_city_name(x[3]) for x in cust_rows],
        "customer_state": [x[4] for x in cust_rows],
        "customer_region": [BRAZIL_REGIONS.get(x[4], "Unknown") for x in cust_rows],
        "lat": [float(x[5]) if x[5] is not None else None for x in cust_rows],
        "lng": [float(x[6]) if x[6] is not None else None for x in cust_rows],
    })
    con.register("dim_customers_arrow", cust_table)
    con.execute("CREATE TABLE dim_customers AS SELECT * FROM dim_customers_arrow")

    sell_rows = con.execute("""
        SELECT
            s.seller_id,
            s.seller_zip_code_prefix,
            s.seller_city,
            s.seller_state,
            COALESCE(g.lat, sc.state_lat) AS lat,
            COALESCE(g.lng, sc.state_lng) AS lng
        FROM raw_sellers s
        LEFT JOIN dim_geolocation g ON s.seller_zip_code_prefix = g.zip_code_prefix
        LEFT JOIN state_centroids sc ON s.seller_state = sc.state
    """).fetchall()
    sell_table = pa.table({
        "seller_id": [x[0] for x in sell_rows],
        "seller_zip_code_prefix": [x[1] for x in sell_rows],
        "seller_city": [x[2] for x in sell_rows],
        "seller_city_clean": [clean_city_name(x[2]) for x in sell_rows],
        "seller_state": [x[3] for x in sell_rows],
        "seller_region": [BRAZIL_REGIONS.get(x[3], "Unknown") for x in sell_rows],
        "lat": [float(x[4]) if x[4] is not None else None for x in sell_rows],
        "lng": [float(x[5]) if x[5] is not None else None for x in sell_rows],
    })
    con.register("dim_sellers_arrow", sell_table)
    con.execute("CREATE TABLE dim_sellers AS SELECT * FROM dim_sellers_arrow")

    # 4. Fact Order Items (exact item grain with denormalized dimensions)
    con.execute("""
        CREATE TABLE fact_order_items AS
        SELECT
            i.order_id,
            i.order_item_id,
            i.product_id,
            i.seller_id,
            i.shipping_limit_date,
            i.price,
            i.freight_value,
            o.order_status,
            o.order_purchase_timestamp,
            c.customer_state,
            c.customer_city_clean,
            s.seller_state,
            p.product_category_slug,
            p.product_category_display,
            p.product_weight_g,
            p.product_volume_cm3
        FROM raw_items i
        JOIN raw_orders o ON i.order_id = o.order_id
        JOIN dim_customers c ON o.customer_id = c.customer_id
        JOIN dim_sellers s ON i.seller_id = s.seller_id
        JOIN dim_products p ON i.product_id = p.product_id
    """)

    # 5. Fact Order Payments & Fact Order Reviews (preserving exact grain)
    con.execute("CREATE TABLE fact_order_payments AS SELECT * FROM raw_payments")
    con.execute("CREATE TABLE fact_order_reviews AS SELECT * FROM raw_reviews")

    # 6. Fact Orders (exact 1 row per order_id — pre-aggregating 1-to-many children independently)
    con.execute("""
        CREATE TABLE fact_orders AS
        WITH item_agg AS (
            SELECT
                i.order_id,
                COUNT(*) AS item_count,
                COUNT(DISTINCT i.seller_id) AS distinct_seller_count,
                ROUND(SUM(i.price), 2) AS total_gmv,
                ROUND(SUM(i.freight_value), 2) AS total_freight,
                ARG_MAX(p.product_category_slug, i.price) AS primary_category_slug,
                ARG_MAX(p.product_category_display, i.price) AS primary_category_display,
                ARG_MAX(i.seller_id, i.price) AS primary_seller_id
            FROM raw_items i
            JOIN dim_products p ON i.product_id = p.product_id
            GROUP BY i.order_id
        ),
        pay_agg AS (
            SELECT
                order_id,
                ROUND(SUM(payment_value), 2) AS total_payment_value,
                COUNT(*) AS payment_row_count,
                ARG_MAX(payment_type, payment_value) AS primary_payment_type,
                MAX(payment_installments) AS max_installments,
                MAX(CASE WHEN payment_type = 'credit_card' THEN 1 ELSE 0 END) AS used_credit_card,
                MAX(CASE WHEN payment_type = 'boleto' THEN 1 ELSE 0 END) AS used_boleto,
                MAX(CASE WHEN payment_type = 'voucher' THEN 1 ELSE 0 END) AS used_voucher,
                MAX(CASE WHEN payment_type = 'debit_card' THEN 1 ELSE 0 END) AS used_debit_card,
                MAX(CASE WHEN payment_type = 'not_defined' THEN 1 ELSE 0 END) AS used_not_defined
            FROM raw_payments
            GROUP BY order_id
        ),
        rev_agg AS (
            SELECT
                order_id,
                COUNT(*) AS review_count,
                ROUND(AVG(review_score), 4) AS avg_review_score,
                MAX(review_score) AS max_review_score,
                MIN(review_score) AS min_review_score
            FROM raw_reviews
            GROUP BY order_id
        ),
        cust_freq AS (
            SELECT customer_unique_id, COUNT(*) AS customer_order_count
            FROM dim_customers
            GROUP BY customer_unique_id
        )
        SELECT
            o.order_id,
            o.customer_id,
            c.customer_unique_id,
            c.customer_state,
            c.customer_region,
            c.customer_city_clean,
            o.order_status,
            o.order_purchase_timestamp,
            o.order_approved_at,
            o.order_delivered_carrier_date,
            o.order_delivered_customer_date,
            o.order_estimated_delivery_date,
            COALESCE(ia.item_count, 0) AS item_count,
            COALESCE(ia.distinct_seller_count, 0) AS distinct_seller_count,
            COALESCE(ia.total_gmv, 0.0) AS total_gmv,
            COALESCE(ia.total_freight, 0.0) AS total_freight,
            COALESCE(pa.total_payment_value, 0.0) AS total_payment_value,
            COALESCE(pa.payment_row_count, 0) AS payment_row_count,
            COALESCE(pa.primary_payment_type, 'none') AS primary_payment_type,
            COALESCE(pa.max_installments, 0) AS max_installments,
            COALESCE(pa.used_credit_card, 0) AS used_credit_card,
            COALESCE(pa.used_boleto, 0) AS used_boleto,
            COALESCE(pa.used_voucher, 0) AS used_voucher,
            COALESCE(pa.used_debit_card, 0) AS used_debit_card,
            COALESCE(pa.used_not_defined, 0) AS used_not_defined,
            COALESCE(ra.review_count, 0) AS review_count,
            ra.avg_review_score,
            COALESCE(ia.primary_category_slug, 'no_items') AS primary_category_slug,
            COALESCE(ia.primary_category_display, 'No Items') AS primary_category_display,
            ia.primary_seller_id,
            CASE WHEN cf.customer_order_count >= 2 THEN 1 ELSE 0 END AS is_repeat_customer,
            cf.customer_order_count,
            CASE WHEN o.order_approved_at IS NOT NULL AND o.order_approved_at >= o.order_purchase_timestamp
                 THEN ROUND(EPOCH(o.order_approved_at - o.order_purchase_timestamp) / 3600.0, 2)
                 ELSE NULL END AS approval_hours,
            CASE WHEN o.order_delivered_carrier_date IS NOT NULL AND o.order_approved_at IS NOT NULL
                  AND o.order_delivered_carrier_date >= o.order_approved_at
                 THEN ROUND(EPOCH(o.order_delivered_carrier_date - o.order_approved_at) / 3600.0, 2)
                 ELSE NULL END AS carrier_handover_hours,
            CASE WHEN o.order_delivered_customer_date IS NOT NULL AND o.order_delivered_carrier_date IS NOT NULL
                  AND o.order_delivered_customer_date >= o.order_delivered_carrier_date
                 THEN ROUND(EPOCH(o.order_delivered_customer_date - o.order_delivered_carrier_date) / 86400.0, 2)
                 ELSE NULL END AS last_mile_days,
            CASE WHEN o.order_delivered_customer_date IS NOT NULL AND o.order_delivered_customer_date >= o.order_purchase_timestamp
                 THEN ROUND(EPOCH(o.order_delivered_customer_date - o.order_purchase_timestamp) / 86400.0, 2)
                 ELSE NULL END AS total_delivery_days,
            CASE WHEN o.order_status = 'delivered' AND o.order_delivered_customer_date IS NOT NULL
                 THEN ROUND(EPOCH(o.order_delivered_customer_date - o.order_estimated_delivery_date) / 86400.0, 2)
                 ELSE NULL END AS delay_days,
            CASE WHEN o.order_status = 'delivered' AND o.order_delivered_customer_date IS NOT NULL
                 THEN CASE WHEN o.order_delivered_customer_date > o.order_estimated_delivery_date THEN 1 ELSE 0 END
                 ELSE NULL END AS is_late,
            CASE WHEN o.order_status = 'delivered' THEN 1 ELSE 0 END AS is_delivered,
            CASE WHEN (o.order_approved_at IS NULL OR o.order_approved_at >= o.order_purchase_timestamp)
                  AND (o.order_delivered_carrier_date IS NULL OR o.order_approved_at IS NULL OR o.order_delivered_carrier_date >= o.order_approved_at)
                  AND (o.order_delivered_customer_date IS NULL OR o.order_delivered_carrier_date IS NULL OR o.order_delivered_customer_date >= o.order_delivered_carrier_date)
                 THEN 1 ELSE 0 END AS is_valid_lifecycle_sequence
        FROM raw_orders o
        JOIN dim_customers c ON o.customer_id = c.customer_id
        JOIN cust_freq cf ON c.customer_unique_id = cf.customer_unique_id
        LEFT JOIN item_agg ia ON o.order_id = ia.order_id
        LEFT JOIN pay_agg pa ON o.order_id = pa.order_id
        LEFT JOIN rev_agg ra ON o.order_id = ra.order_id
    """)

    # Write ZSTD-compressed Parquet files
    tables = [
        "dim_geolocation", "dim_products", "dim_customers", "dim_sellers",
        "fact_orders", "fact_order_items", "fact_order_payments", "fact_order_reviews",
    ]
    for tbl in tables:
        out_p = OUT_PARQUET / f"{tbl}.parquet"
        arrow_tbl = con.execute(f"SELECT * FROM {tbl}").to_arrow_table()
        pq.write_table(arrow_tbl, out_p, compression="zstd", compression_level=6)
        print(f"Wrote {out_p.name}: {arrow_tbl.num_rows} rows, {out_p.stat().st_size / 1024:.1f} KB")


def write_binary_worker_cubes(con: duckdb.DuckDBPyConnection) -> dict:
    """Writes zero-copy columnar typed arrays for instant Web Worker cross-filtering."""
    # Sort orders chronologically for fast date-range slicing
    orders = con.execute("""
        SELECT
            order_id,
            DATE_DIFF('day', DATE '2016-09-04', order_purchase_timestamp::DATE) AS purchase_day,
            order_status,
            customer_state,
            customer_city_clean,
            primary_category_slug,
            primary_category_display,
            primary_payment_type,
            used_credit_card,
            used_boleto,
            used_voucher,
            used_debit_card,
            used_not_defined,
            COALESCE(ROUND(avg_review_score * 10)::INT, -1) AS review_x10,
            CASE WHEN avg_review_score IS NULL THEN 0 ELSE LEAST(5, GREATEST(1, ROUND(avg_review_score)::INT)) END AS review_bucket,
            CASE WHEN distinct_seller_count > 1 THEN 1 ELSE 0 END AS multi_seller,
            LEAST(255, max_installments) AS max_installments,
            is_delivered,
            COALESCE(is_late, -1) AS is_late,
            is_repeat_customer,
            item_count,
            ROUND(total_gmv * 100)::INT AS gmv_cents,
            ROUND(total_freight * 100)::INT AS freight_cents,
            ROUND(total_payment_value * 100)::INT AS pay_cents,
            customer_unique_id,
            COALESCE(ROUND(total_delivery_days * 10)::INT, -1) AS delivery_days_x10,
            COALESCE(ROUND(delay_days * 10)::INT, -32768) AS delay_days_x10,
            COALESCE(LEAST(32767, ROUND(approval_hours * 10)::INT), -1) AS approval_hrs_x10,
            COALESCE(LEAST(32767, ROUND(carrier_handover_hours * 10)::INT), -1) AS handover_hrs_x10
        FROM fact_orders
        ORDER BY order_purchase_timestamp, order_id
    """).fetchall()

    statuses = sorted({r[2] for r in orders})
    states = sorted({r[3] for r in orders})
    cities = sorted({r[4] for r in orders})
    cat_pairs = sorted({(r[5], r[6]) for r in orders})
    # Ensure all categories from dim_products appear even if 0 primary orders
    all_prod_cats = con.execute("SELECT DISTINCT product_category_slug, product_category_display FROM dim_products").fetchall()
    cat_map_dict = {s: d for s, d in cat_pairs}
    for s, d in all_prod_cats:
        cat_map_dict[s] = d
    cats = sorted(cat_map_dict.items(), key=lambda x: x[0])

    pay_types = ["credit_card", "boleto", "voucher", "debit_card", "not_defined", "none"]
    cust_uniques = sorted({r[24] for r in orders})
    sellers_list = [r[0] for r in con.execute("SELECT seller_id FROM dim_sellers ORDER BY seller_id").fetchall()]
    products_list = [r[0] for r in con.execute("SELECT product_id FROM dim_products ORDER BY product_id").fetchall()]

    status_to_id = {v: i for i, v in enumerate(statuses)}
    state_to_id = {v: i for i, v in enumerate(states)}
    city_to_id = {v: i for i, v in enumerate(cities)}
    cat_to_id = {s: i for i, (s, _) in enumerate(cats)}
    pay_to_id = {v: i for i, v in enumerate(pay_types)}
    cu_to_id = {v: i for i, v in enumerate(cust_uniques)}
    seller_to_id = {v: i for i, v in enumerate(sellers_list)}
    product_to_id = {v: i for i, v in enumerate(products_list)}
    order_to_idx = {r[0]: i for i, r in enumerate(orders)}

    n_orders = len(orders)
    order_cols = [
        ("purchase_day", np.uint16, [r[1] for r in orders]),
        ("status_id", np.uint8, [status_to_id[r[2]] for r in orders]),
        ("state_id", np.uint8, [state_to_id[r[3]] for r in orders]),
        ("city_id", np.uint16, [city_to_id[r[4]] for r in orders]),
        ("primary_cat_id", np.uint16, [cat_to_id[r[5]] for r in orders]),
        ("primary_pay_id", np.uint8, [pay_to_id.get(r[7], 5) for r in orders]),
        ("pay_mask", np.uint8, [
            (r[8] << 0) | (r[9] << 1) | (r[10] << 2) | (r[11] << 3) | (r[12] << 4)
            for r in orders
        ]),
        ("review_bucket", np.uint8, [r[14] for r in orders]),
        ("multi_seller", np.uint8, [r[15] for r in orders]),
        ("max_installments", np.uint8, [r[16] for r in orders]),
        ("is_delivered", np.uint8, [r[17] for r in orders]),
        ("is_late", np.int8, [r[18] for r in orders]),
        ("is_repeat_customer", np.uint8, [r[19] for r in orders]),
        ("item_count", np.uint16, [r[20] for r in orders]),
        ("review_x10", np.int16, [r[13] for r in orders]),
        ("delivery_days_x10", np.int16, [max(-1, min(32767, r[25])) for r in orders]),
        ("delay_days_x10", np.int16, [max(-32768, min(32767, r[26])) for r in orders]),
        ("approval_hrs_x10", np.int16, [max(-1, min(32767, r[27])) for r in orders]),
        ("handover_hrs_x10", np.int16, [max(-1, min(32767, r[28])) for r in orders]),
        ("gmv_cents", np.int32, [r[21] for r in orders]),
        ("freight_cents", np.int32, [r[22] for r in orders]),
        ("pay_cents", np.int32, [r[23] for r in orders]),
        ("customer_unique_idx", np.int32, [cu_to_id[r[24]] for r in orders]),
    ]

    order_buf = bytearray()
    order_layout = {}
    for name, dtype, values in order_cols:
        # 4-byte align every array offset for zero-copy TypedArray construction in JS
        while len(order_buf) % 4 != 0:
            order_buf.append(0)
        arr = np.array(values, dtype=dtype)
        order_layout[name] = {"offset": len(order_buf), "dtype": arr.dtype.str.lstrip("|<>"), "length": n_orders}
        order_buf.extend(arr.tobytes())

    (OUT_DATA / "orders_fact.bin").write_bytes(order_buf)

    # Items fact sorted by order_idx
    items = con.execute("""
        SELECT
            i.order_id,
            i.seller_id,
            i.product_category_slug,
            i.product_id,
            ROUND(i.price * 100)::INT AS price_cents,
            ROUND(i.freight_value * 100)::INT AS freight_cents
        FROM fact_order_items i
    """).fetchall()
    # Sort items by order_idx for fast ordered scans
    item_tuples = sorted(
        ((order_to_idx[r[0]], seller_to_id[r[1]], cat_to_id[r[2]], product_to_id[r[3]], r[4], r[5]) for r in items),
        key=lambda x: x[0],
    )
    n_items = len(item_tuples)
    item_cols = [
        ("order_idx", np.uint32, [x[0] for x in item_tuples]),
        ("seller_idx", np.uint16, [x[1] for x in item_tuples]),
        ("cat_idx", np.uint16, [x[2] for x in item_tuples]),
        ("product_idx", np.uint16, [x[3] for x in item_tuples]),
        ("price_cents", np.int32, [x[4] for x in item_tuples]),
        ("freight_cents", np.int32, [x[5] for x in item_tuples]),
    ]
    item_buf = bytearray()
    item_layout = {}
    for name, dtype, values in item_cols:
        while len(item_buf) % 4 != 0:
            item_buf.append(0)
        arr = np.array(values, dtype=dtype)
        item_layout[name] = {"offset": len(item_buf), "dtype": arr.dtype.str.lstrip("|<>"), "length": n_items}
        item_buf.extend(arr.tobytes())
    (OUT_DATA / "items_fact.bin").write_bytes(item_buf)

    # Seller display labels (city, state, short code)
    seller_meta = con.execute("""
        SELECT seller_id, seller_state, seller_city_clean
        FROM dim_sellers ORDER BY seller_id
    """).fetchall()

    lookup = {
        "baseDate": "2016-09-04",
        "orderCount": n_orders,
        "itemCount": n_items,
        "uniqueCustomerCount": len(cust_uniques),
        "statuses": statuses,
        "states": states,
        "cities": cities,
        "categories": [{"slug": s, "label": d} for s, d in cats],
        "paymentTypes": pay_types,
        "sellers": [
            {"id": sid, "short": f"SLR-{sid[:6].upper()}", "state": st, "city": ct.title()}
            for sid, st, ct in seller_meta
        ],
        "orderLayout": order_layout,
        "itemLayout": item_layout,
    }
    (OUT_DATA / "dim_lookup.json").write_text(json.dumps(lookup, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote binary worker cubes: orders_fact.bin={len(order_buf)/1024:.1f}KB, items_fact.bin={len(item_buf)/1024:.1f}KB")
    return lookup


def build_executive_and_governance(con: duckdb.DuckDBPyConnection) -> dict:
    # Full baseline KPIs
    base = con.execute("""
        SELECT
            COUNT(*) AS total_orders,
            COUNT(DISTINCT customer_unique_id) AS unique_customers,
            ROUND(SUM(total_gmv), 2) AS total_gmv,
            ROUND(SUM(total_freight), 2) AS total_freight,
            ROUND(SUM(total_payment_value), 2) AS total_payment,
            ROUND(AVG(CASE WHEN item_count > 0 THEN total_gmv END), 2) AS aov_gmv,
            ROUND(AVG(CASE WHEN total_payment_value > 0 THEN total_payment_value END), 2) AS aov_payment,
            ROUND(AVG(avg_review_score), 4) AS avg_review_score,
            SUM(CASE WHEN is_delivered = 1 AND is_late IS NOT NULL THEN 1 ELSE 0 END) AS eligible_delivery_orders,
            SUM(CASE WHEN is_delivered = 1 AND is_late = 0 THEN 1 ELSE 0 END) AS on_time_orders,
            SUM(CASE WHEN order_status = 'canceled' THEN 1 ELSE 0 END) AS canceled_orders,
            SUM(CASE WHEN order_status = 'unavailable' THEN 1 ELSE 0 END) AS unavailable_orders,
            SUM(CASE WHEN is_delivered = 1 THEN 1 ELSE 0 END) AS delivered_orders,
            SUM(item_count) AS total_items
        FROM fact_orders
    """).fetchone()

    active_sellers = con.execute("SELECT COUNT(DISTINCT seller_id) FROM fact_order_items").fetchone()[0]
    repeat_customers = con.execute(
        "SELECT COUNT(*) FROM (SELECT customer_unique_id FROM dim_customers GROUP BY 1 HAVING COUNT(*) >= 2)"
    ).fetchone()[0]

    # Monthly timeline
    monthly_rows = con.execute("""
        SELECT
            strftime(order_purchase_timestamp, '%Y-%m') AS month,
            COUNT(*) AS orders,
            COUNT(DISTINCT customer_unique_id) AS unique_customers,
            ROUND(SUM(total_gmv), 2) AS gmv,
            ROUND(SUM(total_freight), 2) AS freight,
            ROUND(SUM(total_payment_value), 2) AS payment,
            ROUND(AVG(CASE WHEN item_count > 0 THEN total_gmv END), 2) AS aov,
            ROUND(AVG(avg_review_score), 4) AS avg_review,
            ROUND(100.0 * SUM(CASE WHEN is_delivered = 1 AND is_late = 0 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN is_delivered = 1 AND is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 2) AS on_time_pct,
            ROUND(100.0 * SUM(CASE WHEN order_status = 'canceled' THEN 1 ELSE 0 END) / COUNT(*), 2) AS cancel_pct,
            SUM(item_count) AS items
        FROM fact_orders
        GROUP BY 1 ORDER BY 1
    """).fetchall()
    monthly = [
        {
            "month": r[0], "orders": int(r[1]), "unique_customers": int(r[2]),
            "gmv": float(r[3]), "freight": float(r[4]), "payment": float(r[5]),
            "aov": float(r[6] or 0), "avg_review": float(r[7] or 0),
            "on_time_pct": float(r[8]) if r[8] is not None else None,
            "cancel_pct": float(r[9]), "items": int(r[10]),
        }
        for r in monthly_rows
    ]

    # PoP comparison: Latest Full Active Month (2018-08) vs Prior Month (2018-07)
    m_map = {m["month"]: m for m in monthly}
    cur_m, prev_m = m_map["2018-08"], m_map["2018-07"]

    def pct_diff(a: float, b: float) -> float | None:
        if b == 0:
            return None
        return round((a - b) * 100.0 / b, 2)

    pop_comparison = {
        "current_period": "2018-08",
        "previous_period": "2018-07",
        "note": "Compares last complete commercial month (Aug 2018) vs Jul 2018; Sep–Oct 2018 contain only 20 trailing orders.",
        "gmv_pct": pct_diff(cur_m["gmv"], prev_m["gmv"]),
        "payment_pct": pct_diff(cur_m["payment"], prev_m["payment"]),
        "orders_pct": pct_diff(cur_m["orders"], prev_m["orders"]),
        "customers_pct": pct_diff(cur_m["unique_customers"], prev_m["unique_customers"]),
        "aov_pct": pct_diff(cur_m["aov"], prev_m["aov"]),
        "freight_pct": pct_diff(cur_m["freight"], prev_m["freight"]),
        "review_diff": round(cur_m["avg_review"] - prev_m["avg_review"], 3),
        "on_time_diff_pp": round((cur_m["on_time_pct"] or 0) - (prev_m["on_time_pct"] or 0), 2),
        "cancel_diff_pp": round(cur_m["cancel_pct"] - prev_m["cancel_pct"], 2),
    }

    # Quarterly and Daily timelines for Revenue Intelligence drill-down
    quarterly_rows = con.execute("""
        SELECT
            strftime(order_purchase_timestamp, '%Y') || '-Q' || QUARTER(order_purchase_timestamp)::VARCHAR AS quarter,
            COUNT(*) AS orders,
            COUNT(DISTINCT customer_unique_id) AS unique_customers,
            ROUND(SUM(total_gmv), 2) AS gmv,
            ROUND(SUM(total_freight), 2) AS freight,
            ROUND(SUM(total_payment_value), 2) AS payment,
            ROUND(AVG(CASE WHEN item_count > 0 THEN total_gmv END), 2) AS aov
        FROM fact_orders
        GROUP BY 1 ORDER BY 1
    """).fetchall()
    quarterly = [
        {"quarter": r[0], "orders": int(r[1]), "unique_customers": int(r[2]), "gmv": float(r[3]), "freight": float(r[4]), "payment": float(r[5]), "aov": float(r[6] or 0)}
        for r in quarterly_rows
    ]

    daily_rows = con.execute("""
        SELECT
            strftime(order_purchase_timestamp, '%Y-%m-%d') AS day,
            COUNT(*) AS orders,
            ROUND(SUM(total_gmv), 2) AS gmv,
            ROUND(SUM(total_freight), 2) AS freight,
            ROUND(SUM(total_payment_value), 2) AS payment
        FROM fact_orders
        GROUP BY 1 ORDER BY 1
    """).fetchall()
    daily = [
        {"day": r[0], "orders": int(r[1]), "gmv": float(r[2]), "freight": float(r[3]), "payment": float(r[4])}
        for r in daily_rows
    ]

    # Top categories
    top_cats = con.execute("""
        SELECT
            product_category_slug AS slug,
            product_category_display AS name,
            COUNT(*) AS items,
            COUNT(DISTINCT order_id) AS orders,
            ROUND(SUM(price), 2) AS gmv,
            ROUND(SUM(freight_value), 2) AS freight,
            ROUND(AVG(price), 2) AS avg_price
        FROM fact_order_items
        GROUP BY 1, 2 ORDER BY gmv DESC
    """).fetchall()

    # Order status breakdown
    status_rows = con.execute("""
        SELECT
            order_status,
            COUNT(*) AS orders,
            ROUND(SUM(total_gmv), 2) AS gmv,
            ROUND(SUM(total_freight), 2) AS freight,
            ROUND(SUM(total_payment_value), 2) AS payment
        FROM fact_orders
        GROUP BY 1 ORDER BY orders DESC
    """).fetchall()

    # State summary
    state_rows = con.execute("""
        SELECT
            customer_state AS state,
            COUNT(*) AS orders,
            COUNT(DISTINCT customer_unique_id) AS customers,
            ROUND(SUM(total_gmv), 2) AS gmv,
            ROUND(SUM(total_freight), 2) AS freight,
            ROUND(SUM(total_payment_value), 2) AS payment,
            ROUND(AVG(avg_review_score), 3) AS avg_review,
            ROUND(100.0 * SUM(CASE WHEN is_delivered = 1 AND is_late = 0 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN is_delivered = 1 AND is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 2) AS on_time_pct
        FROM fact_orders
        GROUP BY 1 ORDER BY gmv DESC
    """).fetchall()

    # Seller concentration (Pareto)
    seller_conc = con.execute("""
        WITH s AS (
            SELECT seller_id, SUM(price) AS gmv FROM fact_order_items GROUP BY 1 ORDER BY gmv DESC
        ),
        r AS (
            SELECT seller_id, gmv, ROW_NUMBER() OVER (ORDER BY gmv DESC) AS rk, SUM(gmv) OVER () AS tot FROM s
        )
        SELECT
            ROUND(100.0 * SUM(CASE WHEN rk <= (SELECT COUNT(*) * 0.1 FROM s) THEN gmv ELSE 0 END) / MAX(tot), 2) AS top10_pct_gmv,
            ROUND(100.0 * SUM(CASE WHEN rk <= (SELECT COUNT(*) * 0.2 FROM s) THEN gmv ELSE 0 END) / MAX(tot), 2) AS top20_pct_gmv,
            ROUND(100.0 * SUM(CASE WHEN rk <= 50 THEN gmv ELSE 0 END) / MAX(tot), 2) AS top50_sellers_gmv_pct
        FROM r
    """).fetchone()

    # Data Quality Rule Registry (real computed numbers on raw tables!)
    dq_rules = []

    def add_rule(rid, name, dataset, field, definition, severity, total_n, fail_n, remediation, category):
        pass_n = total_n - fail_n
        dq_rules.append({
            "id": rid,
            "rule_name": name,
            "dataset": dataset,
            "target_field": field,
            "business_definition": definition,
            "severity": severity,
            "category": category,
            "evaluated_records": int(total_n),
            "affected_records": int(fail_n),
            "pass_rate": round(pass_n * 100.0 / total_n, 4) if total_n else 100.0,
            "failure_rate": round(fail_n * 100.0 / total_n, 4) if total_n else 0.0,
            "recommended_remediation": remediation,
        })

    n_orders = int(base[0])
    n_items = int(base[13])
    n_pay = con.execute("SELECT COUNT(*) FROM raw_payments").fetchone()[0]
    n_rev = con.execute("SELECT COUNT(*) FROM raw_reviews").fetchone()[0]
    n_prod = con.execute("SELECT COUNT(*) FROM raw_products").fetchone()[0]
    n_cust = con.execute("SELECT COUNT(*) FROM raw_customers").fetchone()[0]
    n_sell = con.execute("SELECT COUNT(*) FROM raw_sellers").fetchone()[0]
    n_geo = con.execute("SELECT COUNT(*) FROM raw_geo").fetchone()[0]

    add_rule("DQ-001", "Order Lifecycle Chronology (Carrier >= Approved)", "olist_orders_dataset.csv", "order_delivered_carrier_date",
             "Carrier handover timestamp must not precede order approval timestamp.", "High", n_orders,
             con.execute("SELECT COUNT(*) FROM raw_orders WHERE order_delivered_carrier_date < order_approved_at").fetchone()[0],
             "Exclude inverted durations from handover SLA averages; surface anomaly count separately.", "Consistency")
    add_rule("DQ-002", "Order Lifecycle Chronology (Delivered >= Carrier)", "olist_orders_dataset.csv", "order_delivered_customer_date",
             "Customer delivery timestamp must not precede carrier dispatch timestamp.", "High", n_orders,
             con.execute("SELECT COUNT(*) FROM raw_orders WHERE order_delivered_customer_date < order_delivered_carrier_date").fetchone()[0],
             "Flag affected orders and exclude inverted last-mile intervals from transit duration metrics.", "Consistency")
    add_rule("DQ-003", "Delivered Orders Timestamp Completeness", "olist_orders_dataset.csv", "order_approved_at, order_delivered_*",
             "Orders marked 'delivered' must contain approved, carrier, and customer delivery timestamps.", "Critical",
             int(base[12]),
             con.execute("SELECT COUNT(*) FROM raw_orders WHERE order_status='delivered' AND (order_approved_at IS NULL OR order_delivered_carrier_date IS NULL OR order_delivered_customer_date IS NULL)").fetchone()[0],
             "Exclude orders missing delivery timestamp from on-time rate denominator and disclose eligibility count.", "Completeness")
    add_rule("DQ-004", "Orders Without Line Items", "olist_orders_dataset.csv", "order_id",
             "Every placed order should link to >=1 line item in olist_order_items_dataset.", "Medium", n_orders,
             con.execute("SELECT COUNT(*) FROM raw_orders o LEFT JOIN (SELECT DISTINCT order_id FROM raw_items) i ON o.order_id=i.order_id WHERE i.order_id IS NULL").fetchone()[0],
             "Preserve orders for order-status/payment reconciliation; track zero-item unavailable/canceled orders separately.", "Referential Integrity")
    add_rule("DQ-005", "Orders Missing Payment Records", "olist_orders_dataset.csv", "order_id",
             "Every order should reconcile to >=1 payment record.", "Medium", n_orders,
             con.execute("SELECT COUNT(*) FROM raw_orders o LEFT JOIN (SELECT DISTINCT order_id FROM raw_payments) p ON o.order_id=p.order_id WHERE p.order_id IS NULL").fetchone()[0],
             "Retain order with R$ 0.00 payment and flag 1 missing-payment order in financial reconciliation.", "Referential Integrity")
    add_rule("DQ-006", "Review Primary Key Uniqueness (review_id)", "olist_order_reviews_dataset.csv", "review_id",
             "review_id is expected to uniquely identify one review event, though multi-order reviews share IDs.", "Medium", n_rev,
             con.execute("SELECT COUNT(*) - COUNT(DISTINCT review_id) FROM raw_reviews").fetchone()[0],
             "Use composite key (review_id, order_id) (0 duplicates) and aggregate at order grain to prevent duplication.", "Uniqueness")
    add_rule("DQ-007", "Multiple Reviews Per Order", "olist_order_reviews_dataset.csv", "order_id",
             "Orders should ideally have at most one final review score for 1:1 customer satisfaction attribution.", "Low",
             con.execute("SELECT COUNT(DISTINCT order_id) FROM raw_reviews").fetchone()[0],
             con.execute("SELECT COUNT(*) FROM (SELECT order_id FROM raw_reviews GROUP BY 1 HAVING COUNT(*) > 1)").fetchone()[0],
             "Average review score per order_id in fact_orders while preserving all 99,224 rows in fact_order_reviews.", "Uniqueness")
    add_rule("DQ-008", "Product Category Completeness", "olist_products_dataset.csv", "product_category_name",
             "All catalog products should belong to a non-null product category.", "Medium", n_prod,
             con.execute("SELECT COUNT(*) FROM raw_products WHERE product_category_name IS NULL").fetchone()[0],
             "Classify null categories explicitly as 'uncategorized' without dropping revenue-bearing line items.", "Completeness")
    add_rule("DQ-009", "Category English Translation Coverage", "olist_products_dataset.csv", "product_category_name",
             "Every non-null Portuguese category should resolve in product_category_name_translation.csv.", "Low", n_prod,
             con.execute("SELECT COUNT(*) FROM raw_products p LEFT JOIN raw_cat_trans t ON p.product_category_name=t.product_category_name WHERE p.product_category_name IS NOT NULL AND t.product_category_name IS NULL").fetchone()[0],
             "Map pc_gamer and portateis_cozinha_e_preparadores_de_alimentos in dim_products while documenting gap.", "Referential Integrity")
    add_rule("DQ-010", "Positive Product Physical Weight", "olist_products_dataset.csv", "product_weight_g",
             "Product shipping weight must be non-null and strictly > 0 grams.", "Medium", n_prod,
             con.execute("SELECT COUNT(*) FROM raw_products WHERE product_weight_g IS NULL OR product_weight_g <= 0").fetchone()[0],
             "Exclude null/zero weight items from freight-per-kg correlation statistics.", "Validity")
    add_rule("DQ-011", "Credit Card Positive Installments", "olist_order_payments_dataset.csv", "payment_installments",
             "Credit card payments must record >= 1 installment.", "Low", n_pay,
             con.execute("SELECT COUNT(*) FROM raw_payments WHERE payment_installments <= 0").fetchone()[0],
             "Flag 2 zero-installment credit card rows in Payment Intelligence and keep payment_value intact.", "Validity")
    add_rule("DQ-012", "Positive Payment Value & Defined Method", "olist_order_payments_dataset.csv", "payment_value, payment_type",
             "Payments should have defined payment_type and strictly positive payment_value.", "Low", n_pay,
             con.execute("SELECT COUNT(*) FROM raw_payments WHERE payment_value <= 0 OR payment_type = 'not_defined'").fetchone()[0],
             "Retain in raw payments grain; report 9 non-positive/not_defined payment rows transparently.", "Validity")
    add_rule("DQ-013", "Geolocation Exact Duplicate Rows", "olist_geolocation_dataset.csv", "all columns",
             "Geolocation reference coordinates should not contain exact redundant duplicate rows.", "Medium", n_geo,
             con.execute("SELECT COUNT(*) - COUNT(DISTINCT (geolocation_zip_code_prefix || '|' || geolocation_lat || '|' || geolocation_lng || '|' || geolocation_city || '|' || geolocation_state)) FROM raw_geo").fetchone()[0],
             "Deduplicate and aggregate via MEDIAN(lat, lng) per zip_code_prefix in dim_geolocation (19,015 prefixes).", "Uniqueness")
    add_rule("DQ-014", "Geolocation Brazil Bounding Box Validity", "olist_geolocation_dataset.csv", "geolocation_lat, geolocation_lng",
             "Coordinates must fall inside Brazil geographic extent (-34<=lat<=5.5, -74.5<=lng<=-32.0).", "High", n_geo,
             con.execute("SELECT COUNT(*) FROM raw_geo WHERE NOT (geolocation_lat BETWEEN -34.0 AND 5.5 AND geolocation_lng BETWEEN -74.5 AND -32.0)").fetchone()[0],
             "Filter out-of-Brazil geocoder outliers (Portugal/Spain/Asia) prior to computing ZIP medians.", "Accuracy")
    add_rule("DQ-015", "Customer ZIP Coverage in Geolocation", "olist_customers_dataset.csv", "customer_zip_code_prefix",
             "Customer ZIP prefixes should match a centroid in geolocation reference table.", "Low", n_cust,
             con.execute("SELECT COUNT(*) FROM raw_customers c LEFT JOIN (SELECT DISTINCT geolocation_zip_code_prefix FROM raw_geo) g ON c.customer_zip_code_prefix=g.geolocation_zip_code_prefix WHERE g.geolocation_zip_code_prefix IS NULL").fetchone()[0],
             "Fallback gracefully to state-level median coordinates when ZIP prefix is absent from dim_geolocation.", "Referential Integrity")
    add_rule("DQ-016", "Review Text Comment Availability", "olist_order_reviews_dataset.csv", "review_comment_message",
             "Measures share of reviews providing written Portuguese text comments for NLP analysis.", "Info", n_rev,
             con.execute("SELECT COUNT(*) FROM raw_reviews WHERE review_comment_message IS NULL").fetchone()[0],
             "Restrict NLP topic/sentiment inference strictly to the 40,977 populated messages; avoid extrapolating to silent scores.", "Completeness")

    # Compute overall dataset health score across core structural/validity rules (excluding informational optional comment rate)
    scored_rules = [r for r in dq_rules if r["severity"] != "Info"]
    health_score = round(sum(r["pass_rate"] for r in scored_rules) / len(scored_rules), 2)
    completeness_rules = [r for r in scored_rules if r["category"] == "Completeness"]
    completeness_score = round(sum(r["pass_rate"] for r in completeness_rules) / len(completeness_rules), 2)
    integrity_rules = [r for r in scored_rules if r["category"] == "Referential Integrity"]
    integrity_score = round(sum(r["pass_rate"] for r in integrity_rules) / len(integrity_rules), 2)

    # Column profiling metadata for Data Dictionary
    raw_tables_meta = [
        ("olist_orders_dataset.csv", "raw_orders", "Order lifecycle header (1 row/order)", "order_id"),
        ("olist_order_items_dataset.csv", "raw_items", "Order line items (1 row/order_item_id)", "(order_id, order_item_id)"),
        ("olist_order_payments_dataset.csv", "raw_payments", "Payment split transactions", "(order_id, payment_sequential)"),
        ("olist_order_reviews_dataset.csv", "raw_reviews", "Post-order customer ratings & comments", "(review_id, order_id)"),
        ("olist_customers_dataset.csv", "raw_customers", "Order-level customer tokens & unique person IDs", "customer_id"),
        ("olist_products_dataset.csv", "raw_products", "Product catalog & physical dimensions", "product_id"),
        ("olist_sellers_dataset.csv", "raw_sellers", "Marketplace seller directory & ZIP prefixes", "seller_id"),
        ("olist_geolocation_dataset.csv", "raw_geo", "Raw Brazilian ZIP prefix lat/lng samples", "None (multi-point sample)"),
        ("product_category_name_translation.csv", "raw_cat_trans", "Portuguese-to-English category dictionary", "product_category_name"),
    ]
    schema_catalog = []
    for fname, tname, desc, pk in raw_tables_meta:
        rc = con.execute(f"SELECT COUNT(*) FROM {tname}").fetchone()[0]
        cols_desc = con.execute(f"DESCRIBE {tname}").fetchall()
        cols_meta = []
        for cname, ctype, *_ in cols_desc:
            nc = con.execute(f'SELECT COUNT(*) FROM {tname} WHERE "{cname}" IS NULL').fetchone()[0]
            dc = con.execute(f'SELECT COUNT(DISTINCT "{cname}") FROM {tname}').fetchone()[0]
            cols_meta.append({
                "column": cname, "type": ctype, "null_count": int(nc),
                "null_pct": round(nc * 100.0 / rc, 2) if rc else 0.0,
                "distinct_count": int(dc),
            })
        schema_catalog.append({
            "file": fname, "table": tname, "description": desc, "primary_key": pk,
            "row_count": int(rc), "column_count": len(cols_meta), "columns": cols_meta,
        })

    # Executive structured insights
    top1_cat = top_cats[0]
    sp_state = state_rows[0]
    on_time_rate = round(base[9] * 100.0 / base[8], 2)
    cancel_rate = round(base[10] * 100.0 / base[0], 2)
    repeat_rate = round(repeat_customers * 100.0 / base[1], 2)

    insights = [
        {
            "id": "INS-01",
            "category": "Commercial Concentration",
            "severity": "opportunity",
            "title": "Southeast Core & Top 20% Sellers Drive Majority of Marketplace GMV",
            "observation": f"São Paulo (SP) alone generates R$ {sp_state[3]:,.2f} ({round(sp_state[3]*100/base[2],1)}% of total GMV) across {sp_state[1]:,} orders, while the top 20% of sellers ({int(active_sellers*0.2):,} of {active_sellers:,}) account for {seller_conc[1]}% of all merchandise value.",
            "supporting_metric": f"Top 20% Seller GMV Share: {seller_conc[1]}% | SP GMV Share: {round(sp_state[3]*100/base[2],1)}%",
            "comparison": f"Top 10% sellers hold {seller_conc[0]}% of GMV; Northeast/North states experience structurally higher freight ratios and longer transit times.",
            "implication": "Marketplace revenue growth is heavily concentrated in Southeast fulfillment hubs, creating dependency risk on a small cohort of high-volume merchants and regional logistics bottlenecks outside SP/RJ/MG.",
            "recommended_action": "Launch regional seller onboarding incentives in MG, PR, RS, and BA hubs to shorten interstate distances and reduce freight burden on non-Southeast shoppers.",
            "limitation": "GMV reflects gross merchandise item prices excluding freight and does not represent Olist's net commission revenue or seller cost margins.",
        },
        {
            "id": "INS-02",
            "category": "Customer Retention",
            "severity": "risk",
            "title": "Low Repeat Purchase Rate Highlights One-Time Transactional Behavior",
            "observation": f"Across {base[1]:,} unique customers (`customer_unique_id`), only {repeat_customers:,} placed 2 or more orders ({repeat_rate}% repeat rate), yielding 99,441 total orders.",
            "supporting_metric": f"Repeat Customer Rate: {repeat_rate}% ({repeat_customers:,} / {base[1]:,})",
            "comparison": "Using order-level `customer_id` (99,441 unique tokens) completely masks repeat purchases; `customer_unique_id` reveals 3,345 repeat order instances.",
            "implication": "Acquisition economics carry the bulk of platform volume because few first-time buyers convert into multi-order loyalists within the 2016–2018 archive.",
            "recommended_action": "Target High-Potential single-order buyers (top spend quartile R$183.53+) with category-adjacent cross-sell campaigns 30–60 days post-delivery.",
            "limitation": "Observation spans ~23.5 active months (late 2016–Oct 2018); right-censoring understates repeat rates for 2018 cohorts.",
        },
        {
            "id": "INS-03",
            "category": "Logistics & Experience",
            "severity": "risk",
            "title": "Late Deliveries Severely Depress Customer Review Ratings",
            "observation": f"Overall on-time delivery stands at {on_time_rate}% across {base[8]:,} eligible delivered orders, while {base[8]-base[9]:,} orders arrived after the estimated delivery date.",
            "supporting_metric": f"On-Time Delivery Rate: {on_time_rate}% | Late Orders: {base[8]-base[9]:,}",
            "comparison": "Late orders generate sharply lower review ratings (typically <2.6★ average) compared to on-time deliveries (>4.2★ average).",
            "implication": "Delivery SLA breaches are the single strongest operational driver of 1-star dissatisfaction and complaint volume in Portuguese review comments.",
            "recommended_action": "Deploy pre-dispatch Delay Risk scoring to flag long-distance interstate orders and buffer estimated delivery promises for chronically late carrier corridors.",
            "limitation": "Dataset captures recorded timestamps only; carrier route legs, warehouse stockouts, and third-party courier handoffs are unobserved.",
        },
        {
            "id": "INS-04",
            "category": "Financial Reconciliation",
            "severity": "info",
            "title": "Authorized Payments Exceed Item GMV + Freight Due to Pre-Cancellation Authorizations",
            "observation": f"Total payments (R$ {base[4]:,.2f}) exceed Merchandise GMV + Freight (R$ {base[2]+base[3]:,.2f}) by R$ {base[4]-(base[2]+base[3]):,.2f}.",
            "supporting_metric": f"GMV: R$ {base[2]:,.2f} + Freight: R$ {base[3]:,.2f} vs Payments: R$ {base[4]:,.2f}",
            "comparison": "609 `unavailable` and 625 `canceled` orders still retain R$ 269,735.11 in payment records despite mostly lacking active line items.",
            "implication": "Naive SQL joins across `order_items` and `order_payments` inflate GMV on multi-payment orders (2,961 orders) and misalign canceled pre-authorizations.",
            "recommended_action": "Enforce strict grain separation (`fact_orders`, `fact_order_items`, `fact_order_payments`) and report GMV alongside reconciled payment authorizations.",
            "limitation": "Refund reversal entries are not separately modeled in `olist_order_payments_dataset.csv`.",
        },
        {
            "id": "INS-05",
            "category": "Category Leadership",
            "severity": "opportunity",
            "title": f"{top1_cat[1]} Leads Marketplace Merchandise Value",
            "observation": f"`{top1_cat[1]}` generated R$ {top1_cat[4]:,.2f} across {top1_cat[2]:,} items ({top1_cat[3]:,} orders) at an average item price of R$ {top1_cat[6]:,.2f}.",
            "supporting_metric": f"Top Category GMV: R$ {top1_cat[4]:,.2f} ({round(top1_cat[4]*100/base[2],2)}% share)",
            "comparison": "High-ticket categories (Watches & Gifts, Health & Beauty) achieve strong GMV per order, whereas Furniture/Bed Bath Table carry heavier freight sensitivity.",
            "implication": "Category mix directly shapes freight-to-price ratios and fulfillment complexity.",
            "recommended_action": "Pair heavy home-goods categories with regional warehousing/seller sourcing to protect unit delivery economics.",
            "limitation": "610 products (1.85%) lack source category tags and are consolidated under `Uncategorized`.",
        },
        {
            "id": "INS-06",
            "category": "Data Governance",
            "severity": "warning",
            "title": "1,359 Carrier Timestamps Precede Approval & 261,831 Duplicate Geo Records Detected",
            "observation": f"Source quality profiling uncovered 1,359 orders where `order_delivered_carrier_date` precedes `order_approved_at`, 261,831 exact duplicates in geolocation, and 42 coordinates outside Brazil.",
            "supporting_metric": f"Overall Governance Health Score: {health_score}% | Carrier Anomaly Rows: 1,359",
            "comparison": "After filtering 42 out-of-bounds coordinates and taking ZIP medians, 1,000,163 raw rows compress cleanly into 19,015 valid ZIP centroids.",
            "implication": "Unfiltered raw joins would distort transit-time SLAs and corrupt spatial mapping with European/Asian geocoding errors.",
            "recommended_action": "Apply deterministic sequence validation and bounded median geolocation aggregation while disclosing denominator exclusions.",
            "limitation": "Source records remain immutable; anomalies are flagged in governance tables rather than silently overwritten.",
        },
    ]

    bootstrap = {
        "meta": {
            "project": "AUREVIA — Enterprise Commerce & Decision Intelligence Dashboard",
            "tagline": "Transforming marketplace data into strategic business decisions.",
            "author": "Aditya Srivastav",
            "dataset_name": "Brazilian E-Commerce Public Dataset by Olist",
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "coverage": {
                "purchase_min": "2016-09-04 21:15:19",
                "purchase_max": "2018-10-17 17:30:18",
                "active_commercial_window": "2017-01 to 2018-08 (20 complete months)",
                "note": "Historical archive only; Sep–Oct 2018 contain 20 trailing orders and Nov 2016 has 0 orders.",
            },
            "currency": "BRL",
            "currency_symbol": "R$",
        },
        "baseline_kpis": {
            "total_gmv": float(base[2]),
            "total_freight": float(base[3]),
            "total_payment": float(base[4]),
            "total_orders": int(base[0]),
            "unique_customers": int(base[1]),
            "repeat_customers": int(repeat_customers),
            "repeat_purchase_rate": repeat_rate,
            "active_sellers": int(active_sellers),
            "total_items": int(base[13]),
            "aov_gmv": float(base[5]),
            "aov_payment": float(base[6]),
            "avg_review_score": float(base[7]),
            "on_time_delivery_rate": on_time_rate,
            "on_time_eligible_orders": int(base[8]),
            "on_time_orders": int(base[9]),
            "late_orders": int(base[8] - base[9]),
            "cancellation_rate": cancel_rate,
            "canceled_orders": int(base[10]),
            "unavailable_orders": int(base[11]),
            "delivered_orders": int(base[12]),
            "seller_concentration": {
                "top10_pct_gmv_share": float(seller_conc[0]),
                "top20_pct_gmv_share": float(seller_conc[1]),
                "top50_sellers_gmv_share": float(seller_conc[2]),
            },
            "pop": pop_comparison,
        },
        "monthly": monthly,
        "quarterly": quarterly,
        "daily": daily,
        "top_categories": [
            {
                "slug": r[0], "name": r[1], "items": int(r[2]), "orders": int(r[3]),
                "gmv": float(r[4]), "freight": float(r[5]), "avg_price": float(r[6]),
            }
            for r in top_cats
        ],
        "order_statuses": [
            {"status": r[0], "orders": int(r[1]), "gmv": float(r[2]), "freight": float(r[3]), "payment": float(r[4])}
            for r in status_rows
        ],
        "states": [
            {
                "state": r[0], "name": STATE_NAMES.get(r[0], r[0]), "region": BRAZIL_REGIONS.get(r[0], "Unknown"),
                "orders": int(r[1]), "customers": int(r[2]), "gmv": float(r[3]), "freight": float(r[4]),
                "payment": float(r[5]), "avg_review": float(r[6] or 0),
                "on_time_pct": float(r[7]) if r[7] is not None else None,
            }
            for r in state_rows
        ],
        "governance": {
            "health_score": health_score,
            "completeness_score": completeness_score,
            "integrity_score": integrity_score,
            "total_raw_records": sum(s["row_count"] for s in schema_catalog),
            "rules": dq_rules,
            "schema_catalog": schema_catalog,
            "transformations": [
                {
                    "id": "TRF-01",
                    "step": "Star Schema Grain Separation",
                    "source": "orders + order_items + order_payments + order_reviews",
                    "transformation": "Pre-aggregate child metrics independently before joining to fact_orders (1 row/order_id); retain child grains in fact_order_items, fact_order_payments, fact_order_reviews.",
                    "reason": "Prevents 1-to-many join inflation across 9,803 multi-item orders, 2,961 multi-payment orders, and 547 multi-review orders.",
                },
                {
                    "id": "TRF-02",
                    "step": "Customer Identity Disambiguation",
                    "source": "olist_customers_dataset.csv",
                    "transformation": "Distinguish order-level token `customer_id` (99,441) from persistent `customer_unique_id` (96,096).",
                    "reason": "Enables accurate repeat-purchase (2,997 customers) and cohort retention calculations.",
                },
                {
                    "id": "TRF-03",
                    "step": "Geolocation Compression & Outlier Filtering",
                    "source": "olist_geolocation_dataset.csv (1,000,163 rows)",
                    "transformation": "Remove 42 out-of-Brazil coordinates, aggregate via MEDIAN(lat, lng) per 5-digit zip_code_prefix into dim_geolocation (19,015 rows).",
                    "reason": "Eliminates 261,831 exact duplicates and Iberian/Asian geocoding outliers while shrinking map payload by >98%.",
                },
                {
                    "id": "TRF-04",
                    "step": "Category Standardization & Typo Normalization",
                    "source": "olist_products_dataset.csv + translation CSV",
                    "transformation": "Map 2 untranslated categories (pc_gamer, portateis_cozinha_e_preparadores_de_alimentos), label 610 nulls as 'Uncategorized', normalize 4 English typos in display label, fix `lenght` column alias.",
                    "reason": "Preserves 100% of revenue rows while keeping raw source values documented.",
                },
                {
                    "id": "TRF-05",
                    "step": "Timestamp Sequence Integrity Guarding",
                    "source": "olist_orders_dataset.csv",
                    "transformation": "Flag 1,359 inverted carrier<approved and 23 delivered<carrier orders; compute SLA durations only on chronologically valid timestamps.",
                    "reason": "Avoids negative transit times corrupting average SLA benchmarks.",
                },
            ],
            "er_model": {
                "nodes": [
                    {"id": "fact_orders", "kind": "fact", "label": "fact_orders", "grain": "1 row / order_id", "rows": n_orders, "pk": "order_id"},
                    {"id": "fact_order_items", "kind": "fact", "label": "fact_order_items", "grain": "1 row / (order_id, item_id)", "rows": n_items, "pk": "order_id, order_item_id"},
                    {"id": "fact_order_payments", "kind": "fact", "label": "fact_order_payments", "grain": "1 row / (order_id, pay_seq)", "rows": n_pay, "pk": "order_id, payment_sequential"},
                    {"id": "fact_order_reviews", "kind": "fact", "label": "fact_order_reviews", "grain": "1 row / (review_id, order_id)", "rows": n_rev, "pk": "review_id, order_id"},
                    {"id": "dim_customers", "kind": "dim", "label": "dim_customers", "grain": "1 row / customer_id (96,096 unique)", "rows": n_cust, "pk": "customer_id"},
                    {"id": "dim_products", "kind": "dim", "label": "dim_products", "grain": "1 row / product_id", "rows": n_prod, "pk": "product_id"},
                    {"id": "dim_sellers", "kind": "dim", "label": "dim_sellers", "grain": "1 row / seller_id", "rows": n_sell, "pk": "seller_id"},
                    {"id": "dim_geolocation", "kind": "dim", "label": "dim_geolocation", "grain": "1 row / zip_code_prefix", "rows": 19015, "pk": "zip_code_prefix"},
                ],
                "edges": [
                    {"from": "fact_orders", "to": "dim_customers", "cardinality": "1:1", "fk": "customer_id"},
                    {"from": "fact_order_items", "to": "fact_orders", "cardinality": "N:1", "fk": "order_id"},
                    {"from": "fact_order_payments", "to": "fact_orders", "cardinality": "N:1", "fk": "order_id"},
                    {"from": "fact_order_reviews", "to": "fact_orders", "cardinality": "N:1", "fk": "order_id"},
                    {"from": "fact_order_items", "to": "dim_products", "cardinality": "N:1", "fk": "product_id"},
                    {"from": "fact_order_items", "to": "dim_sellers", "cardinality": "N:1", "fk": "seller_id"},
                    {"from": "dim_customers", "to": "dim_geolocation", "cardinality": "N:1", "fk": "customer_zip_code_prefix"},
                    {"from": "dim_sellers", "to": "dim_geolocation", "cardinality": "N:1", "fk": "seller_zip_code_prefix"},
                ],
            },
        },
        "insights": insights,
    }
    (OUT_DATA / "executive_bootstrap.json").write_text(json.dumps(bootstrap, separators=(",", ":")), encoding="utf-8")
    print("Wrote executive_bootstrap.json:", (OUT_DATA / "executive_bootstrap.json").stat().st_size / 1024, "KB")
    return bootstrap


def build_domain_summaries(con: duckdb.DuckDBPyConnection) -> None:
    # 1. CUSTOMERS RFM + COHORTS
    con.execute("""
        CREATE TEMP TABLE cust_rfm AS
        WITH base AS (
            SELECT
                c.customer_unique_id,
                ANY_VALUE(c.customer_state) AS state,
                ANY_VALUE(c.customer_city_clean) AS city,
                COUNT(DISTINCT o.order_id) AS frequency,
                MIN(o.order_purchase_timestamp) AS first_order_ts,
                MAX(o.order_purchase_timestamp) AS last_order_ts,
                DATE_DIFF('day', MAX(o.order_purchase_timestamp)::DATE, DATE '2018-10-17') AS recency_days,
                ROUND(SUM(o.total_payment_value), 2) AS monetary_payment,
                ROUND(SUM(o.total_gmv), 2) AS monetary_gmv,
                ROUND(AVG(o.avg_review_score), 2) AS avg_review
            FROM fact_orders o
            JOIN dim_customers c ON o.customer_id = c.customer_id
            GROUP BY c.customer_unique_id
        )
        SELECT *,
            CASE
                WHEN frequency >= 2 AND monetary_payment >= 200 AND recency_days <= 250 THEN 'Champions'
                WHEN frequency >= 2 THEN 'Loyal Customers'
                WHEN frequency = 1 AND recency_days <= 145 THEN 'New Customers'
                WHEN frequency = 1 AND recency_days <= 318 AND monetary_payment >= 183.53 THEN 'High-Potential Customers'
                WHEN frequency = 1 AND recency_days <= 318 THEN 'At-Risk Customers'
                ELSE 'Inactive Customers'
            END AS segment
        FROM base
    """)

    segments = con.execute("""
        SELECT
            segment,
            COUNT(*) AS customers,
            ROUND(AVG(recency_days), 1) AS avg_recency,
            ROUND(AVG(frequency), 3) AS avg_frequency,
            ROUND(AVG(monetary_payment), 2) AS avg_monetary,
            ROUND(SUM(monetary_payment), 2) AS total_payment,
            ROUND(SUM(monetary_gmv), 2) AS total_gmv,
            ROUND(AVG(avg_review), 2) AS avg_review
        FROM cust_rfm
        GROUP BY segment
        ORDER BY total_payment DESC
    """).fetchall()

    freq_dist = con.execute("""
        SELECT LEAST(frequency, 5) AS freq_bucket, COUNT(*) AS customers, ROUND(SUM(monetary_payment), 2) AS total_payment
        FROM cust_rfm GROUP BY 1 ORDER BY 1
    """).fetchall()

    spend_hist = con.execute("""
        SELECT
            CASE
                WHEN monetary_payment < 50 THEN '0–50'
                WHEN monetary_payment < 100 THEN '50–100'
                WHEN monetary_payment < 150 THEN '100–150'
                WHEN monetary_payment < 250 THEN '150–250'
                WHEN monetary_payment < 500 THEN '250–500'
                WHEN monetary_payment < 1000 THEN '500–1000'
                ELSE '1000+'
            END AS bucket,
            MIN(CASE
                WHEN monetary_payment < 50 THEN 1
                WHEN monetary_payment < 100 THEN 2
                WHEN monetary_payment < 150 THEN 3
                WHEN monetary_payment < 250 THEN 4
                WHEN monetary_payment < 500 THEN 5
                WHEN monetary_payment < 1000 THEN 6
                ELSE 7
            END) AS sort_ord,
            COUNT(*) AS customers
        FROM cust_rfm GROUP BY 1 ORDER BY sort_ord
    """).fetchall()

    # Cohort retention matrix (monthly acquisition cohort 2017-01 to 2018-08)
    cohorts = con.execute("""
        WITH order_cohorts AS (
            SELECT
                o.customer_unique_id,
                strftime(cr.first_order_ts, '%Y-%m') AS cohort_month,
                (DATE_DIFF('month', DATE_TRUNC('month', cr.first_order_ts), DATE_TRUNC('month', o.order_purchase_timestamp))) AS period_idx
            FROM fact_orders o
            JOIN cust_rfm cr ON o.customer_unique_id = cr.customer_unique_id
            WHERE strftime(cr.first_order_ts, '%Y-%m') BETWEEN '2017-01' AND '2018-08'
        ),
        cohort_sizes AS (
            SELECT cohort_month, COUNT(DISTINCT customer_unique_id) AS cohort_size
            FROM order_cohorts WHERE period_idx = 0 GROUP BY 1
        )
        SELECT
            oc.cohort_month,
            cs.cohort_size,
            oc.period_idx,
            COUNT(DISTINCT oc.customer_unique_id) AS active_customers,
            ROUND(100.0 * COUNT(DISTINCT oc.customer_unique_id) / cs.cohort_size, 3) AS retention_pct
        FROM order_cohorts oc
        JOIN cohort_sizes cs ON oc.cohort_month = cs.cohort_month
        WHERE oc.period_idx BETWEEN 0 AND 12
        GROUP BY 1, 2, 3
        ORDER BY 1, 3
    """).fetchall()

    top_customers = con.execute("""
        SELECT
            LEFT(customer_unique_id, 10) || '…' AS customer_ref,
            customer_unique_id,
            state, city, frequency, recency_days, monetary_payment, monetary_gmv, segment, avg_review
        FROM cust_rfm
        ORDER BY monetary_payment DESC
        LIMIT 100
    """).fetchall()

    customers_json = {
        "snapshot_date": "2018-10-17",
        "total_unique_customers": int(sum(s[1] for s in segments)),
        "repeat_customers": int(sum(s[1] for s in segments if s[0] in ("Champions", "Loyal Customers"))),
        "segment_definitions": [
            {"segment": "Champions", "rule": "Frequency >= 2, Monetary >= R$200, Recency <= 250d", "strategy": "VIP retention, early access & referral loops"},
            {"segment": "Loyal Customers", "rule": "Frequency >= 2 (all other repeat buyers)", "strategy": "Cross-category bundle incentives"},
            {"segment": "New Customers", "rule": "Frequency = 1, Recency <= 145d (May–Oct 2018)", "strategy": "Post-delivery onboarding & 2nd-order trigger"},
            {"segment": "High-Potential Customers", "rule": "Frequency = 1, Recency 146–318d, Spend >= P75 (R$183.53)", "strategy": "Targeted high-AOV win-back offers"},
            {"segment": "At-Risk Customers", "rule": "Frequency = 1, Recency 146–318d, Spend < R$183.53", "strategy": "Reactivation vouchers & friction audit"},
            {"segment": "Inactive Customers", "rule": "Frequency = 1, Recency > 318d (2016–Oct 2017)", "strategy": "Account for archive cutoff before assuming churn"},
        ],
        "segments": [
            {
                "segment": r[0], "customers": int(r[1]), "avg_recency_days": float(r[2]),
                "avg_frequency": float(r[3]), "avg_monetary": float(r[4]),
                "total_payment": float(r[5]), "total_gmv": float(r[6]),
                "avg_review": float(r[7] or 0),
            }
            for r in segments
        ],
        "frequency_distribution": [
            {"orders": "5+" if r[0] == 5 else str(r[0]), "customers": int(r[1]), "total_payment": float(r[2])}
            for r in freq_dist
        ],
        "spend_histogram": [{"bucket": r[0], "customers": int(r[2])} for r in spend_hist],
        "cohorts": [
            {
                "cohort": r[0], "cohort_size": int(r[1]), "period": int(r[2]),
                "active_customers": int(r[3]), "retention_pct": float(r[4]),
            }
            for r in cohorts
        ],
        "top_customers": [
            {
                "customer_ref": r[0], "customer_unique_id": r[1], "state": r[2], "city": r[3].title(),
                "frequency": int(r[4]), "recency_days": int(r[5]), "monetary_payment": float(r[6]),
                "monetary_gmv": float(r[7]), "segment": r[8], "avg_review": float(r[9] or 0),
            }
            for r in top_customers
        ],
    }
    (OUT_DATA / "customers_rfm.json").write_text(json.dumps(customers_json, separators=(",", ":")), encoding="utf-8")

    # 2. PRODUCTS & CATEGORIES SUMMARY
    cats_full = con.execute("""
        WITH order_cat AS (
            SELECT
                i.order_id,
                i.product_category_slug AS slug,
                ANY_VALUE(i.product_category_display) AS name,
                SUM(i.price) AS cat_gmv,
                SUM(i.freight_value) AS cat_freight,
                COUNT(*) AS items,
                ANY_VALUE(o.avg_review_score) AS avg_review,
                ANY_VALUE(o.is_delivered) AS is_delivered,
                ANY_VALUE(o.is_late) AS is_late,
                ANY_VALUE(o.order_purchase_timestamp) AS purchase_ts
            FROM fact_order_items i
            JOIN fact_orders o ON i.order_id = o.order_id
            GROUP BY 1, 2
        ),
        dim_stats AS (
            SELECT
                product_category_slug AS slug,
                COUNT(*) AS catalog_skus,
                ROUND(AVG(product_weight_g), 1) AS avg_weight_g,
                ROUND(AVG(product_volume_cm3), 1) AS avg_volume_cm3
            FROM dim_products
            GROUP BY 1
        )
        SELECT
            oc.slug, oc.name,
            COUNT(*) AS orders,
            SUM(oc.items) AS items,
            ROUND(SUM(oc.cat_gmv), 2) AS gmv,
            ROUND(SUM(oc.cat_freight), 2) AS freight,
            ROUND(SUM(oc.cat_gmv) / SUM(oc.items), 2) AS avg_price,
            ROUND(100.0 * SUM(oc.cat_freight) / NULLIF(SUM(oc.cat_gmv), 0), 2) AS freight_ratio_pct,
            ROUND(AVG(oc.avg_review), 3) AS avg_review,
            ROUND(100.0 * SUM(CASE WHEN oc.is_delivered = 1 AND oc.is_late = 0 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN oc.is_delivered = 1 AND oc.is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 2) AS on_time_pct,
            ROUND(SUM(CASE WHEN oc.purchase_ts >= TIMESTAMP '2018-01-01' AND oc.purchase_ts < TIMESTAMP '2018-09-01' THEN oc.cat_gmv ELSE 0 END), 2) AS gmv_2018,
            ROUND(SUM(CASE WHEN oc.purchase_ts >= TIMESTAMP '2017-01-01' AND oc.purchase_ts < TIMESTAMP '2017-09-01' THEN oc.cat_gmv ELSE 0 END), 2) AS gmv_2017_yoy,
            COALESCE(ds.catalog_skus, 0) AS catalog_skus,
            COALESCE(ds.avg_weight_g, 0) AS avg_weight_g,
            COALESCE(ds.avg_volume_cm3, 0) AS avg_volume_cm3
        FROM order_cat oc
        LEFT JOIN dim_stats ds ON oc.slug = ds.slug
        GROUP BY 1, 2, ds.catalog_skus, ds.avg_weight_g, ds.avg_volume_cm3
        ORDER BY gmv DESC
    """).fetchall()

    top_products = con.execute("""
        SELECT
            i.product_id,
            ANY_VALUE(i.product_category_display) AS category,
            COUNT(*) AS units_sold,
            COUNT(DISTINCT i.order_id) AS orders,
            ROUND(SUM(i.price), 2) AS gmv,
            ROUND(AVG(i.price), 2) AS avg_price,
            ROUND(AVG(i.freight_value), 2) AS avg_freight,
            ROUND(AVG(o.avg_review_score), 2) AS avg_review,
            ROUND(100.0 * SUM(CASE WHEN o.is_delivered = 1 AND o.is_late = 0 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN o.is_delivered = 1 AND o.is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 1) AS on_time_pct,
            ANY_VALUE(i.product_weight_g) AS weight_g
        FROM fact_order_items i
        JOIN fact_orders o ON i.order_id = o.order_id
        GROUP BY i.product_id
        ORDER BY gmv DESC
        LIMIT 120
    """).fetchall()

    challenged_products = con.execute("""
        SELECT
            i.product_id,
            ANY_VALUE(i.product_category_display) AS category,
            COUNT(*) AS units_sold,
            COUNT(DISTINCT i.order_id) AS orders,
            ROUND(SUM(i.price), 2) AS gmv,
            ROUND(AVG(i.price), 2) AS avg_price,
            ROUND(AVG(i.freight_value), 2) AS avg_freight,
            ROUND(AVG(o.avg_review_score), 2) AS avg_review,
            ROUND(100.0 * SUM(CASE WHEN o.is_delivered = 1 AND o.is_late = 0 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN o.is_delivered = 1 AND o.is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 1) AS on_time_pct,
            ANY_VALUE(i.product_weight_g) AS weight_g
        FROM fact_order_items i
        JOIN fact_orders o ON i.order_id = o.order_id
        GROUP BY i.product_id
        HAVING COUNT(*) >= 10 AND AVG(o.avg_review_score) IS NOT NULL
        ORDER BY avg_review ASC, units_sold DESC
        LIMIT 50
    """).fetchall()

    cross_cat = con.execute("""
        WITH order_cats AS (
            SELECT DISTINCT order_id, product_category_display AS cat FROM fact_order_items
        )
        SELECT a.cat AS cat_a, b.cat AS cat_b, COUNT(*) AS co_orders
        FROM order_cats a
        JOIN order_cats b ON a.order_id = b.order_id AND a.cat < b.cat
        GROUP BY 1, 2
        ORDER BY co_orders DESC
        LIMIT 30
    """).fetchall()

    products_json = {
        "categories": [
            {
                "slug": r[0], "name": r[1], "orders": int(r[2]), "items": int(r[3]),
                "gmv": float(r[4]), "freight": float(r[5]), "avg_price": float(r[6]),
                "freight_ratio_pct": float(r[7] or 0), "avg_review": float(r[8] or 0),
                "on_time_pct": float(r[9] or 0),
                "yoy_growth_pct": round((r[10] - r[11]) * 100.0 / r[11], 2) if r[11] > 0 else None,
                "catalog_skus": int(r[12]), "avg_weight_g": float(r[13]), "avg_volume_cm3": float(r[14]),
            }
            for r in cats_full
        ],
        "top_products": [
            {
                "product_id": r[0], "short_id": f"PRD-{r[0][:6].upper()}", "category": r[1],
                "units": int(r[2]), "orders": int(r[3]), "gmv": float(r[4]),
                "avg_price": float(r[5]), "avg_freight": float(r[6]),
                "avg_review": float(r[7] or 0), "on_time_pct": float(r[8] or 0),
                "weight_g": int(r[9] or 0),
            }
            for r in top_products
        ],
        "challenged_products": [
            {
                "product_id": r[0], "short_id": f"PRD-{r[0][:6].upper()}", "category": r[1],
                "units": int(r[2]), "orders": int(r[3]), "gmv": float(r[4]),
                "avg_price": float(r[5]), "avg_freight": float(r[6]),
                "avg_review": float(r[7] or 0), "on_time_pct": float(r[8] or 0),
                "weight_g": int(r[9] or 0),
            }
            for r in challenged_products
        ],
        "cross_category_pairs": [
            {"category_a": r[0], "category_b": r[1], "co_orders": int(r[2])}
            for r in cross_cat
        ],
    }
    (OUT_DATA / "products_summary.json").write_text(json.dumps(products_json, separators=(",", ":")), encoding="utf-8")

    # 3. SELLERS SCORECARD (ALL 3,095 SELLERS)
    # Note: distinguish direct item GMV/freight vs order-level review & delivery attribution (and single-seller vs multi-seller)
    sellers_rows = con.execute("""
        WITH seller_orders AS (
            SELECT
                i.seller_id,
                i.order_id,
                SUM(i.price) AS seller_order_gmv,
                SUM(i.freight_value) AS seller_order_freight,
                COUNT(*) AS seller_order_items,
                ANY_VALUE(o.order_status) AS order_status,
                ANY_VALUE(o.distinct_seller_count) AS order_seller_count,
                ANY_VALUE(o.avg_review_score) AS avg_review_score,
                ANY_VALUE(o.is_delivered) AS is_delivered,
                ANY_VALUE(o.is_late) AS is_late,
                ANY_VALUE(o.carrier_handover_hours) AS handover_hrs,
                ANY_VALUE(o.total_delivery_days) AS delivery_days
            FROM fact_order_items i
            JOIN fact_orders o ON i.order_id = o.order_id
            GROUP BY i.seller_id, i.order_id
        ),
        seller_cat AS (
            SELECT seller_id, ARG_MAX(product_category_display, cat_gmv) AS primary_category
            FROM (
                SELECT seller_id, product_category_display, SUM(price) AS cat_gmv
                FROM fact_order_items GROUP BY 1, 2
            ) GROUP BY 1
        )
        SELECT
            s.seller_id,
            s.seller_state,
            s.seller_city_clean,
            COALESCE(sc.primary_category, 'Unknown') AS primary_category,
            COUNT(DISTINCT so.order_id) AS orders,
            COALESCE(SUM(so.seller_order_items), 0) AS items,
            ROUND(COALESCE(SUM(so.seller_order_gmv), 0), 2) AS gmv,
            ROUND(COALESCE(SUM(so.seller_order_freight), 0), 2) AS freight,
            SUM(CASE WHEN so.order_seller_count > 1 THEN 1 ELSE 0 END) AS multi_seller_orders,
            SUM(CASE WHEN so.order_status = 'canceled' THEN 1 ELSE 0 END) AS canceled_orders,
            ROUND(AVG(so.avg_review_score), 3) AS avg_review,
            COUNT(so.avg_review_score) AS reviewed_orders,
            SUM(CASE WHEN so.is_delivered = 1 AND so.is_late IS NOT NULL THEN 1 ELSE 0 END) AS eligible_deliveries,
            SUM(CASE WHEN so.is_delivered = 1 AND so.is_late = 0 THEN 1 ELSE 0 END) AS on_time_deliveries,
            ROUND(AVG(so.handover_hrs), 2) AS avg_handover_hrs,
            ROUND(AVG(so.delivery_days), 2) AS avg_delivery_days,
            ROUND(AVG(CASE WHEN so.order_seller_count = 1 THEN so.avg_review_score END), 3) AS solo_avg_review
        FROM dim_sellers s
        LEFT JOIN seller_orders so ON s.seller_id = so.seller_id
        LEFT JOIN seller_cat sc ON s.seller_id = sc.seller_id
        GROUP BY 1, 2, 3, 4
        ORDER BY gmv DESC
    """).fetchall()

    sellers_json = {
        "total_sellers": len(sellers_rows),
        "methodology": {
            "gmv_and_freight": "Directly attributed at item grain (`order_items` belonging strictly to that seller).",
            "order_outcomes": "Reviews, delivery SLA, and cancellations occur at `order_id` grain; multi-seller orders (`multi_seller_orders`) share order-level review and delivery outcomes across participating sellers and are tracked transparently via `solo_avg_review`.",
            "default_weights": {"on_time": 0.35, "review": 0.30, "volume_gmv": 0.20, "fulfillment_reliability": 0.15},
        },
        "sellers": [
            {
                "seller_id": r[0], "short_id": f"SLR-{r[0][:6].upper()}",
                "state": r[1], "city": r[2].title(), "primary_category": r[3],
                "orders": int(r[4]), "items": int(r[5]), "gmv": float(r[6]), "freight": float(r[7]),
                "multi_seller_orders": int(r[8]), "canceled_orders": int(r[9]),
                "avg_review": float(r[10]) if r[10] is not None else None,
                "reviewed_orders": int(r[11]),
                "eligible_deliveries": int(r[12]),
                "on_time_rate": round(r[13] * 100.0 / r[12], 2) if r[12] > 0 else None,
                "avg_handover_hrs": float(r[14]) if r[14] is not None else None,
                "avg_delivery_days": float(r[15]) if r[15] is not None else None,
                "solo_avg_review": float(r[16]) if r[16] is not None else None,
            }
            for r in sellers_rows
        ],
    }
    (OUT_DATA / "sellers_summary.json").write_text(json.dumps(sellers_json, separators=(",", ":")), encoding="utf-8")

    # 4. LOGISTICS & FULFILLMENT SUMMARY
    stage_stats = con.execute("""
        SELECT
            COUNT(*) AS total_orders,
            SUM(CASE WHEN order_approved_at IS NOT NULL THEN 1 ELSE 0 END) AS approved_cnt,
            SUM(CASE WHEN order_delivered_carrier_date IS NOT NULL THEN 1 ELSE 0 END) AS carrier_cnt,
            SUM(CASE WHEN is_delivered = 1 THEN 1 ELSE 0 END) AS delivered_cnt,
            SUM(CASE WHEN order_status = 'canceled' THEN 1 ELSE 0 END) AS canceled_cnt,
            SUM(CASE WHEN order_status = 'unavailable' THEN 1 ELSE 0 END) AS unavailable_cnt,
            SUM(CASE WHEN order_status IN ('shipped', 'invoiced', 'processing', 'created', 'approved') THEN 1 ELSE 0 END) AS in_progress_cnt,
            COUNT(approval_hours) AS valid_approval_n,
            ROUND(AVG(approval_hours), 2) AS mean_approval_hrs,
            ROUND(MEDIAN(approval_hours), 2) AS med_approval_hrs,
            ROUND(QUANTILE_CONT(approval_hours, 0.9), 2) AS p90_approval_hrs,
            COUNT(carrier_handover_hours) AS valid_handover_n,
            ROUND(AVG(carrier_handover_hours), 2) AS mean_handover_hrs,
            ROUND(MEDIAN(carrier_handover_hours), 2) AS med_handover_hrs,
            ROUND(QUANTILE_CONT(carrier_handover_hours, 0.9), 2) AS p90_handover_hrs,
            COUNT(last_mile_days) AS valid_lastmile_n,
            ROUND(AVG(last_mile_days), 2) AS mean_lastmile_days,
            ROUND(MEDIAN(last_mile_days), 2) AS med_lastmile_days,
            ROUND(QUANTILE_CONT(last_mile_days, 0.9), 2) AS p90_lastmile_days,
            COUNT(total_delivery_days) AS valid_total_n,
            ROUND(AVG(total_delivery_days), 2) AS mean_total_days,
            ROUND(MEDIAN(total_delivery_days), 2) AS med_total_days,
            ROUND(QUANTILE_CONT(total_delivery_days, 0.9), 2) AS p90_total_days,
            ROUND(AVG(CASE WHEN is_delivered = 1 AND order_delivered_customer_date IS NOT NULL
                THEN EPOCH(order_estimated_delivery_date - order_purchase_timestamp) / 86400.0 END), 2) AS mean_estimated_days
        FROM fact_orders
    """).fetchone()

    delay_vs_review = con.execute("""
        SELECT
            CASE
                WHEN delay_days <= -7 THEN 'Early > 7d'
                WHEN delay_days <= -1 THEN 'Early 1–7d'
                WHEN delay_days <= 0 THEN 'On Time (0–1d)'
                WHEN delay_days <= 3 THEN 'Late 1–3d'
                WHEN delay_days <= 7 THEN 'Late 4–7d'
                WHEN delay_days <= 14 THEN 'Late 8–14d'
                ELSE 'Late 15+d'
            END AS bucket,
            MIN(CASE
                WHEN delay_days <= -7 THEN 1
                WHEN delay_days <= -1 THEN 2
                WHEN delay_days <= 0 THEN 3
                WHEN delay_days <= 3 THEN 4
                WHEN delay_days <= 7 THEN 5
                WHEN delay_days <= 14 THEN 6
                ELSE 7
            END) AS ord,
            COUNT(*) AS orders,
            ROUND(AVG(avg_review_score), 3) AS avg_review,
            ROUND(100.0 * SUM(CASE WHEN avg_review_score <= 2 THEN 1 ELSE 0 END) / COUNT(avg_review_score), 2) AS low_review_pct
        FROM fact_orders
        WHERE is_delivered = 1 AND delay_days IS NOT NULL AND avg_review_score IS NOT NULL
        GROUP BY 1 ORDER BY ord
    """).fetchall()

    state_logistics = con.execute("""
        SELECT
            customer_state AS state,
            COUNT(*) AS eligible_orders,
            ROUND(AVG(total_delivery_days), 2) AS mean_days,
            ROUND(QUANTILE_CONT(total_delivery_days, 0.1), 2) AS p10_days,
            ROUND(QUANTILE_CONT(total_delivery_days, 0.25), 2) AS q1_days,
            ROUND(MEDIAN(total_delivery_days), 2) AS median_days,
            ROUND(QUANTILE_CONT(total_delivery_days, 0.75), 2) AS q3_days,
            ROUND(QUANTILE_CONT(total_delivery_days, 0.9), 2) AS p90_days,
            ROUND(100.0 * SUM(CASE WHEN is_late = 1 THEN 1 ELSE 0 END) / COUNT(*), 2) AS late_pct,
            ROUND(AVG(total_freight), 2) AS avg_freight
        FROM fact_orders
        WHERE is_delivered = 1 AND is_late IS NOT NULL AND total_delivery_days IS NOT NULL
        GROUP BY 1 ORDER BY mean_days DESC
    """).fetchall()

    # Seller state to customer state logistics heatmap
    origin_dest_matrix = con.execute("""
        WITH order_primary_seller AS (
            SELECT
                o.order_id,
                s.seller_state,
                o.customer_state,
                o.total_delivery_days,
                o.is_late,
                o.total_freight
            FROM fact_orders o
            JOIN dim_sellers s ON o.primary_seller_id = s.seller_id
            WHERE o.is_delivered = 1 AND o.is_late IS NOT NULL
        )
        SELECT
            seller_state,
            customer_state,
            COUNT(*) AS orders,
            ROUND(AVG(total_delivery_days), 2) AS avg_days,
            ROUND(100.0 * SUM(is_late) / COUNT(*), 2) AS late_pct,
            ROUND(AVG(total_freight), 2) AS avg_freight
        FROM order_primary_seller
        GROUP BY 1, 2
        HAVING COUNT(*) >= 15
        ORDER BY orders DESC
    """).fetchall()

    delivery_hist = con.execute("""
        SELECT
            LEAST(45, GREATEST(0, FLOOR(total_delivery_days)::INT)) AS day_bin,
            COUNT(*) AS orders
        FROM fact_orders
        WHERE is_delivered = 1 AND total_delivery_days IS NOT NULL
        GROUP BY 1 ORDER BY 1
    """).fetchall()

    logistics_json = {
        "funnel": {
            "total_orders": int(stage_stats[0]),
            "approved": int(stage_stats[1]),
            "carrier_handover": int(stage_stats[2]),
            "delivered": int(stage_stats[3]),
            "canceled": int(stage_stats[4]),
            "unavailable": int(stage_stats[5]),
            "in_progress": int(stage_stats[6]),
        },
        "stage_durations": {
            "approval_hours": {"eligible_n": int(stage_stats[7]), "mean": float(stage_stats[8]), "median": float(stage_stats[9]), "p90": float(stage_stats[10])},
            "carrier_handover_hours": {"eligible_n": int(stage_stats[11]), "mean": float(stage_stats[12]), "median": float(stage_stats[13]), "p90": float(stage_stats[14]), "excluded_inverted": 1359},
            "last_mile_days": {"eligible_n": int(stage_stats[15]), "mean": float(stage_stats[16]), "median": float(stage_stats[17]), "p90": float(stage_stats[18]), "excluded_inverted": 23},
            "total_delivery_days": {"eligible_n": int(stage_stats[19]), "mean": float(stage_stats[20]), "median": float(stage_stats[21]), "p90": float(stage_stats[22]), "mean_estimated_days": float(stage_stats[23])},
        },
        "delay_vs_review": [
            {"bucket": r[0], "orders": int(r[2]), "avg_review": float(r[3]), "low_review_pct": float(r[4])}
            for r in delay_vs_review
        ],
        "state_logistics": [
            {
                "state": r[0], "orders": int(r[1]), "mean_days": float(r[2]),
                "p10": float(r[3]), "q1": float(r[4]), "median": float(r[5]),
                "q3": float(r[6]), "p90": float(r[7]), "late_pct": float(r[8]), "avg_freight": float(r[9]),
            }
            for r in state_logistics
        ],
        "origin_dest_corridors": [
            {"seller_state": r[0], "customer_state": r[1], "orders": int(r[2]), "avg_days": float(r[3]), "late_pct": float(r[4]), "avg_freight": float(r[5])}
            for r in origin_dest_matrix
        ],
        "delivery_histogram": [{"day": int(r[0]), "orders": int(r[1])} for r in delivery_hist],
    }
    (OUT_DATA / "logistics_summary.json").write_text(json.dumps(logistics_json, separators=(",", ":")), encoding="utf-8")

    # 5. PAYMENTS SUMMARY (payment grain)
    pay_types = con.execute("""
        SELECT
            payment_type,
            COUNT(*) AS transactions,
            COUNT(DISTINCT order_id) AS orders,
            ROUND(SUM(payment_value), 2) AS total_value,
            ROUND(AVG(payment_value), 2) AS avg_value,
            ROUND(AVG(payment_installments), 2) AS avg_installments
        FROM fact_order_payments
        GROUP BY 1 ORDER BY total_value DESC
    """).fetchall()

    inst_dist = con.execute("""
        SELECT
            payment_installments AS installments,
            COUNT(*) AS transactions,
            ROUND(SUM(payment_value), 2) AS total_value,
            ROUND(AVG(payment_value), 2) AS avg_ticket
        FROM fact_order_payments
        WHERE payment_type = 'credit_card'
        GROUP BY 1 ORDER BY 1
    """).fetchall()

    multi_pay = con.execute("""
        WITH order_p AS (
            SELECT
                order_id,
                COUNT(*) AS pay_rows,
                STRING_AGG(DISTINCT payment_type, ' + ' ORDER BY payment_type) AS combo,
                SUM(payment_value) AS total_pay
            FROM fact_order_payments
            GROUP BY order_id
        )
        SELECT
            CASE WHEN pay_rows = 1 THEN 'Single Payment (' || combo || ')' ELSE 'Multi-Payment (' || combo || ')' END AS pattern,
            COUNT(*) AS orders,
            ROUND(SUM(total_pay), 2) AS total_value,
            ROUND(AVG(total_pay), 2) AS avg_value
        FROM order_p
        GROUP BY 1 ORDER BY orders DESC
        LIMIT 12
    """).fetchall()

    pay_monthly = con.execute("""
        SELECT
            strftime(o.order_purchase_timestamp, '%Y-%m') AS month,
            p.payment_type,
            ROUND(SUM(p.payment_value), 2) AS value,
            COUNT(*) AS tx_count
        FROM fact_order_payments p
        JOIN fact_orders o ON p.order_id = o.order_id
        WHERE p.payment_type IN ('credit_card', 'boleto', 'voucher', 'debit_card')
        GROUP BY 1, 2 ORDER BY 1, 2
    """).fetchall()

    pay_by_state = con.execute("""
        SELECT
            o.customer_state AS state,
            ROUND(SUM(CASE WHEN p.payment_type = 'credit_card' THEN p.payment_value ELSE 0 END), 2) AS credit_card,
            ROUND(SUM(CASE WHEN p.payment_type = 'boleto' THEN p.payment_value ELSE 0 END), 2) AS boleto,
            ROUND(SUM(CASE WHEN p.payment_type = 'voucher' THEN p.payment_value ELSE 0 END), 2) AS voucher,
            ROUND(SUM(CASE WHEN p.payment_type = 'debit_card' THEN p.payment_value ELSE 0 END), 2) AS debit_card,
            ROUND(AVG(CASE WHEN p.payment_type = 'credit_card' THEN p.payment_installments END), 2) AS avg_cc_installments
        FROM fact_order_payments p
        JOIN fact_orders o ON p.order_id = o.order_id
        GROUP BY 1 ORDER BY (credit_card + boleto + voucher + debit_card) DESC
    """).fetchall()

    payments_json = {
        "payment_types": [
            {"type": r[0], "transactions": int(r[1]), "orders": int(r[2]), "total_value": float(r[3]), "avg_value": float(r[4]), "avg_installments": float(r[5])}
            for r in pay_types
        ],
        "installment_curve": [
            {"installments": int(r[0]), "transactions": int(r[1]), "total_value": float(r[2]), "avg_ticket": float(r[3])}
            for r in inst_dist
        ],
        "multi_payment_patterns": [
            {"pattern": r[0], "orders": int(r[1]), "total_value": float(r[2]), "avg_value": float(r[3])}
            for r in multi_pay
        ],
        "monthly_mix": [
            {"month": r[0], "type": r[1], "value": float(r[2]), "tx_count": int(r[3])}
            for r in pay_monthly
        ],
        "state_mix": [
            {"state": r[0], "credit_card": float(r[1]), "boleto": float(r[2]), "voucher": float(r[3]), "debit_card": float(r[4]), "avg_cc_installments": float(r[5] or 0)}
            for r in pay_by_state
        ],
    }
    (OUT_DATA / "payments_summary.json").write_text(json.dumps(payments_json, separators=(",", ":")), encoding="utf-8")

    # 6. GEOGRAPHY SUMMARY (States, Top Cities, Origin-Destination Flows)
    # State hubs (weighted centroid or capital coordinates from dim_customers median)
    state_geo = con.execute("""
        WITH cust_agg AS (
            SELECT
                o.customer_state AS state,
                COUNT(*) AS orders,
                COUNT(DISTINCT o.customer_unique_id) AS customers,
                ROUND(SUM(o.total_gmv), 2) AS gmv,
                ROUND(SUM(o.total_freight), 2) AS freight,
                ROUND(SUM(o.total_payment_value), 2) AS payment,
                ROUND(AVG(o.avg_review_score), 3) AS avg_review,
                ROUND(AVG(o.total_delivery_days), 2) AS avg_delivery_days,
                ROUND(100.0 * SUM(CASE WHEN o.is_delivered = 1 AND o.is_late = 1 THEN 1 ELSE 0 END) /
                      NULLIF(SUM(CASE WHEN o.is_delivered = 1 AND o.is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 2) AS late_pct,
                ROUND(MEDIAN(c.lat), 5) AS lat,
                ROUND(MEDIAN(c.lng), 5) AS lng
            FROM fact_orders o
            JOIN dim_customers c ON o.customer_id = c.customer_id
            GROUP BY 1
        ),
        sell_agg AS (
            SELECT
                s.seller_state AS state,
                COUNT(DISTINCT s.seller_id) AS sellers,
                ROUND(COALESCE(SUM(i.price), 0), 2) AS seller_gmv
            FROM dim_sellers s
            LEFT JOIN fact_order_items i ON s.seller_id = i.seller_id
            GROUP BY 1
        )
        SELECT
            ca.state, ca.orders, ca.customers, ca.gmv, ca.freight, ca.payment,
            ca.avg_review, ca.avg_delivery_days, ca.late_pct, ca.lat, ca.lng,
            COALESCE(sa.sellers, 0) AS sellers, COALESCE(sa.seller_gmv, 0) AS seller_gmv
        FROM cust_agg ca
        LEFT JOIN sell_agg sa ON ca.state = sa.state
        ORDER BY ca.gmv DESC
    """).fetchall()

    top_cities = con.execute("""
        SELECT
            c.customer_city_clean AS city,
            c.customer_state AS state,
            COUNT(*) AS orders,
            COUNT(DISTINCT o.customer_unique_id) AS customers,
            ROUND(SUM(o.total_gmv), 2) AS gmv,
            ROUND(AVG(o.total_freight), 2) AS avg_freight,
            ROUND(AVG(o.total_delivery_days), 2) AS avg_delivery_days,
            ROUND(100.0 * SUM(CASE WHEN o.is_delivered = 1 AND o.is_late = 1 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN o.is_delivered = 1 AND o.is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 2) AS late_pct,
            ROUND(MEDIAN(c.lat), 4) AS lat,
            ROUND(MEDIAN(c.lng), 4) AS lng
        FROM fact_orders o
        JOIN dim_customers c ON o.customer_id = c.customer_id
        GROUP BY 1, 2
        ORDER BY gmv DESC
        LIMIT 120
    """).fetchall()

    # Aggregated seller-state -> customer-state arcs (top 80 trade corridors)
    flows = con.execute("""
        SELECT
            s.seller_state AS origin_state,
            o.customer_state AS dest_state,
            COUNT(*) AS orders,
            ROUND(SUM(o.total_gmv), 2) AS gmv,
            ROUND(AVG(o.total_freight), 2) AS avg_freight,
            ROUND(AVG(o.total_delivery_days), 2) AS avg_delivery_days,
            ROUND(100.0 * SUM(CASE WHEN o.is_delivered = 1 AND o.is_late = 1 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN o.is_delivered = 1 AND o.is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 2) AS late_pct
        FROM fact_orders o
        JOIN dim_sellers s ON o.primary_seller_id = s.seller_id
        WHERE s.seller_state != o.customer_state
        GROUP BY 1, 2
        ORDER BY orders DESC
        LIMIT 90
    """).fetchall()

    geo_json = {
        "note": "Aggregated seller-to-customer origin/destination relationships; not verified physical carrier transit routes.",
        "states": [
            {
                "state": r[0], "name": STATE_NAMES.get(r[0], r[0]), "region": BRAZIL_REGIONS.get(r[0], "Unknown"),
                "orders": int(r[1]), "customers": int(r[2]), "gmv": float(r[3]), "freight": float(r[4]),
                "payment": float(r[5]), "avg_review": float(r[6] or 0), "avg_delivery_days": float(r[7] or 0),
                "late_pct": float(r[8] or 0), "lat": float(r[9]), "lng": float(r[10]),
                "sellers": int(r[11]), "seller_gmv": float(r[12]),
            }
            for r in state_geo
        ],
        "top_cities": [
            {
                "city": r[0].title(), "state": r[1], "orders": int(r[2]), "customers": int(r[3]),
                "gmv": float(r[4]), "avg_freight": float(r[5]), "avg_delivery_days": float(r[6] or 0),
                "late_pct": float(r[7] or 0), "lat": float(r[8]), "lng": float(r[9]),
            }
            for r in top_cities
        ],
        "flows": [
            {
                "origin": r[0], "destination": r[1], "orders": int(r[2]), "gmv": float(r[3]),
                "avg_freight": float(r[4]), "avg_delivery_days": float(r[5] or 0), "late_pct": float(r[6] or 0),
            }
            for r in flows
        ],
    }
    (OUT_DATA / "geo_summary.json").write_text(json.dumps(geo_json, separators=(",", ":")), encoding="utf-8")
    print("Wrote domain JSONs: customers_rfm, products_summary, sellers_summary, logistics_summary, payments_summary, geo_summary")


def main() -> None:
    con = setup_duckdb()
    build_star_schema(con)
    write_binary_worker_cubes(con)
    build_executive_and_governance(con)
    build_domain_summaries(con)
    print("Phase 2 ETL preprocessing completed successfully.")


if __name__ == "__main__":
    main()
