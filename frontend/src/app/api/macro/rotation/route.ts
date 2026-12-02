import { NextResponse } from 'next/server';
import macroDb from '../../../../features/market/data/macroDatabase.json';
import bondDb from '../../../../features/market/data/bondYield10Y.json';
import { yieldTrend, type YieldPoint } from '../../../../features/market/utils/buyTiming';
import { liquidityRegime, type LiquidityRow } from '../../../../features/market/utils/omo';
import {
  computeRotation,
  ROTATION_GROUPS,
  type CloseSeries,
  type RegimeFactor,
  type RotationResult,
} from '../../../../features/market/utils/rotationCycle';
import { fetchOhlc } from '../../../../features/market/utils/ohlcSource';

/**
 * Chu kỳ theo dòng tiền xoay tua + yếu tố vĩ mô theo cẩm nang (xem utils/rotationCycle.ts).
 *  - Giá: Entrade (cổ phiếu và VN-Index), khoảng 3 năm để có MA200 và 24 tháng lịch sử pha.
 *  - Thanh khoản NHNN: thay đổi dư nợ OMO trong 4 tuần (macroDatabase.json → nhnnHistory, cron ghi hằng ngày).
 *    Dùng dư nợ chứ không cộng số bơm ròng từng ngày, vì lịch sử có ngày bị thiếu.
 *  - Lãi suất: lợi suất TPCP 10 năm 6 tháng (bondYield10Y.json, cùng quy tắc với "Khi nào được mua mới").
 *  - Tỷ giá: USD/VND 1 tháng và DXY 3 tháng (Yahoo Finance).
 *  - Tín dụng & trái phiếu doanh nghiệp: chưa có nguồn số tự động → null.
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

/** % thay đổi của mã Yahoo sau `days` ngày lịch */
async function yahooChange(symbol: string, days: number): Promise<number | null> {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=6mo`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const res = (await r.json())?.chart?.result?.[0];
    const ts: number[] = res?.timestamp ?? [];
    const cl: (number | null)[] = res?.indicators?.quote?.[0]?.close ?? [];
    const pts = ts.map((t, i) => [t, cl[i]] as const).filter((p): p is readonly [number, number] => typeof p[1] === 'number');
    if (pts.length < 20) return null;
    const last = pts[pts.length - 1];
    const cutoff = last[0] - days * 86400;
    const past = [...pts].reverse().find((p) => p[0] <= cutoff);
    return past ? (last[1] / past[1] - 1) * 100 : null;
  } catch {
    return null;
  }
}

/** Khoảng so sánh dư nợ OMO (ngày lịch, khoảng 20 phiên) */
const OMO_WINDOW_DAYS = 28;

function liquidityFactor(): RegimeFactor {
  const c = liquidityRegime(macroDb.nhnnHistory as LiquidityRow[], OMO_WINDOW_DAYS);
  if (!c) return { key: 'liquidity', score: null, value: 'Chưa đủ số OMO và lãi liên ngân hàng' };
  const day = (d: string) => d.split('-').reverse().slice(0, 2).join('/');
  const vn = (v: number) => v.toFixed(1).replace('.', ',');
  const flow = `${c.net >= 0 ? 'Bơm' : 'Hút'} ròng ${Math.round(Math.abs(c.net)).toLocaleString('vi-VN')} tỷ qua OMO (${day(c.from)} → ${day(c.to)})`;
  const on = `lãi qua đêm ${vn(c.onPast)}% → ${vn(c.onNow)}%`;
  const meaning = { EASING: 'nới thật', STRESS: 'bơm để chữa thiếu tiền', TIGHTENING: 'thắt chặt', SURPLUS: 'hút bớt tiền thừa' }[c.kind];
  return { key: 'liquidity', score: c.score, value: `${flow}, ${on}: ${meaning}` };
}

function ratesFactor(): RegimeFactor {
  const t = yieldTrend(bondDb.points as YieldPoint[]);
  if (!t) return { key: 'rates', score: null, value: 'Chưa có số lợi suất đủ mới' };
  const score = t.trend === 'FALLING' ? 1 : t.trend === 'RISING' ? -1 : 0;
  const sign = t.change >= 0 ? '+' : '';
  const vi = (v: number) => String(v).replace('.', ',');
  return { key: 'rates', score, value: `TPCP 10 năm ${vi(t.value)}%, ${sign}${vi(t.change)} điểm trong 6 tháng` };
}

async function fxFactor(): Promise<RegimeFactor> {
  const [usdvnd, dxy] = await Promise.all([yahooChange('VND=X', 30), yahooChange('DX-Y.NYB', 91)]);
  if (usdvnd === null || dxy === null) return { key: 'fx', score: null, value: 'Chưa lấy được tỷ giá' };
  const score = usdvnd >= 1 || dxy >= 3 ? -1 : usdvnd < 0.5 && dxy < 0 ? 1 : 0;
  const f = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;
  return { key: 'fx', score, value: `USD/VND ${f(usdvnd)} trong 1 tháng, DXY ${f(dxy)} trong 3 tháng` };
}

export async function GET() {
  if (cache && Date.now() - cache.at < TTL_MS) return respond(cache.body);

  const symbols = Object.values(ROTATION_GROUPS).flatMap((g) => g.symbols);
  const fxPromise = fxFactor();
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
  const factors: RegimeFactor[] = [liquidityFactor(), ratesFactor(), await fxPromise, { key: 'credit', score: null, value: 'Chưa có nguồn số tự động' }];

  if (!rotation) return NextResponse.json({ success: false, error: 'Không lấy được giá cổ phiếu', factors }, { status: 502 });
  const body = { success: true, rotation, factors };
  cache = { at: Date.now(), body };
  return respond(body);
}

function respond(body: unknown) {
  const out = NextResponse.json(body);
  out.headers.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
  return out;
}
