import { NextResponse } from 'next/server';
import {
  computeRotation,
  ROTATION_GROUPS,
  type CloseSeries,
  type RotationResult,
} from '../../../../features/market/utils/rotationCycle';
import { fetchOhlc } from '../../../../features/market/utils/ohlcSource';

/**
 * Chu kỳ theo dòng tiền xoay tua (xem utils/rotationCycle.ts).
 *  - Giá: Entrade (cổ phiếu và VN-Index), khoảng 3 năm để có MA200 và 24 tháng lịch sử pha.
 *  - Lãi suất, tỷ giá, thanh khoản NHNN nằm ở /api/macro/plan.
 * Nguồn nào lỗi thì phần đó null, không thay bằng số giả.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';
export const maxDuration = 60;

const TTL_MS = 6 * 3600_000;
let cache: { at: number; body: unknown } | null = null;

const dayKey = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 10);

async function entrade(kind: 'stock' | 'index', symbol: string): Promise<CloseSeries | null> {
  const to = Math.floor(Date.now() / 1000);
  const from = to - 1200 * 86400;
  const j = await fetchOhlc({ kind, symbol, from, to, resolution: '1D', timeoutMs: 15_000 });
  if (!j || !j.t.length) return null;
  return new Map(j.t.map((t, i) => [dayKey(t), Number(j.c[i])] as [string, number]));
}

export async function GET() {
  if (cache && Date.now() - cache.at < TTL_MS) return respond(cache.body);

  const symbols = Object.values(ROTATION_GROUPS).flatMap((g) => g.symbols);
  const vni = await entrade('index', 'VNINDEX');
  const stocks: Record<string, CloseSeries> = {};
  for (let i = 0; i < symbols.length; i += 8) {
    const batch = symbols.slice(i, i + 8);
    const got = await Promise.all(batch.map((s) => entrade('stock', s)));
    batch.forEach((s, k) => {
      if (got[k]) stocks[s] = got[k]!;
    });
  }
  const rotation: RotationResult | null = vni && Object.keys(stocks).length >= symbols.length * 0.8 ? computeRotation(stocks, vni) : null;

  if (!rotation) return NextResponse.json({ success: false, error: 'Không lấy được giá cổ phiếu' }, { status: 502 });
  const body = { success: true, rotation };
  cache = { at: Date.now(), body };
  return respond(body);
}

function respond(body: unknown) {
  const out = NextResponse.json(body);
  out.headers.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
  return out;
}
