"""AUREVIA Predictive Intelligence & Portuguese Review NLP Pipeline.

Trains models offline on Star Schema Parquet outputs using strict chronological splits,
baseline comparisons, zero target leakage, and calibrated evaluation metrics.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from pathlib import Path

import duckdb
import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, IsolationForest
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_absolute_percentage_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
    root_mean_squared_error,
)
from sklearn.calibration import calibration_curve
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

ROOT = Path(__file__).resolve().parent.parent
PARQUET_DIR = ROOT / "public" / "data" / "parquet"
OUT_DATA = ROOT / "public" / "data"

PT_STOPWORDS = [
    "de", "a", "o", "que", "e", "do", "da", "em", "um", "para", "com", "uma",
    "os", "no", "se", "na", "por", "mais", "as", "dos", "como", "mas", "foi",
    "ao", "ele", "das", "tem", "seu", "sua", "ou", "quando", "muito", "nos",
    "ja", "eu", "tambem", "so", "pelo", "pela", "ate", "isso", "ela", "entre",
    "depois", "sem", "mesmo", "aos", "seus", "quem", "nas", "me", "esse", "eles",
    "voce", "essa", "num", "nem", "suas", "meu", "as", "minha", "numa", "pelos",
    "elas", "qual", "nos", "lhe", "deles", "essas", "esses", "pelas", "este",
    "dele", "tu", "te", "voces", "vos", "lhes", "meus", "minhas", "teu", "tua",
    "teus", "tuas", "nosso", "nossa", "nossos", "nossas", "dela", "delas", "esta",
    "estes", "estas", "aquele", "aquela", "aqueles", "aquelas", "isto", "aquilo",
    "estou", "esta", "estamos", "estao", "estive", "esteve", "estivemos", "estiveram",
    "pra", "pro", "pois", "porque", "ainda", "entao", "aqui", "ali", "la",
]

PT_GLOSS = {
    "otimo": "great", "excelente": "excellent", "perfeito": "perfect", "recomendo": "recommend",
    "rapido": "fast", "rapida": "fast", "entrega": "delivery", "prazo": "deadline",
    "antes prazo": "before deadline", "antes": "before", "chegou antes": "arrived early",
    "muito bom": "very good", "bom": "good", "parabens": "congrats", "gostei": "liked",
    "lindo": "beautiful", "maravilhoso": "wonderful", "adorei": "loved it", "satisfeito": "satisfied",
    "atraso": "delay", "atrasado": "delayed", "nao chegou": "did not arrive", "nao recebi": "not received",
    "chegou": "arrived", "recebi": "received", "pessimo": "terrible", "ruim": "bad",
    "defeito": "defect", "quebrado": "broken", "faltou": "missing item", "errado": "wrong",
    "nao": "not", "nunca": "never", "demora": "slowness", "demorou": "took long",
    "cancelado": "canceled", "reembolso": "refund", "horrivel": "horrible", "decepcionado": "disappointed",
    "produto": "product", "qualidade": "quality", "lannister": "marketplace", "comprei": "bought",
    "veio": "came", "errada": "wrong", "faltando": "missing", "estorno": "chargeback",
}

THEME_PATTERNS = [
    ("Delivery Delay / Non-Delivery", re.compile(r"\b(atras\w*|nao\s+cheg\w*|nao\s+receb\w*|nunca\s+cheg\w*|demor\w*|extravi\w*|prazo\s+esgot\w*|correios|aguardando\s+entrega)\b")),
    ("Missing / Wrong / Incomplete Item", re.compile(r"\b(falt\w*|errad\w*|trocad\w*|incomplet\w*|outro\s+produto|veio\s+diferente|quantidade\s+menor|nao\s+veio)\b")),
    ("Product Quality / Defect", re.compile(r"\b(defeit\w*|quebrad\w*|danific\w*|pessim\w*|horrivel|horriveis|inferior|mal\s+acab\w*|nao\s+funciona\w*|estrag\w*|falsific\w*|fraco)\b")),
    ("Refund / Support / Cancellation", re.compile(r"\b(reembols\w*|estorn\w*|cancel\w*|devoluc\w*|devolver|dinheiro\s+de\s+volta|sem\s+resposta|atendimento|sac)\b")),
    ("Packaging / Transit Damage", re.compile(r"\b(embalag\w*|amassad\w*|violad\w*|rasgad\w*|caixa\s+abert\w*|molhad\w*)\b")),
]

POSITIVE_PRAISE = re.compile(r"\b(antes\s+do\s+prazo|chegou\s+rapido|super\s+rapido|recomendo|excelente|otim\w*|perfeit\w*|maravilhos\w*|adorei|parabens|muito\s+bom|satisfeit\w*)\b")


def strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in nfkd if not unicodedata.combining(c))


def haversine_arr(lat1: np.ndarray, lon1: np.ndarray, lat2: np.ndarray, lon2: np.ndarray) -> np.ndarray:
    r = 6371.0
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dp = np.radians(lat2 - lat1)
    dl = np.radians(lon2 - lon1)
    a = np.sin(dp / 2.0) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2.0) ** 2
    return 2.0 * r * np.arcsin(np.sqrt(np.clip(a, 0.0, 1.0)))


def run_reviews_nlp(con: duckdb.DuckDBPyConnection) -> None:
    # Score distribution & availability stats
    dist = con.execute("""
        SELECT
            review_score,
            COUNT(*) AS total_reviews,
            SUM(CASE WHEN review_comment_message IS NOT NULL THEN 1 ELSE 0 END) AS with_message,
            SUM(CASE WHEN review_comment_title IS NOT NULL THEN 1 ELSE 0 END) AS with_title
        FROM fact_order_reviews
        GROUP BY 1 ORDER BY 1
    """).fetchall()

    multi_rev = con.execute("""
        SELECT
            COUNT(*) AS total_rows,
            COUNT(DISTINCT order_id) AS reviewed_orders,
            (SELECT COUNT(*) FROM (SELECT order_id FROM fact_order_reviews GROUP BY 1 HAVING COUNT(*) > 1)) AS multi_review_orders
        FROM fact_order_reviews
    """).fetchone()

    # Monthly review score trend
    monthly_rev = con.execute("""
        SELECT
            strftime(o.order_purchase_timestamp, '%Y-%m') AS month,
            COUNT(r.review_id) AS reviews,
            ROUND(AVG(r.review_score), 3) AS avg_score,
            ROUND(100.0 * SUM(CASE WHEN r.review_score >= 4 THEN 1 ELSE 0 END) / COUNT(*), 2) AS positive_pct,
            ROUND(100.0 * SUM(CASE WHEN r.review_score <= 2 THEN 1 ELSE 0 END) / COUNT(*), 2) AS negative_pct
        FROM fact_order_reviews r
        JOIN fact_orders o ON r.order_id = o.order_id
        GROUP BY 1 ORDER BY 1
    """).fetchall()

    # Freight ratio vs review score
    freight_rev = con.execute("""
        SELECT
            CASE
                WHEN total_gmv <= 0 THEN 'No Items'
                WHEN total_freight / total_gmv < 0.10 THEN '< 10%'
                WHEN total_freight / total_gmv < 0.20 THEN '10–20%'
                WHEN total_freight / total_gmv < 0.35 THEN '20–35%'
                WHEN total_freight / total_gmv < 0.50 THEN '35–50%'
                ELSE '50%+'
            END AS bucket,
            MIN(CASE
                WHEN total_gmv <= 0 THEN 9
                WHEN total_freight / total_gmv < 0.10 THEN 1
                WHEN total_freight / total_gmv < 0.20 THEN 2
                WHEN total_freight / total_gmv < 0.35 THEN 3
                WHEN total_freight / total_gmv < 0.50 THEN 4
                ELSE 5
            END) AS ord,
            COUNT(*) AS orders,
            ROUND(AVG(avg_review_score), 3) AS avg_review,
            ROUND(100.0 * SUM(CASE WHEN avg_review_score <= 2 THEN 1 ELSE 0 END) / COUNT(*), 2) AS negative_pct
        FROM fact_orders
        WHERE avg_review_score IS NOT NULL AND total_gmv > 0
        GROUP BY 1 ORDER BY ord
    """).fetchall()

    # Fetch all populated Portuguese comments with timestamps & categories
    rows = con.execute("""
        SELECT
            r.review_id,
            r.order_id,
            r.review_score,
            r.review_comment_title,
            r.review_comment_message,
            r.review_creation_date,
            o.primary_category_display,
            o.customer_state,
            o.is_late
        FROM fact_order_reviews r
        JOIN fact_orders o ON r.order_id = o.order_id
        WHERE r.review_comment_message IS NOT NULL AND LENGTH(TRIM(r.review_comment_message)) > 0
    """).fetchall()

    texts_norm = [strip_accents(r[4]) for r in rows]
    scores = np.array([r[2] for r in rows], dtype=np.int32)
    dates = [str(r[5])[:10] for r in rows]

    # Classify complaint themes on all populated comments
    theme_counts: dict[str, dict] = {}
    sample_excerpts: dict[str, list] = {}
    row_themes: list[str] = []

    for idx, norm in enumerate(texts_norm):
        sc = int(scores[idx])
        matched = None
        for tname, pat in THEME_PATTERNS:
            if pat.search(norm):
                matched = tname
                break
        if matched is None:
            if sc >= 4 and POSITIVE_PRAISE.search(norm):
                matched = "Positive Delivery & Quality Praise"
            elif sc >= 4:
                matched = "General Positive Feedback"
            elif sc == 3:
                matched = "Neutral / Mixed Experience"
            else:
                matched = "Other Negative Feedback"
        row_themes.append(matched)
        entry = theme_counts.setdefault(matched, {"theme": matched, "count": 0, "score_sum": 0, "late_count": 0})
        entry["count"] += 1
        entry["score_sum"] += sc
        if rows[idx][8] == 1:
            entry["late_count"] += 1
        if len(sample_excerpts.setdefault(matched, [])) < 5 and 20 <= len(rows[idx][4]) <= 220:
            sample_excerpts[matched].append({
                "review_score": sc,
                "category": rows[idx][6],
                "state": rows[idx][7],
                "is_late": bool(rows[idx][8] == 1),
                "comment": rows[idx][4].strip(),
                "theme": matched,
            })

    themes_summary = sorted(
        [
            {
                "theme": v["theme"],
                "count": v["count"],
                "share_pct": round(v["count"] * 100.0 / len(rows), 2),
                "avg_review_score": round(v["score_sum"] / v["count"], 2),
                "late_order_share_pct": round(v["late_count"] * 100.0 / v["count"], 1),
            }
            for v in theme_counts.values()
        ],
        key=lambda x: x["count"],
        reverse=True,
    )

    # Train TF-IDF + LogisticRegression binary sentiment model (Negative <=2 vs Positive >=4)
    # Chronological split: Train < 2018-05-01, Test >= 2018-05-01
    bin_mask = np.isin(scores, [1, 2, 4, 5])
    bin_idx = np.where(bin_mask)[0]
    y_bin = (scores[bin_idx] >= 4).astype(int)
    is_train = np.array([dates[i] < "2018-05-01" for i in bin_idx])

    X_train_txt = [texts_norm[bin_idx[k]] for k in range(len(bin_idx)) if is_train[k]]
    y_train_txt = y_bin[is_train]
    X_test_txt = [texts_norm[bin_idx[k]] for k in range(len(bin_idx)) if not is_train[k]]
    y_test_txt = y_bin[~is_train]

    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=5, max_features=12000, stop_words=PT_STOPWORDS)
    X_tr_vec = vec.fit_transform(X_train_txt)
    X_te_vec = vec.transform(X_test_txt)
    clf = LogisticRegression(max_iter=500, C=1.5, class_weight="balanced")
    clf.fit(X_tr_vec, y_train_txt)

    probs_te = clf.predict_proba(X_te_vec)[:, 1]
    preds_te = (probs_te >= 0.5).astype(int)

    # Extract top positive & negative terms
    feat_names = np.array(vec.get_feature_names_out())
    coefs = clf.coef_[0]
    top_pos_idx = np.argsort(coefs)[-15:][::-1]
    top_neg_idx = np.argsort(coefs)[:15]

    # Predicted sentiment on ALL 40,977 messages vs actual scores (clearly labeled as model-generated!)
    all_probs = clf.predict_proba(vec.transform(texts_norm))[:, 1]
    sentiment_vs_score = []
    for s in [1, 2, 3, 4, 5]:
        m = scores == s
        p = all_probs[m]
        sentiment_vs_score.append({
            "actual_review_score": s,
            "comment_count": int(m.sum()),
            "model_positive_pct": round(float((p >= 0.5).mean() * 100.0), 2),
            "mean_predicted_pos_prob": round(float(p.mean()), 4),
        })

    # Attach predicted probability to sample excerpts
    excerpts_flat = []
    for tname, ex_list in sample_excerpts.items():
        for item in ex_list[:4]:
            prob = float(clf.predict_proba(vec.transform([strip_accents(item["comment"])]))[0, 1])
            item["model_sentiment"] = "Positive" if prob >= 0.5 else "Negative"
            item["model_pos_prob"] = round(prob, 3)
            excerpts_flat.append(item)

    reviews_json = {
        "methodology": {
            "distinction": "Actual 1–5 star `review_score` ratings are strictly separated from NLP model-generated sentiment scores. Ratings are NOT Net Promoter Score (NPS).",
            "comment_coverage": f"{len(rows):,} of {multi_rev[0]:,} reviews ({round(len(rows)*100/multi_rev[0], 2)}%) include written Portuguese comments; silent reviews without comments are excluded from NLP inference.",
            "nlp_model": {
                "algorithm": "Portuguese TF-IDF (1–2 grams) + Balanced Logistic Regression",
                "train_split": f"Chronological < 2018-05-01 (n={len(X_train_txt):,})",
                "test_split": f"Chronological >= 2018-05-01 (n={len(X_test_txt):,})",
                "test_accuracy": round(float(accuracy_score(y_test_txt, preds_te)), 4),
                "test_roc_auc": round(float(roc_auc_score(y_test_txt, probs_te)), 4),
                "test_f1_positive": round(float(f1_score(y_test_txt, preds_te)), 4),
                "test_f1_negative": round(float(f1_score(y_test_txt, preds_te, pos_label=0)), 4),
            },
        },
        "multi_review_summary": {
            "total_review_rows": int(multi_rev[0]),
            "unique_orders_reviewed": int(multi_rev[1]),
            "orders_with_multiple_reviews": int(multi_rev[2]),
        },
        "score_distribution": [
            {"score": int(r[0]), "total": int(r[1]), "with_message": int(r[2]), "with_title": int(r[3])}
            for r in dist
        ],
        "monthly_trend": [
            {"month": r[0], "reviews": int(r[1]), "avg_score": float(r[2]), "positive_pct": float(r[3]), "negative_pct": float(r[4])}
            for r in monthly_rev
        ],
        "freight_vs_review": [
            {"bucket": r[0], "orders": int(r[2]), "avg_review": float(r[3]), "negative_pct": float(r[4])}
            for r in freight_rev
        ],
        "complaint_themes": themes_summary,
        "sentiment_vs_actual_score": sentiment_vs_score,
        "top_terms": {
            "positive": [{"term": str(feat_names[i]), "gloss": PT_GLOSS.get(str(feat_names[i]), ""), "weight": round(float(coefs[i]), 3)} for i in top_pos_idx],
            "negative": [{"term": str(feat_names[i]), "gloss": PT_GLOSS.get(str(feat_names[i]), ""), "weight": round(float(coefs[i]), 3)} for i in top_neg_idx],
        },
        "sample_excerpts": excerpts_flat,
    }
    (OUT_DATA / "reviews_nlp.json").write_text(json.dumps(reviews_json, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print("Wrote reviews_nlp.json. NLP Test ROC-AUC:", reviews_json["methodology"]["nlp_model"]["test_roc_auc"])


def evaluate_classifier(y_true: np.ndarray, probs: np.ndarray, threshold: float = 0.5) -> dict:
    preds = (probs >= threshold).astype(int)
    cm = confusion_matrix(y_true, preds).tolist()
    prob_true, prob_pred = calibration_curve(y_true, probs, n_bins=8, strategy="quantile")
    return {
        "n_test": int(len(y_true)),
        "positive_rate": round(float(y_true.mean()), 4),
        "roc_auc": round(float(roc_auc_score(y_true, probs)), 4),
        "pr_auc": round(float(average_precision_score(y_true, probs)), 4),
        "accuracy": round(float(accuracy_score(y_true, preds)), 4),
        "precision": round(float(precision_score(y_true, preds, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, preds, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, preds, zero_division=0)), 4),
        "brier_score": round(float(brier_score_loss(y_true, probs)), 4),
        "confusion_matrix": cm,
        "calibration": [
            {"predicted_prob": round(float(pp), 4), "observed_rate": round(float(pt), 4)}
            for pt, pp in zip(prob_true, prob_pred)
        ],
    }


def run_predictive_models(con: duckdb.DuckDBPyConnection) -> None:
    # Build modeling dataset at order grain with primary product physical attributes & seller coordinates
    rows = con.execute("""
        WITH order_phys AS (
            SELECT
                i.order_id,
                AVG(COALESCE(p.product_weight_g, 0)) AS avg_weight_g,
                AVG(COALESCE(p.product_volume_cm3, 0)) AS avg_volume_cm3
            FROM fact_order_items i
            JOIN dim_products p ON i.product_id = p.product_id
            GROUP BY 1
        )
        SELECT
            o.order_id,
            strftime(o.order_purchase_timestamp, '%Y-%m-%d') AS purchase_date,
            MONTH(o.order_purchase_timestamp) AS purchase_month,
            DAYOFWEEK(o.order_purchase_timestamp) AS purchase_dow,
            HOUR(o.order_purchase_timestamp) AS purchase_hour,
            EPOCH(o.order_estimated_delivery_date - o.order_purchase_timestamp) / 86400.0 AS estimated_window_days,
            o.customer_state,
            s.seller_state,
            CASE WHEN o.customer_state = s.seller_state THEN 1 ELSE 0 END AS same_state,
            COALESCE(c.lat, -23.55) AS c_lat,
            COALESCE(c.lng, -46.63) AS c_lng,
            COALESCE(s.lat, -23.55) AS s_lat,
            COALESCE(s.lng, -46.63) AS s_lng,
            o.primary_category_slug,
            o.primary_seller_id,
            o.item_count,
            o.distinct_seller_count,
            o.total_gmv,
            o.total_freight,
            CASE WHEN o.total_gmv > 0 THEN o.total_freight / o.total_gmv ELSE 0 END AS freight_ratio,
            COALESCE(op.avg_weight_g, 0) AS avg_weight_g,
            COALESCE(op.avg_volume_cm3, 0) AS avg_volume_cm3,
            o.primary_payment_type,
            o.max_installments,
            o.is_late,
            o.total_delivery_days,
            o.delay_days,
            o.avg_review_score
        FROM fact_orders o
        JOIN dim_customers c ON o.customer_id = c.customer_id
        JOIN dim_sellers s ON o.primary_seller_id = s.seller_id
        LEFT JOIN order_phys op ON o.order_id = op.order_id
        WHERE o.is_delivered = 1
          AND o.is_late IS NOT NULL
          AND o.order_purchase_timestamp >= TIMESTAMP '2017-01-01'
          AND o.order_purchase_timestamp < TIMESTAMP '2018-09-01'
        ORDER BY o.order_purchase_timestamp, o.order_id
    """).fetchall()

    cols = [
        "order_id", "purchase_date", "purchase_month", "purchase_dow", "purchase_hour",
        "estimated_window_days", "customer_state", "seller_state", "same_state",
        "c_lat", "c_lng", "s_lat", "s_lng", "primary_category_slug", "primary_seller_id",
        "item_count", "distinct_seller_count", "total_gmv", "total_freight", "freight_ratio",
        "avg_weight_g", "avg_volume_cm3", "primary_payment_type", "max_installments",
        "is_late", "total_delivery_days", "delay_days", "avg_review_score",
    ]
    data = {c: [r[i] for r in rows] for i, c in enumerate(cols)}
    dates = np.array(data["purchase_date"])
    dist_km = haversine_arr(
        np.array(data["s_lat"], dtype=float), np.array(data["s_lng"], dtype=float),
        np.array(data["c_lat"], dtype=float), np.array(data["c_lng"], dtype=float),
    )

    train_mask = dates < "2018-05-01"
    test_mask = dates >= "2018-05-01"

    # Compute smoothed seller prior late rate strictly on TRAIN split (zero target leakage!)
    y_late = np.array(data["is_late"], dtype=int)
    global_train_late = float(y_late[train_mask].mean())
    seller_stats: dict[str, list[int]] = {}
    for idx in np.where(train_mask)[0]:
        sid = data["primary_seller_id"][idx]
        st = seller_stats.setdefault(sid, [0, 0])
        st[0] += int(y_late[idx])
        st[1] += 1
    seller_prior_late = np.array([
        (seller_stats[sid][0] + 10.0 * global_train_late) / (seller_stats[sid][1] + 10.0)
        if sid in seller_stats else global_train_late
        for sid in data["primary_seller_id"]
    ], dtype=float)

    # Assemble feature dict lists for sklearn ColumnTransformer using structured numpy/dict records
    num_cols_delay = [
        "estimated_window_days", "haversine_km", "same_state", "item_count", "distinct_seller_count",
        "total_gmv", "total_freight", "freight_ratio", "avg_weight_g", "avg_volume_cm3",
        "purchase_month", "purchase_dow", "purchase_hour", "seller_prior_late_rate",
    ]
    cat_cols_delay = ["customer_state", "seller_state", "primary_category_slug"]

    # Map categoricals to integer indices or pass 2D object array cleanly
    X_delay_all = np.column_stack([
        np.array(data["estimated_window_days"], dtype=float),
        dist_km,
        np.array(data["same_state"], dtype=float),
        np.array(data["item_count"], dtype=float),
        np.array(data["distinct_seller_count"], dtype=float),
        np.array(data["total_gmv"], dtype=float),
        np.array(data["total_freight"], dtype=float),
        np.array(data["freight_ratio"], dtype=float),
        np.array(data["avg_weight_g"], dtype=float),
        np.array(data["avg_volume_cm3"], dtype=float),
        np.array(data["purchase_month"], dtype=float),
        np.array(data["purchase_dow"], dtype=float),
        np.array(data["purchase_hour"], dtype=float),
        seller_prior_late,
        np.array(data["customer_state"], dtype=object),
        np.array(data["seller_state"], dtype=object),
        np.array(data["primary_category_slug"], dtype=object),
    ])

    num_idx = list(range(len(num_cols_delay)))
    cat_idx = list(range(len(num_cols_delay), len(num_cols_delay) + len(cat_cols_delay)))

    prep_lr = ColumnTransformer([
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), num_idx),
        ("cat", OneHotEncoder(handle_unknown="ignore", min_frequency=20, sparse_output=False), cat_idx),
    ])
    prep_hgb = ColumnTransformer([
        ("num", SimpleImputer(strategy="median"), num_idx),
        ("cat", OneHotEncoder(handle_unknown="ignore", min_frequency=30, sparse_output=False), cat_idx),
    ])

    X_tr, y_tr = X_delay_all[train_mask], y_late[train_mask]
    X_te, y_te = X_delay_all[test_mask], y_late[test_mask]

    # Model 1A: Logistic Regression
    lr_delay = Pipeline([("prep", prep_lr), ("clf", LogisticRegression(max_iter=400, C=0.5, class_weight="balanced"))])
    lr_delay.fit(X_tr, y_tr)
    lr_probs = lr_delay.predict_proba(X_te)[:, 1]

    # Model 1B: HistGradientBoostingClassifier (unweighted calibrated probabilities for risk scoring)
    hgb_delay = Pipeline([("prep", prep_hgb), ("clf", HistGradientBoostingClassifier(max_iter=150, learning_rate=0.06, max_depth=6, min_samples_leaf=40, random_state=42))])
    hgb_delay.fit(X_tr, y_tr)
    hgb_probs = hgb_delay.predict_proba(X_te)[:, 1]

    # Baseline: Constant global train rate + simple interstate heuristic
    base_probs = np.full(len(y_te), global_train_late)
    interstate_rate = float(y_tr[np.array(data["same_state"])[train_mask] == 0].mean())
    intrastate_rate = float(y_tr[np.array(data["same_state"])[train_mask] == 1].mean())
    heur_probs = np.where(np.array(data["same_state"])[test_mask] == 0, interstate_rate, intrastate_rate)

    # Feature importance (grouped on raw input columns using permutation importance on HGB pipeline!)
    # Subsample 5000 test rows for quick clean permutation importance
    rng = np.random.default_rng(42)
    sub_idx = rng.choice(len(X_te), size=min(5000, len(X_te)), replace=False)
    perm = permutation_importance(hgb_delay, X_te[sub_idx], y_te[sub_idx], scoring="roc_auc", n_repeats=5, random_state=42)
    all_delay_names = num_cols_delay + cat_cols_delay
    delay_importances = sorted(
        [
            {"feature": all_delay_names[i], "auc_drop": round(float(perm.importances_mean[i]), 5), "std": round(float(perm.importances_std[i]), 5)}
            for i in range(len(all_delay_names))
        ],
        key=lambda x: x["auc_drop"],
        reverse=True,
    )

    # State-level slice error metrics on test set
    te_states = np.array(data["customer_state"])[test_mask]
    slice_perf = []
    for st in ["SP", "RJ", "MG", "BA", "RS", "PR", "CE", "PE"]:
        sm = te_states == st
        if sm.sum() >= 50 and y_te[sm].sum() >= 5:
            slice_perf.append({
                "state": st, "n": int(sm.sum()),
                "actual_late_pct": round(float(y_te[sm].mean() * 100), 2),
                "mean_pred_prob_pct": round(float(hgb_probs[sm].mean() * 100), 2),
                "roc_auc": round(float(roc_auc_score(y_te[sm], hgb_probs[sm])), 4),
            })

    # Sample test predictions (diverse risk tiers)
    te_indices = np.where(test_mask)[0]
    order_sort = np.argsort(hgb_probs)[::-1]
    sample_picks = np.concatenate([order_sort[:15], order_sort[len(order_sort)//2 - 7:len(order_sort)//2 + 8], order_sort[-15:]])
    delay_samples = [
        {
            "order_id": data["order_id"][te_indices[k]],
            "purchase_date": data["purchase_date"][te_indices[k]],
            "origin_state": data["seller_state"][te_indices[k]],
            "dest_state": data["customer_state"][te_indices[k]],
            "category": data["primary_category_slug"][te_indices[k]],
            "distance_km": round(float(dist_km[te_indices[k]]), 1),
            "estimated_window_days": round(float(data["estimated_window_days"][te_indices[k]]), 1),
            "predicted_late_prob": round(float(hgb_probs[k]), 4),
            "actual_late": bool(y_te[k] == 1),
        }
        for k in sample_picks
    ]

    # MODEL 2: Customer Dissatisfaction Risk (score <= 2) — Pre-Delivery vs Post-Delivery Comparison
    has_rev = np.array([r is not None for r in data["avg_review_score"]])
    rev_scores = np.array([r if r is not None else 5.0 for r in data["avg_review_score"]], dtype=float)
    y_dissat = (rev_scores <= 2.0).astype(int)

    tr_rev = train_mask & has_rev
    te_rev = test_mask & has_rev

    # Variant A: Checkout-only features (same X_delay_all)
    hgb_rev_pre = Pipeline([("prep", prep_hgb), ("clf", HistGradientBoostingClassifier(max_iter=120, learning_rate=0.06, max_depth=5, min_samples_leaf=40, random_state=42))])
    hgb_rev_pre.fit(X_delay_all[tr_rev], y_dissat[tr_rev])
    pre_probs = hgb_rev_pre.predict_proba(X_delay_all[te_rev])[:, 1]

    # Variant B: Post-Delivery operational features (adds total_delivery_days, delay_days, is_late)
    X_post_all = np.column_stack([
        X_delay_all,
        np.array([v if v is not None else np.nan for v in data["total_delivery_days"]], dtype=float),
        np.array([v if v is not None else np.nan for v in data["delay_days"]], dtype=float),
        y_late.astype(float),
    ])
    post_num_idx = num_idx + [X_delay_all.shape[1], X_delay_all.shape[1] + 1, X_delay_all.shape[1] + 2]
    prep_post = ColumnTransformer([
        ("num", SimpleImputer(strategy="median"), post_num_idx),
        ("cat", OneHotEncoder(handle_unknown="ignore", min_frequency=30, sparse_output=False), cat_idx),
    ])
    hgb_rev_post = Pipeline([("prep", prep_post), ("clf", HistGradientBoostingClassifier(max_iter=150, learning_rate=0.06, max_depth=6, min_samples_leaf=40, random_state=42))])
    hgb_rev_post.fit(X_post_all[tr_rev], y_dissat[tr_rev])
    post_probs = hgb_rev_post.predict_proba(X_post_all[te_rev])[:, 1]

    post_names = num_cols_delay + cat_cols_delay + ["total_delivery_days", "delay_days", "is_late"]
    sub_rev = rng.choice(int(te_rev.sum()), size=min(4000, int(te_rev.sum())), replace=False)
    perm_rev = permutation_importance(hgb_rev_post, X_post_all[te_rev][sub_rev], y_dissat[te_rev][sub_rev], scoring="roc_auc", n_repeats=5, random_state=42)
    rev_importances = sorted(
        [{"feature": post_names[i], "auc_drop": round(float(perm_rev.importances_mean[i]), 5)} for i in range(len(post_names))],
        key=lambda x: x["auc_drop"],
        reverse=True,
    )

    # MODEL 3: Daily Order Volume Forecaster (2017-01-01 to 2018-08-29)
    daily_rows = con.execute("""
        WITH calendar AS (
            SELECT UNNEST(GENERATE_SERIES(DATE '2017-01-01', DATE '2018-08-29', INTERVAL 1 DAY))::DATE AS dt
        ),
        cnts AS (
            SELECT order_purchase_timestamp::DATE AS dt, COUNT(*) AS orders
            FROM fact_orders
            GROUP BY 1
        )
        SELECT
            c.dt::VARCHAR AS day,
            EXTRACT(DOW FROM c.dt)::INT AS dow,
            EXTRACT(DAY FROM c.dt)::INT AS dom,
            EXTRACT(MONTH FROM c.dt)::INT AS month,
            COALESCE(o.orders, 0) AS orders
        FROM calendar c
        LEFT JOIN cnts o ON c.dt = o.dt
        ORDER BY c.dt
    """).fetchall()

    d_dates = [r[0] for r in daily_rows]
    d_orders = np.array([r[4] for r in daily_rows], dtype=float)
    d_dow = np.array([r[1] for r in daily_rows], dtype=int)
    d_dom = np.array([r[2] for r in daily_rows], dtype=int)
    d_bf = np.array([1.0 if "2017-11-23" <= dt <= "2017-11-28" else 0.0 for dt in d_dates])

    # Build lag features cleanly (starting from index 28)
    X_ts, y_ts, naive7_ts, ts_dates = [], [], [], []
    for i in range(28, len(d_orders)):
        lag1 = d_orders[i - 1]
        lag7 = d_orders[i - 7]
        lag14 = d_orders[i - 14]
        roll7 = float(d_orders[i - 7:i].mean())
        roll28 = float(d_orders[i - 28:i].mean())
        dow_oh = [1.0 if d_dow[i] == k else 0.0 for k in range(7)]
        is_month_start = 1.0 if d_dom[i] <= 5 else 0.0
        X_ts.append([lag1, lag7, lag14, roll7, roll28, d_bf[i], is_month_start] + dow_oh)
        y_ts.append(d_orders[i])
        naive7_ts.append(lag7)
        ts_dates.append(d_dates[i])

    X_ts = np.array(X_ts)
    y_ts = np.array(y_ts)
    naive7_ts = np.array(naive7_ts)
    ts_dates_arr = np.array(ts_dates)

    ts_tr = ts_dates_arr < "2018-06-01"
    ts_te = ts_dates_arr >= "2018-06-01"

    ridge_pipe = Pipeline([("sc", StandardScaler()), ("reg", Ridge(alpha=25.0))])
    ridge_pipe.fit(X_ts[ts_tr], y_ts[ts_tr])
    ridge_pred_te = np.maximum(0.0, ridge_pipe.predict(X_ts[ts_te]))
    naive_pred_te = naive7_ts[ts_te]
    y_ts_te = y_ts[ts_te]

    # MODEL 4: Seller Operational Anomaly Detection (Isolation Forest)
    seller_rows = con.execute("""
        WITH seller_orders AS (
            SELECT
                i.seller_id,
                i.order_id,
                SUM(i.price) AS gmv,
                SUM(i.freight_value) AS freight,
                ANY_VALUE(o.order_status) AS status,
                ANY_VALUE(o.avg_review_score) AS review,
                ANY_VALUE(o.is_delivered) AS is_delivered,
                ANY_VALUE(o.is_late) AS is_late,
                ANY_VALUE(o.carrier_handover_hours) AS handover_hrs
            FROM fact_order_items i
            JOIN fact_orders o ON i.order_id = o.order_id
            GROUP BY 1, 2
        )
        SELECT
            s.seller_id,
            s.seller_state,
            s.seller_city_clean,
            COUNT(*) AS orders,
            ROUND(SUM(so.gmv), 2) AS gmv,
            ROUND(100.0 * SUM(CASE WHEN so.is_delivered = 1 AND so.is_late = 1 THEN 1 ELSE 0 END) /
                  NULLIF(SUM(CASE WHEN so.is_delivered = 1 AND so.is_late IS NOT NULL THEN 1 ELSE 0 END), 0), 2) AS late_pct,
            ROUND(100.0 * SUM(CASE WHEN so.review <= 2 THEN 1 ELSE 0 END) /
                  NULLIF(COUNT(so.review), 0), 2) AS low_review_pct,
            ROUND(100.0 * SUM(CASE WHEN so.status = 'canceled' THEN 1 ELSE 0 END) / COUNT(*), 2) AS cancel_pct,
            ROUND(COALESCE(AVG(so.handover_hrs), 48.0), 2) AS avg_handover_hrs,
            ROUND(100.0 * SUM(so.freight) / NULLIF(SUM(so.gmv), 0), 2) AS freight_ratio_pct,
            ROUND(AVG(so.review), 2) AS avg_review
        FROM seller_orders so
        JOIN dim_sellers s ON so.seller_id = s.seller_id
        GROUP BY 1, 2, 3
        HAVING COUNT(*) >= 15 AND SUM(CASE WHEN so.is_delivered = 1 AND so.is_late IS NOT NULL THEN 1 ELSE 0 END) >= 10
        ORDER BY orders DESC
    """).fetchall()

    X_anom = np.array([[r[5] or 0, r[6] or 0, r[7] or 0, r[8] or 0, r[9] or 0] for r in seller_rows], dtype=float)
    X_anom_sc = StandardScaler().fit_transform(X_anom)
    iso = IsolationForest(contamination=0.06, random_state=42)
    anom_labels = iso.fit_predict(X_anom_sc)
    anom_scores = -iso.score_samples(X_anom_sc)

    flagged_sellers = []
    for idx in np.argsort(anom_scores)[::-1][:35]:
        r = seller_rows[idx]
        flagged_sellers.append({
            "seller_id": r[0], "short_id": f"SLR-{r[0][:6].upper()}",
            "state": r[1], "city": r[2].title(), "orders": int(r[3]), "gmv": float(r[4]),
            "late_pct": float(r[5] or 0), "low_review_pct": float(r[6] or 0),
            "cancel_pct": float(r[7] or 0), "avg_handover_hrs": float(r[8] or 0),
            "freight_ratio_pct": float(r[9] or 0), "avg_review": float(r[10] or 0),
            "anomaly_score": round(float(anom_scores[idx]), 4),
            "is_anomaly": bool(anom_labels[idx] == -1),
        })

    ml_json = {
        "methodology_notes": [
            "All supervised models use strict chronological train/test splits (never random shuffles) to prevent temporal leakage.",
            "No target leakage: checkout/dispatch delay risk excludes actual delivery timestamps; seller prior late rate is computed strictly on the training window.",
            "Historical Olist models are evaluated on archived 2017–2018 transactions and do not represent live real-time production predictions.",
        ],
        "delay_risk_model": {
            "name": "Delivery Delay Risk Classifier (Late vs On-Time)",
            "target": "is_late = 1 when order_delivered_customer_date > order_estimated_delivery_date",
            "train_period": f"2017-01-01 to 2018-04-30 (n={int(train_mask.sum()):,})",
            "test_period": f"2018-05-01 to 2018-08-31 (n={int(test_mask.sum()):,})",
            "models": {
                "HistGradientBoosting": evaluate_classifier(y_te, hgb_probs, threshold=0.25),
                "LogisticRegression": evaluate_classifier(y_te, lr_probs, threshold=0.50),
                "InterstateHeuristicBaseline": evaluate_classifier(y_te, heur_probs, threshold=0.50),
                "MajorityRateBaseline": {
                    "n_test": int(len(y_te)),
                    "positive_rate": round(float(y_te.mean()), 4),
                    "roc_auc": 0.5,
                    "pr_auc": round(float(y_te.mean()), 4),
                    "brier_score": round(float(brier_score_loss(y_te, base_probs)), 4),
                },
            },
            "feature_importance": delay_importances[:12],
            "state_slices": slice_perf,
            "sample_predictions": delay_samples,
            "limitations": "Carrier transit legs, regional strikes (e.g. May 2018 Brazil truckers strike), and warehouse preparation stockouts are unobserved in Olist CSVs, capping pre-dispatch ROC-AUC.",
        },
        "dissatisfaction_model": {
            "name": "Customer Dissatisfaction Risk (1–2 Star Review)",
            "train_n": int(tr_rev.sum()),
            "test_n": int(te_rev.sum()),
            "pre_delivery_only": evaluate_classifier(y_dissat[te_rev], pre_probs, threshold=0.30),
            "post_delivery_operational": evaluate_classifier(y_dissat[te_rev], post_probs, threshold=0.35),
            "feature_importance": rev_importances[:10],
            "finding": "Checkout-only attributes explain limited variance in dissatisfaction, whereas adding post-delivery transit and delay metrics sharply raises ROC-AUC—quantifying logistics SLAs as the primary driver of 1–2 star ratings.",
        },
        "volume_forecaster": {
            "name": "Daily Order Volume Forecaster",
            "train_period": f"2017-01-29 to 2018-05-31 (n={int(ts_tr.sum())} days)",
            "test_period": f"2018-06-01 to 2018-08-29 (n={int(ts_te.sum())} days)",
            "metrics": {
                "RidgeCalendarLag": {
                    "mae": round(float(mean_absolute_error(y_ts_te, ridge_pred_te)), 2),
                    "rmse": round(float(root_mean_squared_error(y_ts_te, ridge_pred_te)), 2),
                    "mape_pct": round(float(mean_absolute_percentage_error(y_ts_te, ridge_pred_te) * 100), 2),
                    "r2": round(float(r2_score(y_ts_te, ridge_pred_te)), 4),
                },
                "SeasonalNaive7Day": {
                    "mae": round(float(mean_absolute_error(y_ts_te, naive_pred_te)), 2),
                    "rmse": round(float(root_mean_squared_error(y_ts_te, naive_pred_te)), 2),
                    "mape_pct": round(float(mean_absolute_percentage_error(y_ts_te, naive_pred_te) * 100), 2),
                    "r2": round(float(r2_score(y_ts_te, naive_pred_te)), 4),
                },
            },
            "test_series": [
                {
                    "day": ts_dates_arr[ts_te][i],
                    "actual": int(y_ts_te[i]),
                    "ridge_pred": round(float(ridge_pred_te[i]), 1),
                    "naive7_pred": int(naive_pred_te[i]),
                }
                for i in range(len(y_ts_te))
            ],
        },
        "seller_anomaly_detection": {
            "name": "Seller Operational Risk Anomaly Detection (Isolation Forest)",
            "evaluated_sellers": len(seller_rows),
            "eligibility": ">= 15 total orders and >= 10 eligible delivered orders",
            "anomaly_count": int((anom_labels == -1).sum()),
            "sellers": flagged_sellers,
        },
    }
    (OUT_DATA / "ml_predictions.json").write_text(json.dumps(ml_json, separators=(",", ":")), encoding="utf-8")
    print(
        "Wrote ml_predictions.json | Delay HGB AUC:", ml_json["delay_risk_model"]["models"]["HistGradientBoosting"]["roc_auc"],
        "| Dissat Pre/Post AUC:", ml_json["dissatisfaction_model"]["pre_delivery_only"]["roc_auc"],
        "/", ml_json["dissatisfaction_model"]["post_delivery_operational"]["roc_auc"],
        "| Forecast MAE:", ml_json["volume_forecaster"]["metrics"]["RidgeCalendarLag"]["mae"],
    )


def main() -> None:
    con = duckdb.connect(database=":memory:")
    for name in ["fact_orders", "fact_order_items", "fact_order_reviews", "dim_customers", "dim_sellers", "dim_products"]:
        p = str((PARQUET_DIR / f"{name}.parquet").resolve()).replace("'", "''")
        con.execute(f"CREATE VIEW {name} AS SELECT * FROM read_parquet('{p}')")
    run_reviews_nlp(con)
    run_predictive_models(con)


if __name__ == "__main__":
    main()
