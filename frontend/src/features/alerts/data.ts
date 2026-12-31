/** Lấy giá và dựng số liệu dùng chung cho tin tự động và menu hỏi đáp */
import type { Candle } from '../journal/hooks/useMarketData';
import type { Cycle } from '../journal/utils/ledger';
import { buildPositions } from '../journal/utils/positions';
import type { StopMove, SymbolPlan } from '../journal/types';
import type { RawLiveStock, StockBaseline } from '../market/utils/liveBoard';
import { fetchOhlc } from '../market/utils/ohlcSource';
import { calculateSuperTrend, DEFAULT_SUPERTREND_SETTINGS } from '../market/utils/superTrend';
import { isMarketSurge, surgeRatio, vnDate, type Live, type ScanRow, type StarBuy } from './rules';

const CANDLE_DAYS = 800;
const CANDLE_TTL_MS = 10 * 60_000;

export type DailyBar = Candle & { volume: number };
const candleCache = new Map<string, { at: number; bars: DailyBar[] }>();

export async function dailyBars(symbol: string, nowMs: number): Promise<DailyBar[]> {
  const hit = candleCache.get(symbol);
  if (hit && nowMs - hit.at < CANDLE_TTL_MS) return hit.bars;
  const to = Math.floor(nowMs / 1000);
  const d = await fetchOhlc({ kind: 'stock', symbol, from: to - CANDLE_DAYS * 86400, to, resolution: '1D' });
  if (!d?.t.length) return hit?.bars ?? [];
  const bars = d.t.map((t, i) => {
    const date = vnDate(t * 1000);
    return { date, time: date, open: d.o[i], high: d.h[i], low: d.l[i], close: d.c[i], volume: d.v[i] || 0 };
  });
  candleCache.set(symbol, { at: nowMs, bars });
  return bars;
}

/** Chỉ nhận mã đã khớp lệnh trong chính phiên hôm nay: ngày nghỉ lễ và đầu phiên, bảng giá còn giữ số của phiên trước */
export function liveToday(s: RawLiveStock | undefined, today: string): Live | null {
  if (!s || s.liveVol <= 0 || !s.eventAt || vnDate(s.eventAt) !== today) return null;
  const k = (v?: number) => (v && v > 0 ? v : s.livePrice) / 1000;
  return { price: s.livePrice / 1000, open: k(s.open), high: k(s.high), low: k(s.low), volume: s.liveVol, changePct: s.changePct };
}

function withLive(bars: DailyBar[], live: Live, today: string): DailyBar[] {
  const past = bars.filter((b) => b.date < today);
  return [...past, { date: today, time: today, open: live.open, high: Math.max(live.high, live.price), low: Math.min(live.low, live.price), close: live.price, volume: live.volume }];
}

export const average20 = (bars: DailyBar[], today: string) => {
  const v = bars.filter((b) => b.date < today).slice(-20).map((b) => b.volume);
  return v.length === 20 ? v.reduce((a, b) => a + b, 0) / 20 : 0;
};

export const boardMap = (list: RawLiveStock[] | null) => new Map((list ?? []).map((s) => [s.symbol, s]));

/** Vị thế đang giữ theo giá mới nhất; `lives` chỉ có mã đã khớp trong phiên hôm nay */
export async function loadPositions(open: Cycle[], board: Map<string, RawLiveStock>, plans: SymbolPlan[], moves: StopMove[], nowMs: number) {
  const today = vnDate(nowMs);
  const lives = new Map<string, Live>();
  const prices: Record<string, DailyBar[]> = {};
  const averages = new Map<string, number>();
  await Promise.all(
    open.map(async ({ symbol: s }) => {
      const bars = await dailyBars(s, nowMs);
      const live = liveToday(board.get(s), today);
      if (live) lives.set(s, live);
      averages.set(s, average20(bars, today));
      prices[s] = live ? withLive(bars, live, today) : bars;
    })
  );
  const positions = buildPositions(open, { prices, vni: [], meta: {}, market: null, loading: false }, plans, moves, 0);
  return { positions, lives, averages };
}

export interface Surge {
  base: StockBaseline;
  live: Live;
  ratio: number;
}

/** Mã nổ vol và vượt đỉnh 20 phiên, nổ mạnh nhất đứng trước */
export async function findSurges(baselines: Map<string, StockBaseline>, board: Map<string, RawLiveStock>, skip: string[], nowMs: number): Promise<Surge[]> {
  const today = vnDate(nowMs);
  const hits: Surge[] = [];
  for (const [symbol, base] of baselines) {
    const live = skip.includes(symbol) ? null : liveToday(board.get(symbol), today);
    const ratio = live && surgeRatio(live.volume, base.avgVol20, nowMs);
    if (!live || !ratio || !isMarketSurge(ratio, live.changePct, base.avgVol20)) continue;
    const past = (await dailyBars(symbol, nowMs)).filter((b) => b.date < today).slice(-20);
    if (past.length === 20 && live.price > Math.max(...past.map((b) => b.high))) hits.push({ base, live, ratio });
  }
  return hits.sort((a, b) => b.ratio - a.ratio);
}

/**
 * Mã đạt 8/8 có MUA ★ đúng ở nến ngày `day` (đã đóng).
 * Kiểm chứng 31/12/2026, 187 mã, 2016–2026: MUA ★ khi mã đạt 8/8 có 187 lệnh, thắng 48%, +0,51R mỗi lệnh (dương ở cả ba
 * giai đoạn, từ 2024 là +0,33R), trung bình 3 tuần một tín hiệu. MUA thường khi 8/8: 434 lệnh, +0,14R, từ 2024 là −0,08R nên không báo.
 * Danh sách mã là các mã thanh khoản hiện nay, kết quả thật có thể kém hơn.
 */
export async function findStarBuys(rows: ScanRow[], day: string, nowMs: number): Promise<StarBuy[]> {
  const out: StarBuy[] = [];
  let missing = 0;
  for (let i = 0; i < rows.length; i += 10) {
    await Promise.all(
      rows.slice(i, i + 10).map(async (row) => {
        const bars = (await dailyBars(row.symbol, nowMs)).filter((b) => b.date <= day);
        if (bars[bars.length - 1]?.date !== day) {
          missing++;
          return;
        }
        const signal = calculateSuperTrend(bars as never, DEFAULT_SUPERTREND_SETTINGS)?.activeSignal;
        if (signal?.type === 'BUY' && signal.confirmed && signal.candleIndex === bars.length - 1) out.push({ row, signal });
      })
    );
  }
  // Nguồn chưa có nến của phiên này: để lượt sau thử lại, không kết luận là không có tín hiệu
  if (missing > rows.length * 0.1) throw new Error(`thiếu nến ${day} của ${missing}/${rows.length} mã`);
  return out;
}
