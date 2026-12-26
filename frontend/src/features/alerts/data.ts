/** Lấy giá và dựng số liệu dùng chung cho tin tự động và menu hỏi đáp */
import type { Candle } from '../journal/hooks/useMarketData';
import type { Cycle } from '../journal/utils/ledger';
import { buildPositions } from '../journal/utils/positions';
import type { StopMove, SymbolPlan } from '../journal/types';
import type { RawLiveStock, StockBaseline } from '../market/utils/liveBoard';
import { fetchOhlc } from '../market/utils/ohlcSource';
import { isMarketSurge, surgeRatio, vnDate, type Live } from './rules';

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
