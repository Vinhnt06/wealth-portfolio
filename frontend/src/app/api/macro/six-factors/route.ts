import { NextResponse } from 'next/server';
import { yahooChange } from '../../../../features/market/services/yahooChange';
import { deploymentSteps, marketTape, sixFactors, type SixFactorInputs } from '../../../../features/market/utils/sixFactors';

/**
 * 6 biến số & giải ngân 3 bước — xem utils/sixFactors.ts.
 *  - Lãi suất, định giá, cổng thị trường: /api/macro/timing · Lợi nhuận: /api/macro/context · Fed: /api/macro/fed
 *  - Giá & thanh khoản HOSE: Vietcap · Khối ngoại HOSE: VNDirect · USD/VND, DXY: Yahoo Finance
 * Nguồn nào lỗi thì biến số đó null, không thay bằng số giả.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';
export const maxDuration = 60;

const TTL_MS = 30 * 60_000;
let cache: { at: number; body: unknown } | null = null;

const vnDay = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

/** Phiên hôm nay chưa xong thì thanh khoản còn dở dang, không tính */
function sessionClosed(date: string): boolean {
  const now = new Date(Date.now() + 7 * 3600_000);
  return date < now.toISOString().slice(0, 10) || now.getUTCHours() >= 15;
}

async function fetchTape() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Referer: 'https://trading.vietcap.com.vn/', 'User-Agent': 'Mozilla/5.0' },
        body: JSON.stringify({ timeFrame: 'ONE_DAY', symbols: ['VNINDEX'], to: Math.floor(Date.now() / 1000) + 86400, countBack: 270 }),
        cache: 'no-store',
        signal: AbortSignal.timeout(12_000),
      });
      const d = (await res.json())?.[0];
      const rows = (d?.t ?? [])
        .map((t: string, i: number) => {
          const raw = Number(d.accumulatedValue?.[i]);
          // triệu đồng → tỷ; phiên trước 12/08/2025 nguồn trả theo đồng
          return { date: vnDay(Number(t) * 1000), close: Number(d.c[i]), value: raw > 2e8 ? raw / 1e9 : raw / 1e3 };
        })
        .filter((r: { date: string; close: number; value: number }) => r.close > 0 && r.value > 0 && sessionClosed(r.date));
      const tape = marketTape(rows);
      if (tape) return tape;
    } catch {
      // thử lại một lần
    }
  }
  return null;
}

async function fetchForeign20(): Promise<number | null> {
  try {
    const res = await fetch('https://api-finfo.vndirect.com.vn/v4/foreigns?q=code:VNINDEX&sort=tradingDate:desc&size=21', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
    const rows: { tradingDate: string; netVal: number }[] = (await res.json())?.data ?? [];
    const done = rows.filter((r) => sessionClosed(r.tradingDate) && Number.isFinite(r.netVal)).slice(0, 20);
    return done.length === 20 ? done.reduce((t, r) => t + r.netVal, 0) / 1e9 : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  if (cache && Date.now() - cache.at < TTL_MS) return NextResponse.json(cache.body);
  const origin = new URL(req.url).origin;
  const get = (path: string) =>
    fetch(`${origin}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(50_000) })
      .then((r) => r.json())
      .then((j) => (j?.success ? j.data : null))
      .catch(() => null);

  const [timing, context, fed, tape, foreign20, usdVnd1M, dxy3M] = await Promise.all([
    get('/api/macro/timing'),
    get('/api/macro/context'),
    get('/api/macro/fed'),
    fetchTape(),
    fetchForeign20(),
    yahooChange('VND=X', 30),
    yahooChange('DX-Y.NYB', 91),
  ]);

  const e = context?.earnings;
  const input: SixFactorInputs = {
    verdict: timing?.verdict ?? 'UNKNOWN',
    marketOpen: timing?.market?.open ?? null,
    capital: timing?.capital ?? null,
    valuation: timing?.valuation ?? null,
    earnings: e ? { direction: e.direction, latestPeriod: e.latestPeriod, pct: e.ttmChanges?.[0]?.pct ?? null } : null,
    tape,
    foreign20,
    usdVnd1M,
    dxy3M,
    fed6M: typeof fed?.change6m === 'number' ? fed.change6m : null,
  };
  const factors = sixFactors(input);
  const body = { success: true, data: { factors, steps: deploymentSteps(input), asOf: tape?.date ?? null } };
  // Thiếu nguồn thì không lưu, lần sau thử lại
  if (factors.every((x) => x.light !== null)) cache = { at: Date.now(), body };
  return NextResponse.json(body);
}
