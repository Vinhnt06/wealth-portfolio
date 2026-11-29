import { NextResponse } from 'next/server';
import historyDb from '../../../../features/market/data/globalFlowsHistory.json';
import {
  fetchGlobalFlows,
  PRICE_PROXY,
  resultFromSnapshot,
  type PriceTrend,
  type FlowSnapshot,
  type GlobalFlowsResult,
} from '../../../../features/market/utils/globalFlows';
import { evaluateLongTerm } from '../../../../features/market/utils/shortTermTemplate';

/**
 * Dòng vốn toàn cầu theo loại tài sản (xem utils/globalFlows.ts).
 *  - Số hôm nay: TradingView scanner, toàn bộ ETF niêm yết tại Mỹ (lưu tạm 3 giờ).
 *  - Xu hướng giá mỗi nhóm: quỹ đại diện (PRICE_PROXY), giá điều chỉnh từ Yahoo Finance, đánh giá bằng evaluateLongTerm.
 *  - Lịch sử: ảnh chụp hằng ngày do cron ghi (scripts/cron_global_flows.mjs → globalFlowsHistory.json).
 *  - Nguồn sống lỗi: trả ảnh chụp gần nhất (stale = true), không có thì 502. Không trả số giả.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

let cache: { at: number; data: GlobalFlowsResult } | null = null;
const TTL_MS = 3 * 3600_000;
const HISTORY_POINTS = 120;

const history = (historyDb as unknown as { history: FlowSnapshot[] }).history ?? [];

/** Chuỗi tiền ròng 1 tháng (triệu USD) theo ngày chụp, cho từng nhóm */
function series(): { dates: string[]; assets: Record<string, number[]>; sectors: Record<string, number[]> } {
  const h = history.slice(-HISTORY_POINTS);
  const col = (pick: (s: FlowSnapshot) => FlowSnapshot['assets']) => {
    const keys = new Set(h.flatMap((s) => Object.keys(pick(s))));
    return Object.fromEntries([...keys].map((k) => [k, h.map((s) => pick(s)[k]?.[0] ?? 0)]));
  };
  return { dates: h.map((s) => s.date), assets: col((s) => s.assets), sectors: col((s) => s.sectors) };
}

let trendCache: { at: number; data: Record<string, PriceTrend> } | null = null;

async function priceTrend(symbol: string): Promise<PriceTrend | null> {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=2y`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const r = (await res.json())?.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0];
  if (!q || !Array.isArray(r.timestamp)) return null;
  const adj: (number | null)[] = r.indicators.adjclose?.[0]?.adjclose ?? q.close;
  const candles = (r.timestamp as number[]).flatMap((time, i) => {
    const close = adj[i];
    if (!close || !q.close[i]) return [];
    const k = close / q.close[i]; // đưa đỉnh/đáy về cùng thang giá điều chỉnh
    return [{ time, open: q.open[i] * k, high: q.high[i] * k, low: q.low[i] * k, close, volume: q.volume[i] ?? 0 }];
  });
  const v = evaluateLongTerm(candles).verdict;
  return v === 'NO_DATA' ? null : v === 'STRONG' || v === 'UP' ? 'UP' : v === 'DOWN' ? 'DOWN' : 'MIXED';
}

/** Khóa nhóm → xu hướng giá; nhóm nào lỗi thì bỏ trống */
async function trends(): Promise<Record<string, PriceTrend>> {
  if (trendCache && Date.now() - trendCache.at < TTL_MS) return trendCache.data;
  const entries = await Promise.all(
    Object.entries(PRICE_PROXY).map(async ([k, sym]) => [k, await priceTrend(sym).catch(() => null)] as const)
  );
  const data = Object.fromEntries(entries.filter((e): e is [string, PriceTrend] => e[1] !== null));
  if (Object.keys(data).length > 10) trendCache = { at: Date.now(), data };
  return data;
}

export async function GET() {
  const trendPromise = trends();
  let data: GlobalFlowsResult | null = cache && Date.now() - cache.at < TTL_MS ? cache.data : null;
  let stale = false;
  if (!data) {
    try {
      data = await fetchGlobalFlows();
      cache = { at: Date.now(), data };
    } catch {
      if (cache) data = cache.data;
      else if (history.length) data = resultFromSnapshot(history[history.length - 1]);
      stale = true;
    }
  }
  if (!data) return NextResponse.json({ success: false, error: 'Không lấy được dữ liệu dòng vốn ETF' }, { status: 502 });

  const out = NextResponse.json({ success: true, stale, data, history: series(), trends: await trendPromise });
  out.headers.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
  return out;
}
