import { NextResponse } from 'next/server';
import { yahooChange } from '../../../../features/market/services/yahooChange';
import macroDb from '../../../../features/market/data/macroDatabase.json';
import { liquidityRegime, type LiquidityRow } from '../../../../features/market/utils/omo';
import { deployPlan, marketTape, type PlanData, type PlanReference } from '../../../../features/market/utils/deployPlan';

/**
 * Kế hoạch giải ngân 3 bước — xem utils/deployPlan.ts.
 *  - Lãi suất, định giá, cổng thị trường: /api/macro/timing · Fed: /api/macro/fed
 *  - Thanh khoản HOSE: Vietcap · USD/VND, DXY: Yahoo Finance
 *  - Chỉ để tham khảo: lợi nhuận và tỷ trọng (/api/macro/context), khối ngoại (VNDirect), OMO (macroDatabase.json → nhnnHistory)
 * Nguồn nào lỗi thì điều kiện đó null, không thay bằng số giả.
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
          return { date: vnDay(Number(t) * 1000), value: raw > 2e8 ? raw / 1e9 : raw / 1e3 };
        })
        .filter((r: { date: string; value: number }) => r.value > 0 && sessionClosed(r.date));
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

const vn = (v: number, d = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });
const signed = (v: number) => `${v > 0 ? '+' : ''}${vn(v)}`;

/** Khoảng so sánh dư nợ OMO (ngày lịch, khoảng 20 phiên) */
const OMO_WINDOW_DAYS = 28;

/** Dùng thay đổi dư nợ chứ không cộng số bơm ròng từng ngày, vì lịch sử có ngày bị thiếu */
function omoText(): string | null {
  const c = liquidityRegime(macroDb.nhnnHistory as LiquidityRow[], OMO_WINDOW_DAYS);
  if (!c) return null;
  const meaning = { EASING: 'nới thật', STRESS: 'bơm để chữa thiếu tiền', TIGHTENING: 'thắt chặt', SURPLUS: 'hút bớt tiền thừa' }[c.kind];
  return `${c.net >= 0 ? 'Bơm' : 'Hút'} ròng ${vn(Math.abs(c.net), 0)} tỷ trong 4 tuần, lãi qua đêm trung bình 5 phiên ${vn(c.onPast)}% → ${vn(c.onNow)}% (${meaning})`;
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

  const plan = deployPlan({
    market: timing?.market ?? null,
    capital: timing?.capital ?? null,
    valuation: timing?.valuation ?? null,
    tape,
    usdVnd1M,
    dxy3M,
    fed6M: typeof fed?.change6m === 'number' ? fed.change6m : null,
  });

  const references: PlanReference[] = [];
  const add = (label: string, value: string | null) => value && references.push({ label, value });
  const e = context?.earnings;
  const pct = e?.ttmChanges?.[0]?.pct;
  add('Lợi nhuận doanh nghiệp', typeof pct === 'number' ? `12 tháng ${signed(pct)}% so với quý trước (${e.latestPeriod})` : null);
  add('Khối ngoại', foreign20 === null ? null : `${foreign20 < 0 ? 'Bán' : 'Mua'} ròng ${vn(Math.abs(foreign20), 0)} tỷ trong 20 phiên`);
  add('Ngân hàng Nhà nước', omoText());
  const dep = timing?.deposit;
  const over = timing?.valuation?.overDeposit;
  add('Gửi tiết kiệm 12 tháng', dep ? `${vn(dep.value)}%/năm${typeof over === 'number' ? `, lợi nhuận trên giá cổ phiếu hơn ${vn(over)} điểm` : ''}` : null);
  const a = context?.allocation;
  add('Tỷ trọng mẫu (Dragon Capital)', a ? `Cổ phiếu ${a.equity} · Trái phiếu ${a.bonds} · Tiền mặt ${a.cash}` : null);

  const data: PlanData = { plan, references, asOf: tape?.date ?? null };
  const body = { success: true, data };
  // Thiếu nguồn thì không lưu, lần sau thử lại
  if (plan.steps.every((x) => x.conditions.every((k) => k.ok !== null))) cache = { at: Date.now(), body };
  return NextResponse.json(body);
}
