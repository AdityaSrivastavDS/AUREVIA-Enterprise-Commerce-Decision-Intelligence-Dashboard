/// <reference lib="webworker" />
import type { DimLookup, FilteredAnalyticsResult, GlobalFilters } from "@/types/analytics";

interface OrderArrays {
  purchase_day: Uint16Array;
  status_id: Uint8Array;
  state_id: Uint8Array;
  city_id: Uint16Array;
  primary_cat_id: Uint16Array;
  primary_pay_id: Uint8Array;
  pay_mask: Uint8Array;
  review_bucket: Uint8Array;
  multi_seller: Uint8Array;
  max_installments: Uint8Array;
  is_delivered: Uint8Array;
  is_late: Int8Array;
  is_repeat_customer: Uint8Array;
  item_count: Uint16Array;
  review_x10: Int16Array;
  delivery_days_x10: Int16Array;
  delay_days_x10: Int16Array;
  approval_hrs_x10: Int16Array;
  handover_hrs_x10: Int16Array;
  gmv_cents: Int32Array;
  freight_cents: Int32Array;
  pay_cents: Int32Array;
  customer_unique_idx: Int32Array;
}

interface ItemArrays {
  order_idx: Uint32Array;
  seller_idx: Uint16Array;
  cat_idx: Uint16Array;
  product_idx: Uint16Array;
  price_cents: Int32Array;
  freight_cents: Int32Array;
}

let lookup: DimLookup | null = null;
let orders: OrderArrays | null = null;
let items: ItemArrays | null = null;
let custBitmap: Uint8Array | null = null;
let sellerBitmap: Uint8Array | null = null;
let orderMatchGmv: Int32Array | null = null;
let orderMatchFrt: Int32Array | null = null;
let orderMatchCnt: Uint16Array | null = null;
let initPromise: Promise<void> | null = null;

// Precomputed month labels for days 0..800 from 2016-09-04
const DAY_TO_MONTH_IDX: Uint8Array = new Uint8Array(820);
const MONTH_LABELS: string[] = [];

(function buildCalendarCache() {
  const base = Date.UTC(2016, 8, 4);
  const mMap = new Map<string, number>();
  for (let d = 0; d < 820; d++) {
    const dt = new Date(base + d * 86400_000);
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    let idx = mMap.get(ym);
    if (idx === undefined) {
      idx = MONTH_LABELS.length;
      MONTH_LABELS.push(ym);
      mMap.set(ym, idx);
    }
    DAY_TO_MONTH_IDX[d] = idx;
  }
})();

function dayIndexFromISO(iso: string): number {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  const target = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const base = Date.UTC(2016, 8, 4);
  return Math.round((target - base) / 86400_000);
}

function makeTypedArray(buf: ArrayBuffer, meta: { offset: number; dtype: string; length: number }) {
  const cleanType = meta.dtype.replace(/^[|<>]/, "");
  switch (cleanType) {
    case "u1":
      return new Uint8Array(buf, meta.offset, meta.length);
    case "i1":
      return new Int8Array(buf, meta.offset, meta.length);
    case "u2":
      return new Uint16Array(buf, meta.offset, meta.length);
    case "i2":
      return new Int16Array(buf, meta.offset, meta.length);
    case "u4":
      return new Uint32Array(buf, meta.offset, meta.length);
    case "i4":
      return new Int32Array(buf, meta.offset, meta.length);
    default:
      throw new Error(`Unsupported dtype ${meta.dtype}`);
  }
}

async function ensureLoaded(): Promise<void> {
  if (lookup && orders && items) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const [lkRes, ordRes, itmRes] = await Promise.all([
      fetch("/data/dim_lookup.json"),
      fetch("/data/orders_fact.bin"),
      fetch("/data/items_fact.bin"),
    ]);
    if (!lkRes.ok || !ordRes.ok || !itmRes.ok) {
      throw new Error("Failed to load analytical worker cubes from /data/");
    }
    const lk: DimLookup = await lkRes.json();
    const [ordBuf, itmBuf] = await Promise.all([ordRes.arrayBuffer(), itmRes.arrayBuffer()]);

    const oObj: Record<string, ArrayBufferView> = {};
    for (const [k, m] of Object.entries(lk.orderLayout)) {
      oObj[k] = makeTypedArray(ordBuf, m);
    }
    const iObj: Record<string, ArrayBufferView> = {};
    for (const [k, m] of Object.entries(lk.itemLayout)) {
      iObj[k] = makeTypedArray(itmBuf, m);
    }

    lookup = lk;
    orders = oObj as unknown as OrderArrays;
    items = iObj as unknown as ItemArrays;
    custBitmap = new Uint8Array(lk.uniqueCustomerCount);
    sellerBitmap = new Uint8Array(lk.sellers.length);
    orderMatchGmv = new Int32Array(lk.orderCount);
    orderMatchFrt = new Int32Array(lk.orderCount);
    orderMatchCnt = new Uint16Array(lk.orderCount);
  })();

  return initPromise;
}

