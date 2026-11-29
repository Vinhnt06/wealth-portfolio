import { NextResponse } from 'next/server';
import { buildGlobalFlows, FLOW_COLUMNS, type FlowRow, type GlobalFlowsResult } from '../../../../features/market/utils/globalFlows';

/**
 * Dòng vốn toàn cầu theo loại tài sản (xem utils/globalFlows.ts).
 * Nguồn: TradingView scanner, toàn bộ ETF niêm yết tại Mỹ. Lỗi nguồn → 502, không trả số giả.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

let cache: { at: number; data: GlobalFlowsResult } | null = null;
const TTL_MS = 3 * 3600_000;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL_MS) return respond(cache.data);
  try {
    const res = await fetch('https://scanner.tradingview.com/america/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
      body: JSON.stringify({
        filter: [{ left: 'typespecs', operation: 'has', right: ['etf'] }],
        columns: FLOW_COLUMNS,
        range: [0, 10000],
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) throw new Error(String(res.status));
    const j = await res.json();
    const rows: FlowRow[] = (j?.data ?? []).map((x: { d: FlowRow }) => x.d);
    if (rows.length < 1000) throw new Error('too few rows');
    const data = buildGlobalFlows(rows, new Date().toISOString());
    cache = { at: Date.now(), data };
    return respond(data);
  } catch {
    if (cache) return respond(cache.data);
    return NextResponse.json({ success: false, error: 'Không lấy được dữ liệu dòng vốn ETF' }, { status: 502 });
  }
}

function respond(data: GlobalFlowsResult) {
  const out = NextResponse.json({ success: true, data });
  out.headers.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
  return out;
}
