/**
 * Chế độ tua lại của biểu đồ: chấm từng chiến lược tại một phiên trong quá khứ và đo kết quả các lệnh của nó.
 *
 * Nguyên tắc: giá trị ở nến i chỉ phụ thuộc nến 0..i. Nhờ vậy có thể tính một lần trên cả chuỗi rồi đọc dần theo ngày tua;
 * phần giao diện chỉ được đọc tới nến `shown − 1`.
 *
 * Cách đo, giống nhau cho mọi chiến lược: tín hiệu bật ở giá đóng cửa thì mua ở giá mở cửa nến sau, tắt thì bán ở giá mở cửa
 * nến sau, trừ phí. Cổ phiếu Việt Nam mua ngày T, hàng về chiều T+2 nên sớm nhất bán ở giá mở cửa T+3.
 */
import type { CandlestickData, HistogramData, Time } from 'lightweight-charts';
import { calculateGeneralEvaluationDataset } from './generalEvaluationIndicators';
import { confluenceTrendSeries, type ConfluenceTrend } from './confluenceTrend';
import { calculateMCDX } from './mcdxIndicator';
import { evaluateMinerviniCriteria } from './minerviniEvaluator';
import { calculateSuperTrend, type SuperTrendSettings } from './superTrend';
import { EXIT_STOP_PCT } from './exitPlan';
import { isPeriodResolution, periodKey } from './liveCandle';

/** Ngưỡng RS thô (×1000) của toàn thị trường theo ngày, dựng bởi scripts/build_rs_history.mjs */
export interface RsHistory {
  nodes: number[];
  days: Record<string, number[]>;
}

export type StrategyId = 'supertrend' | 'confluence' | 'mcdx' | 'minervini';

export interface MinerviniPoint {
  /** Số tiêu chí đạt; khi `rs` là null thì chỉ xét 7 tiêu chí đầu */
  score: number;
  rs: number | null;
  failed: string[];
}

export interface ReplayTrade {
  /** Nến phát tín hiệu mua */
  signal: number;
  entry: number;
  entryPrice: number;
  /** null: chưa bán tới hết chuỗi */
  exit: number | null;
  exitPrice: number | null;
}

export interface StrategyTrack {
  id: StrategyId;
  /** Đang ở trạng thái mua/giữ; null khi chưa đủ dữ liệu */
  on: (boolean | null)[];
  trades: ReplayTrade[];
}

export interface ReplayTracks {
  strategies: StrategyTrack[];
  confluence: (ConfluenceTrend | null)[];
  banker: number[];
  minervini: (MinerviniPoint | null)[] | null;
}

export interface TradeRules {
  /** Số nến tối thiểu từ lúc mua tới lúc bán được */
  settleBars: number;
  costPct: number;
  /** Cắt lỗ cố định tính từ giá mua */
  stopPct?: number;
}

const DAY_MS = 86_400_000;
const RS_MAX_GAP_DAYS = 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** RS Rating 1–99 tại một ngày; null nếu lịch sử không có ngày đó hoặc ngày liền trước đủ gần */
export function rsRatingAt(hist: RsHistory, day: string, raw: number): number | null {
  let row: number[] | undefined = hist.days[day];
  for (let back = 1; !row && back <= RS_MAX_GAP_DAYS; back++) {
    row = hist.days[new Date(Date.parse(day) - back * DAY_MS).toISOString().slice(0, 10)];
  }
  if (!row) return null;
  const x = raw * 1000;
  const { nodes } = hist;
  if (x <= row[0]) return nodes[0];
  for (let k = 1; k < row.length; k++) {
    if (x > row[k]) continue;
    const span = row[k] - row[k - 1];
    const v = nodes[k - 1] + (span > 0 ? (x - row[k - 1]) / span : 1) * (nodes[k] - nodes[k - 1]);
    // Làm tròn xuống để chưa tới ngưỡng 70 thì không thành 70
    return Math.floor(v + 1e-9);
  }
  return nodes[nodes.length - 1];
}