function executeFilter(filters: GlobalFilters): FilteredAnalyticsResult {
  const t0 = performance.now();
  const lk = lookup!;
  const o = orders!;
  const it = items!;
  const cMap = custBitmap!;
  const sMap = sellerBitmap!;
  const oGmv = orderMatchGmv!;
  const oFrt = orderMatchFrt!;
  const oCnt = orderMatchCnt!;

  cMap.fill(0);
  sMap.fill(0);

  const startDay = Math.max(0, dayIndexFromISO(filters.startDate));
  const endDay = Math.min(819, dayIndexFromISO(filters.endDate));

  // Build fast lookup bitmasks / Sets for filter predicates
  const hasStateFilter = filters.states.length > 0;
  const stateMask = new Uint8Array(lk.states.length);
  if (hasStateFilter) {
    for (const s of filters.states) {
      const idx = lk.states.indexOf(s);
      if (idx >= 0) stateMask[idx] = 1;
    }
  }

  const hasCityFilter = filters.cities.length > 0;
  const citySet = new Set<number>();
  if (hasCityFilter) {
    for (const c of filters.cities) {
      const lower = c.trim().toLowerCase();
      const idx = lk.cities.indexOf(lower);
      if (idx >= 0) citySet.add(idx);
    }
  }

  const hasStatusFilter = filters.statuses.length > 0;
  const statusMask = new Uint8Array(lk.statuses.length);
  if (hasStatusFilter) {
    for (const st of filters.statuses) {
      const idx = lk.statuses.indexOf(st);
      if (idx >= 0) statusMask[idx] = 1;
    }
  }

  const hasPayFilter = filters.paymentTypes.length > 0;
  let desiredPayMask = 0;
  if (hasPayFilter) {
    for (const pt of filters.paymentTypes) {
      const idx = lk.paymentTypes.indexOf(pt);
      if (idx >= 0 && idx < 5) desiredPayMask |= 1 << idx;
    }
  }

  const hasRevFilter = filters.reviewScores.length > 0;
  const revMask = new Uint8Array(6);
  if (hasRevFilter) {
    for (const r of filters.reviewScores) {
      if (r >= 1 && r <= 5) revMask[r] = 1;
    }
  }

  const hasCatFilter = filters.categories.length > 0;
  const catMask = new Uint8Array(lk.categories.length);
  if (hasCatFilter) {
    const slugIndex = new Map(lk.categories.map((c, idx) => [c.slug, idx]));
    for (const c of filters.categories) {
      const idx = slugIndex.get(c);
      if (idx !== undefined) catMask[idx] = 1;
    }
  }

  const hasSellerFilter = filters.sellers.length > 0;
  const sellerMask = new Uint8Array(lk.sellers.length);
  if (hasSellerFilter) {
    const sIdxMap = new Map(lk.sellers.map((s, idx) => [s.id, idx]));
    for (const sid of filters.sellers) {
      const idx = sIdxMap.get(sid);
      if (idx !== undefined) sellerMask[idx] = 1;
    }
  }

  const query = filters.searchQuery.trim().toLowerCase();
  const hasSearch = query.length > 0;
  // If search matches states, categories, or sellers, apply search predicate cleanly
  const searchStateMatch = new Uint8Array(lk.states.length);
  const searchCatMatch = new Uint8Array(lk.categories.length);
  const searchSellerMatch = new Uint8Array(lk.sellers.length);
  if (hasSearch) {
    lk.states.forEach((s, i) => {
      if (s.toLowerCase().includes(query)) searchStateMatch[i] = 1;
    });
    lk.categories.forEach((c, i) => {
      if (c.label.toLowerCase().includes(query) || c.slug.toLowerCase().includes(query)) searchCatMatch[i] = 1;
    });
    lk.sellers.forEach((s, i) => {
      if (s.id.toLowerCase().includes(query) || s.short.toLowerCase().includes(query) || s.city.toLowerCase().includes(query)) {
        searchSellerMatch[i] = 1;
      }
    });
  }

  const isFiltered =
    startDay > 0 ||
    endDay < 773 ||
    hasStateFilter ||
    hasCityFilter ||
    hasStatusFilter ||
    hasPayFilter ||
    hasRevFilter ||
    hasCatFilter ||
    hasSellerFilter ||
    hasSearch;

  const orderPassesBase = (i: number): boolean => {
    const d = o.purchase_day[i];
    if (d < startDay || d > endDay) return false;
    if (hasStateFilter && !stateMask[o.state_id[i]]) return false;
    if (hasCityFilter && !citySet.has(o.city_id[i])) return false;
    if (hasStatusFilter && !statusMask[o.status_id[i]]) return false;
    if (hasPayFilter && (o.pay_mask[i] & desiredPayMask) === 0) return false;
    if (hasRevFilter && !revMask[o.review_bucket[i]]) return false;
    if (hasSearch) {
      const catHit = searchCatMatch[o.primary_cat_id[i]] === 1;
      const stHit = searchStateMatch[o.state_id[i]] === 1;
      const cityHit = lk.cities[o.city_id[i]].includes(query);
      if (!catHit && !stHit && !cityHit) {
        // Also allow seller match via item scan below if needed, otherwise skip
        if (!hasCatFilter && !hasSellerFilter) return false;
      }
    }
    return true;
  };

  // Aggregators
  const nMonths = MONTH_LABELS.length;
  const mOrders = new Int32Array(nMonths);
  const mGmv = new Float64Array(nMonths);
  const mFrt = new Float64Array(nMonths);
  const mPay = new Float64Array(nMonths);
  const mItems = new Int32Array(nMonths);
  const mRevSum = new Float64Array(nMonths);
  const mRevCnt = new Int32Array(nMonths);
  const mLateCnt = new Int32Array(nMonths);
  const mEligCnt = new Int32Array(nMonths);
  const mCancelCnt = new Int32Array(nMonths);
  const mCustSets: Array<Set<number>> = Array.from({ length: nMonths }, () => new Set<number>());

  const nStates = lk.states.length;
  const stOrders = new Int32Array(nStates);
  const stGmv = new Float64Array(nStates);
  const stFrt = new Float64Array(nStates);
  const stPay = new Float64Array(nStates);
  const stRevSum = new Float64Array(nStates);
  const stRevCnt = new Int32Array(nStates);
  const stElig = new Int32Array(nStates);
  const stOnTime = new Int32Array(nStates);

  const nStatuses = lk.statuses.length;
  const statOrders = new Int32Array(nStatuses);
  const statGmv = new Float64Array(nStatuses);
  const statFrt = new Float64Array(nStatuses);
  const statPay = new Float64Array(nStatuses);

  const payOrders = new Int32Array(6);
  const payTotals = new Float64Array(6);
  const revCounts = new Int32Array(6);

  const nCats = lk.categories.length;
  const catGmv = new Float64Array(nCats);
  const catFrt = new Float64Array(nCats);
  const catItems = new Int32Array(nCats);
  const catOrders = new Int32Array(nCats);
  const catLastOrderSeen = new Int32Array(nCats).fill(-1);

  const nSellers = lk.sellers.length;
  const slGmv = new Float64Array(nSellers);
  const slFrt = new Float64Array(nSellers);
  const slOrders = new Int32Array(nSellers);
  const slLastOrderSeen = new Int32Array(nSellers).fill(-1);

  let totalOrders = 0;
  let totalItems = 0;
  let totalGmvCents = 0;
  let totalFrtCents = 0;
  let totalPayCents = 0;
  let uniqueCust = 0;
  let repeatOrders = 0;
  let revSum = 0;
  let revCnt = 0;
  let eligDeliv = 0;
  let lateOrders = 0;
  let canceledOrders = 0;
  let deliveredOrders = 0;
  let delivDaysSum = 0;
  let delivDaysCnt = 0;

  const needItemPreFilter = hasCatFilter || hasSellerFilter;
  if (needItemPreFilter) {
    oGmv.fill(0);
    oFrt.fill(0);
    oCnt.fill(0);
  }

  // Scan items once for exact category, seller, and item-filtered attributions
  const nItemsTotal = lk.itemCount;
  for (let j = 0; j < nItemsTotal; j++) {
    const oi = it.order_idx[j];
    if (!orderPassesBase(oi)) continue;
    const cid = it.cat_idx[j];
    const sid = it.seller_idx[j];
    if (hasCatFilter && !catMask[cid]) continue;
    if (hasSellerFilter && !sellerMask[sid]) continue;

    const p = it.price_cents[j];
    const f = it.freight_cents[j];

    if (needItemPreFilter) {
      oGmv[oi] += p;
      oFrt[oi] += f;
      oCnt[oi] += 1;
    }

    sMap[sid] = 1;
    catGmv[cid] += p / 100;
    catFrt[cid] += f / 100;
    catItems[cid] += 1;
    if (catLastOrderSeen[cid] !== oi) {
      catOrders[cid] += 1;
      catLastOrderSeen[cid] = oi;
    }

    slGmv[sid] += p / 100;
    slFrt[sid] += f / 100;
    if (slLastOrderSeen[sid] !== oi) {
      slOrders[sid] += 1;
      slLastOrderSeen[sid] = oi;
    }
  }

  // Scan orders at exact 1-row/order grain
  const nOrdersTotal = lk.orderCount;
  for (let i = 0; i < nOrdersTotal; i++) {
    if (needItemPreFilter) {
      if (oCnt[i] === 0) continue;
    } else if (!orderPassesBase(i)) {
      continue;
    }

    const gmvC = needItemPreFilter ? oGmv[i] : o.gmv_cents[i];
    const frtC = needItemPreFilter ? oFrt[i] : o.freight_cents[i];
    // For item-filtered orders, attribute payment proportionally to matched item share of order value
    let payC = o.pay_cents[i];
    if (needItemPreFilter && o.gmv_cents[i] + o.freight_cents[i] > 0) {
      const share = (gmvC + frtC) / (o.gmv_cents[i] + o.freight_cents[i]);
      payC = Math.round(payC * Math.min(1, share));
    }
    const itmC = needItemPreFilter ? oCnt[i] : o.item_count[i];

    totalOrders += 1;
    totalItems += itmC;
    totalGmvCents += gmvC;
    totalFrtCents += frtC;
    totalPayCents += payC;

    const cuid = o.customer_unique_idx[i];
    if (cMap[cuid] === 0) {
      cMap[cuid] = 1;
      uniqueCust += 1;
    }
    if (o.is_repeat_customer[i] === 1) repeatOrders += 1;

    const rv10 = o.review_x10[i];
    if (rv10 >= 0) {
      revSum += rv10 / 10;
      revCnt += 1;
    }
    const rb = o.review_bucket[i];
    if (rb >= 1 && rb <= 5) revCounts[rb] += 1;

    const delivFlag = o.is_delivered[i];
    const lateFlag = o.is_late[i];
    if (delivFlag === 1) {
      deliveredOrders += 1;
      if (lateFlag >= 0) {
        eligDeliv += 1;
        if (lateFlag === 1) lateOrders += 1;
      }
      const ddays = o.delivery_days_x10[i];
      if (ddays >= 0) {
        delivDaysSum += ddays / 10;
        delivDaysCnt += 1;
      }
    }

    const stId = o.status_id[i];
    const isCanceled = lk.statuses[stId] === "canceled";
    if (isCanceled) canceledOrders += 1;

    // Month accumulators
    const mi = DAY_TO_MONTH_IDX[o.purchase_day[i]];
    mOrders[mi] += 1;
    mGmv[mi] += gmvC / 100;
    mFrt[mi] += frtC / 100;
    mPay[mi] += payC / 100;
    mItems[mi] += itmC;
    mCustSets[mi].add(cuid);
    if (rv10 >= 0) {
      mRevSum[mi] += rv10 / 10;
      mRevCnt[mi] += 1;
    }
    if (delivFlag === 1 && lateFlag >= 0) {
      mEligCnt[mi] += 1;
      if (lateFlag === 1) mLateCnt[mi] += 1;
    }
    if (isCanceled) mCancelCnt[mi] += 1;

    // State accumulators
    const si = o.state_id[i];
    stOrders[si] += 1;
    stGmv[si] += gmvC / 100;
    stFrt[si] += frtC / 100;
    stPay[si] += payC / 100;
    if (rv10 >= 0) {
      stRevSum[si] += rv10 / 10;
      stRevCnt[si] += 1;
    }
    if (delivFlag === 1 && lateFlag >= 0) {
      stElig[si] += 1;
      if (lateFlag === 0) stOnTime[si] += 1;
    }

    // Status & Payment
    statOrders[stId] += 1;
    statGmv[stId] += gmvC / 100;
    statFrt[stId] += frtC / 100;
    statPay[stId] += payC / 100;

    const pi = o.primary_pay_id[i];
    if (pi < 6) {
      payOrders[pi] += 1;
      payTotals[pi] += payC / 100;
    }
  }

  let activeSellers = 0;
  for (let s = 0; s < nSellers; s++) {
    if (sMap[s] === 1) activeSellers += 1;
  }

  const monthly = [];
  for (let m = 0; m < nMonths; m++) {
    if (mOrders[m] === 0) continue;
    monthly.push({
      month: MONTH_LABELS[m],
      orders: mOrders[m],
      unique_customers: mCustSets[m].size,
      gmv: Math.round(mGmv[m] * 100) / 100,
      freight: Math.round(mFrt[m] * 100) / 100,
      payment: Math.round(mPay[m] * 100) / 100,
      aov: mOrders[m] > 0 ? Math.round((mGmv[m] / mOrders[m]) * 100) / 100 : 0,
      avg_review: mRevCnt[m] > 0 ? Math.round((mRevSum[m] / mRevCnt[m]) * 1000) / 1000 : 0,
      on_time_pct: mEligCnt[m] > 0 ? Math.round(((mEligCnt[m] - mLateCnt[m]) * 10000) / mEligCnt[m]) / 100 : null,
      cancel_pct: Math.round((mCancelCnt[m] * 10000) / mOrders[m]) / 100,
      items: mItems[m],
    });
  }

  // Dynamic PoP comparison using latest substantial months (excluding trailing 2018-09/2018-10 unless only those exist)
  const substantialMonths = monthly.filter((m) => m.month !== "2018-09" && m.month !== "2018-10");
  const refMonths = substantialMonths.length >= 2 ? substantialMonths : monthly;
  let pop: FilteredAnalyticsResult["kpis"]["pop"] = {
    current_period: null,
    previous_period: null,
    gmv_pct: null,
    orders_pct: null,
    aov_pct: null,
    review_diff: null,
    on_time_diff_pp: null,
    cancel_diff_pp: null,
  };
  if (refMonths.length >= 2) {
    const cur = refMonths[refMonths.length - 1];
    const prev = refMonths[refMonths.length - 2];
    const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) * 10000) / b) / 100 : null);
    pop = {
      current_period: cur.month,
      previous_period: prev.month,
      gmv_pct: pct(cur.gmv, prev.gmv),
      orders_pct: pct(cur.orders, prev.orders),
      aov_pct: pct(cur.aov, prev.aov),
      review_diff: cur.avg_review && prev.avg_review ? Math.round((cur.avg_review - prev.avg_review) * 1000) / 1000 : null,
      on_time_diff_pp:
        cur.on_time_pct !== null && prev.on_time_pct !== null
          ? Math.round((cur.on_time_pct - prev.on_time_pct) * 100) / 100
          : null,
      cancel_diff_pp: Math.round((cur.cancel_pct - prev.cancel_pct) * 100) / 100,
    };
  }

  const categories = [];
  for (let c = 0; c < nCats; c++) {
    if (catItems[c] === 0) continue;
    categories.push({
      slug: lk.categories[c].slug,
      name: lk.categories[c].label,
      items: catItems[c],
      orders: catOrders[c],
      gmv: Math.round(catGmv[c] * 100) / 100,
      freight: Math.round(catFrt[c] * 100) / 100,
      avg_price: Math.round((catGmv[c] / catItems[c]) * 100) / 100,
    });
  }
  categories.sort((a, b) => b.gmv - a.gmv);

  const states = [];
  for (let s = 0; s < nStates; s++) {
    if (stOrders[s] === 0) continue;
    states.push({
      state: lk.states[s],
      orders: stOrders[s],
      gmv: Math.round(stGmv[s] * 100) / 100,
      freight: Math.round(stFrt[s] * 100) / 100,
      payment: Math.round(stPay[s] * 100) / 100,
      avg_review: stRevCnt[s] > 0 ? Math.round((stRevSum[s] / stRevCnt[s]) * 1000) / 1000 : null,
      on_time_pct: stElig[s] > 0 ? Math.round((stOnTime[s] * 10000) / stElig[s]) / 100 : null,
    });
  }
  states.sort((a, b) => b.gmv - a.gmv);

  const statuses = [];
  for (let st = 0; st < nStatuses; st++) {
    if (statOrders[st] === 0) continue;
    statuses.push({
      status: lk.statuses[st],
      orders: statOrders[st],
      gmv: Math.round(statGmv[st] * 100) / 100,
      freight: Math.round(statFrt[st] * 100) / 100,
      payment: Math.round(statPay[st] * 100) / 100,
    });
  }
  statuses.sort((a, b) => b.orders - a.orders);

  const paymentMix = [];
  for (let p = 0; p < 6; p++) {
    if (payOrders[p] === 0) continue;
    paymentMix.push({
      type: lk.paymentTypes[p],
      orders: payOrders[p],
      payment: Math.round(payTotals[p] * 100) / 100,
    });
  }
  paymentMix.sort((a, b) => b.payment - a.payment);

  const reviewDist = [1, 2, 3, 4, 5].map((sc) => ({ score: sc, orders: revCounts[sc] }));

  const topSellersList = [];
  for (let s = 0; s < nSellers; s++) {
    if (slOrders[s] === 0) continue;
    topSellersList.push({
      seller_id: lk.sellers[s].id,
      short: lk.sellers[s].short,
      state: lk.sellers[s].state,
      orders: slOrders[s],
      gmv: Math.round(slGmv[s] * 100) / 100,
      freight: Math.round(slFrt[s] * 100) / 100,
    });
  }
  topSellersList.sort((a, b) => b.gmv - a.gmv);

  const totalGmv = Math.round(totalGmvCents) / 100;
  const totalFreight = Math.round(totalFrtCents) / 100;
  const totalPayment = Math.round(totalPayCents) / 100;

  return {
    isFiltered,
    computeTimeMs: Math.round((performance.now() - t0) * 10) / 10,
    kpis: {
      total_gmv: totalGmv,
      total_freight: totalFreight,
      total_payment: totalPayment,
      total_orders: totalOrders,
      unique_customers: uniqueCust,
      repeat_orders_count: repeatOrders,
      repeat_customer_rate: totalOrders > 0 ? Math.round((repeatOrders * 10000) / totalOrders) / 100 : 0,
      active_sellers: activeSellers,
      total_items: totalItems,
      aov_gmv: totalOrders > 0 ? Math.round((totalGmv / totalOrders) * 100) / 100 : 0,
      avg_review_score: revCnt > 0 ? Math.round((revSum / revCnt) * 1000) / 1000 : null,
      on_time_delivery_rate: eligDeliv > 0 ? Math.round(((eligDeliv - lateOrders) * 10000) / eligDeliv) / 100 : null,
      on_time_eligible_orders: eligDeliv,
      late_orders: lateOrders,
      cancellation_rate: totalOrders > 0 ? Math.round((canceledOrders * 10000) / totalOrders) / 100 : 0,
      canceled_orders: canceledOrders,
      delivered_orders: deliveredOrders,
      avg_delivery_days: delivDaysCnt > 0 ? Math.round((delivDaysSum / delivDaysCnt) * 100) / 100 : null,
      pop,
    },
    monthly,
    categories,
    states,
    statuses,
    paymentMix,
    reviewDist,
    topSellers: topSellersList.slice(0, 50),
  };
}

self.onmessage = async (event: MessageEvent<{ id: number; type: string; filters?: GlobalFilters }>) => {
  const { id, type, filters } = event.data;
  try {
    await ensureLoaded();
    if (type === "WARMUP") {
      self.postMessage({ id, ok: true, lookupReady: true });
      return;
    }
    if (type === "QUERY" && filters) {
      const result = executeFilter(filters);
      self.postMessage({ id, ok: true, result });
    }
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : "Worker analytics error",
    });
  }
};