/** 8 tiêu chí Minervini tại từng phiên, cùng công thức với bộ lọc (analyzeRawStockCandles) */
export function minerviniSeries(candles: CandlestickData<Time>[], hist: RsHistory | null): (MinerviniPoint | null)[] {
  const c = candles.map((b) => b.close);
  const prefix = [0];
  c.forEach((v, i) => prefix.push(prefix[i] + v));
  const sma = (n: number, i: number) => (i >= n - 1 ? (prefix[i + 1] - prefix[i + 1 - n]) / n : 0);
  const roc = (i: number, n: number) => {
    const past = c[Math.max(0, i - n)];
    return past > 0 ? (c[i] - past) / past : 0;
  };

  return candles.map((b, i) => {
    // MA200 và độ dốc 22 phiên cần 222 nến; ít hơn thì chấm sẽ thiếu tiêu chí vì thiếu dữ liệu, không phải vì cổ phiếu yếu
    if (i < 221) return null;
    const m200 = sma(200, i);
    const past = sma(200, i - 22);
    let high = 0;
    let low = Infinity;
    for (let k = Math.max(0, i - 251); k <= i; k++) {
      high = Math.max(high, candles[k].high);
      low = Math.min(low, candles[k].low);
    }
    const raw = 0.4 * roc(i, 63) + 0.2 * roc(i, 126) + 0.2 * roc(i, 189) + 0.2 * roc(i, 252);
    const rs = hist ? rsRatingAt(hist, String(b.time), raw) : null;
    const r = evaluateMinerviniCriteria({
      priceK: c[i],
      sma50: round2(sma(50, i)),
      sma150: round2(sma(150, i)),
      sma200: round2(m200),
      sma200SlopeUp: m200 > past && m200 >= sma(200, i - 11) * 0.999,
      high52W: round2(high),
      low52W: round2(low),
      rsRating: rs ?? 0,
    });
    return { score: r.score, rs, failed: rs === null ? r.failedCriteria.filter((f) => !f.startsWith('8.')) : r.failedCriteria };
  });
}

/** Mua khi đủ 8/8, giữ tới khi đóng cửa dưới MA50 */
export function minerviniOn(candles: CandlestickData<Time>[], points: (MinerviniPoint | null)[]): (boolean | null)[] {
  let on = false;
  return points.map((p, i) => {
    if (!p || p.rs === null) {
      on = false;
      return null;
    }
    if (p.score === 8) on = true;
    else if (on) {
      let sum = 0;
      for (let k = i - 49; k <= i; k++) sum += candles[k].close;
      if (candles[i].close < sum / 50) on = false;
    }
    return on;
  });
}

export function simulateTrades(candles: CandlestickData<Time>[], on: (boolean | null)[], rules: TradeRules): ReplayTrade[] {
  const out: ReplayTrade[] = [];
  let cur: ReplayTrade | null = null;
  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i];
    if (cur && i >= cur.entry + rules.settleBars) {
      const stop = rules.stopPct ? cur.entryPrice * (1 - rules.stopPct / 100) : 0;
      // Giá mở cửa: tín hiệu đã tắt từ nến trước, hoặc giá nhảy qua mốc cắt lỗ
      if (on[i - 1] !== true || bar.open <= stop) {
        cur.exit = i;
        cur.exitPrice = bar.open;
      } else if (bar.low <= stop) {
        cur.exit = i;
        cur.exitPrice = stop;
      }
      if (cur.exit !== null) cur = null;
    }
    // Chỉ mua khi vừa chuyển từ tắt sang bật, nên sau khi cắt lỗ phải chờ tín hiệu mới
    if (!cur && i >= 2 && on[i - 1] === true && on[i - 2] === false && bar.open > 0) {
      cur = { signal: i - 1, entry: i, entryPrice: bar.open, exit: null, exitPrice: null };
      out.push(cur);
    }
  }
  return out;
}

export function rulesFor(resolution: string, isVnStock: boolean): TradeRules {
  return { settleBars: isVnStock && resolution === '1D' ? 3 : 1, costPct: 0.4 };
}

/** Chỉ đo từ khung ngày trở lên: trong ngày thì T+2 không cho mua bán theo từng nến */
export const canMeasure = (resolution: string) => isPeriodResolution(resolution);

export function buildReplayTracks(p: {
  candles: CandlestickData<Time>[];
  volumes: HistogramData<Time>[];
  resolution: string;
  isVnStock: boolean;
  superTrend: SuperTrendSettings;
  rsHistory: RsHistory | null;
}): ReplayTracks {
  const { candles, resolution, isVnStock } = p;
  const daily = resolution === '1D';
  const rules = rulesFor(resolution, isVnStock);
  const track = (id: StrategyId, on: (boolean | null)[], r = rules): StrategyTrack => ({ id, on, trades: simulateTrades(candles, on, r) });

  // Vài chục nến đầu SuperTrend chưa ổn định
  const st = calculateSuperTrend(candles, p.superTrend).bands.map((b, i) => (i < p.superTrend.period * 2 ? null : b.trend === 1));
  const confluence = confluenceTrendSeries(candles, calculateGeneralEvaluationDataset(candles, p.volumes), daily);
  const banker = calculateMCDX(candles).points.map((x) => x.banker);
  const strategies = [
    track('supertrend', st),
    track('confluence', confluence.map((t) => t && (t.framesUp === null ? (daily ? null : t.state === 'LEAN_UP') : t.state === 'UP'))),
    track('mcdx', banker.map((b, i) => (i < 50 ? null : b >= 10))),
  ];

  let minervini: ReplayTracks['minervini'] = null;
  if (daily && isVnStock) {
    minervini = minerviniSeries(candles, p.rsHistory);
    strategies.push(track('minervini', minerviniOn(candles, minervini), { ...rules, stopPct: EXIT_STOP_PCT }));
  }
  return { strategies, confluence, banker, minervini };
}

export interface TradeStats {
  /** Lệnh đã bán */
  closed: number;
  wins: number;
  avgPct: number;
  /** Lãi/lỗ của lệnh đang giữ, theo giá đóng cửa của nến đang xem */
  openPct: number | null;
  /** Lãi/lỗ cộng dồn khi dồn hết vốn vào từng lệnh, gồm cả lệnh đang giữ */
  totalPct: number;
}

/** Thống kê các lệnh có tín hiệu trong [fromSignal, toSignal), chỉ biết giá tới nến `shown − 1` */
export function statsAt(
  candles: CandlestickData<Time>[],
  trades: ReplayTrade[],
  shown: number,
  costPct: number,
  fromSignal: number,
  toSignal = Infinity,
): TradeStats {
  const s: TradeStats = { closed: 0, wins: 0, avgPct: 0, openPct: null, totalPct: 0 };
  let sum = 0;
  let equity = 1;
  for (const t of trades) {
    if (t.signal < fromSignal || t.signal >= toSignal || t.entry >= shown) continue;
    const done = t.exit !== null && t.exitPrice !== null && t.exit < shown;
    const pct = ((done ? (t.exitPrice as number) : candles[shown - 1].close) / t.entryPrice - 1) * 100 - (done ? costPct : 0);
    equity *= 1 + pct / 100;
    if (done) {
      s.closed++;
      if (pct > 0) s.wins++;
      sum += pct;
    } else s.openPct = pct;
  }
  s.avgPct = s.closed ? sum / s.closed : 0;
  s.totalPct = (equity - 1) * 100;
  return s;
}

/** Tín hiệu phát ra đúng ở nến cuối đang xem */
export function flipAt(on: (boolean | null)[], i: number): 'BUY' | 'SELL' | null {
  const a = on[i - 1];
  const b = on[i];
  if (typeof a !== 'boolean' || typeof b !== 'boolean' || a === b) return null;
  return b ? 'BUY' : 'SELL';
}

/** Số nến cần hiện để thấy tín hiệu kế tiếp của bất kỳ chiến lược nào; null nếu không còn */
export function nextSignalShown(tracks: StrategyTrack[], shown: number, total: number): number | null {
  for (let i = shown; i < total; i++) {
    if (tracks.some((t) => flipAt(t.on, i))) return i + 1;
  }
  return null;
}

/** Tuần của nến cuối đang xem đã đóng chưa; undefined khi đang ở nến mới nhất thật (để tự xét theo giờ hiện tại) */
export function replayWeekOpen(candles: CandlestickData<Time>[], shown: number): boolean | undefined {
  const next = candles[shown];
  const last = candles[shown - 1];
  if (!next || typeof next.time !== 'string' || typeof last?.time !== 'string') return undefined;
  return periodKey(next.time, '1W') === periodKey(last.time, '1W');
}

/** Số nến cần hiện để nến cuối là phiên `day` (hoặc phiên giao dịch gần nhất trước đó) */
export function shownForDay(candles: CandlestickData<Time>[], day: string): number {
  const dayOf = (t: Time) => (typeof t === 'number' ? new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 10) : String(t));
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dayOf(candles[mid].time) <= day) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
