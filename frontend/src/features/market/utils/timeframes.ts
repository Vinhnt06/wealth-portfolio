/**
 * Đọc xu hướng từ trên xuống: THÁNG → TUẦN → NGÀY, kèm lực của khung ngày (5 chỉ báo, MCDX).
 *
 * Mỗi khung chỉ dùng MỘT thước đo, chọn theo kiểm chứng ngày 31/12/2026 trên 187 mã, 2016–2026, 398.865 mã-phiên,
 * không nhìn trước. Số liệu là lợi suất 60 phiên tới trừ trung bình cả rổ cùng ngày (điểm %):
 *  - Tháng: giá so với MA10 tháng (trên +0,64 / dưới −0,81). SuperTrend tháng không phân biệt được gì (+0,08 / −0,10).
 *  - Tuần: SuperTrend(10,3) của tuần ĐÃ ĐÓNG (+0,63 / −0,78).
 *  - Ngày: SuperTrend(10,3) (+0,67 / −0,73).
 *  - Cả ba khung tăng: +1,76, dương ở cả ba giai đoạn (2016–20, 2021–23, 2024–26). Thiếu một khung bất kỳ: −0,73;
 *    chỉ một khung tăng: −0,94; không khung nào: −0,67. Lợi thế nằm ở sự đồng thuận, không ở từng khung.
 *  - 5 chỉ báo khung ngày ≥ 4/5 mà chưa đủ ba khung: −0,75, tức là không tự quyết được.
 *    Khi đủ ba khung: ≥ 4/5 đạt +2,06, dưới 4/5 còn +0,87.
 *  - MCDX (bản chất là RSI 50 phiên) khi đủ ba khung: ≥ 15 đạt +2,94; 10–15 +1,49; dưới 10 khoảng +0,9.
 *    Chưa đủ ba khung thì MCDX ≥ 10 không ổn định (+0,83, t = 0,8).
 *
 * KHÔNG dùng làm điều kiện cho lệnh MUA của decisionEngine: trên cùng dữ liệu, BUY_ALIGNED đạt +4,10 khi đủ ba khung
 * và +4,08 khi chưa đủ, nên thêm điều kiện chỉ làm mất tín hiệu.
 * Rổ là các mã thanh khoản hiện nay nên kết quả có thể đẹp hơn thực tế.
 */
import type { CandlestickData, Time } from 'lightweight-charts';
import { calculateSuperTrend, DEFAULT_SUPERTREND_SETTINGS } from './superTrend';
import { calculateGeneralEvaluationDataset } from './generalEvaluationIndicators';
import { calculateMCDX } from './mcdxIndicator';
import { isBarStillOpen, periodKey, periodStart, type PeriodResolution } from './liveCandle';

export interface DayBar {
  /** YYYY-MM-DD */
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface FrameState {
  up: boolean;
  /** Mốc giá quyết định hướng (nghìn đồng, hoặc điểm với chỉ số) */
  level: number;
  /** Khoảng cách từ giá hiện tại tới mốc, % (dương: mốc nằm trên giá) */
  distPct: number;
}

export type FrameVerdict = 'ALIGNED' | 'WAIT_DAY' | 'WAIT_WEEK' | 'MONTH_DOWN' | 'ALL_DOWN';
export type MomentumLevel = 'STRONG' | 'GOOD' | 'SOFT';

export interface TimeframeReading {
  /** null khi chưa đủ lịch sử để đọc khung đó */
  month: FrameState | null;
  week: FrameState | null;
  day: FrameState | null;
  /** null khi thiếu bất kỳ khung nào */
  verdict: FrameVerdict | null;
  upCount: number;
  /** Số chỉ báo tăng trong 5 (KAMA, Vortex, MACD, AO, RSI), khung ngày */
  indicators: number | null;
  /** MCDX Banker 0–20, khung ngày */
  mcdx: number | null;
  momentum: MomentumLevel | null;
}

export const MONTH_MA = 10;
/** SuperTrend cần vài chục nến để ổn định; dưới mức này thì không kết luận */
export const MIN_WEEKS = 40;
export const MIN_DAYS = 100;
/** Đủ dài để RSI(50) và KAMA hội tụ, không phải tính lại hàng chục năm nến */
const DAILY_WINDOW = 1000;

/** Gộp nến ngày thành nến kỳ lớn hơn, cùng quy ước mốc thời gian với biểu đồ */
export function groupBars(bars: DayBar[], resolution: PeriodResolution): DayBar[] {
  const out: DayBar[] = [];
  let key = '';
  for (const b of bars) {
    const k = periodKey(b.time, resolution);
    const cur = out[out.length - 1];
    if (!cur || k !== key) {
      out.push({ ...b, time: periodStart(b.time, resolution) });
      key = k;
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
    }
  }
  return out;
}

const asCandles = (bars: DayBar[]) => bars as unknown as CandlestickData<Time>[];

/** SuperTrend tuần theo các tuần đã đóng; `lastWeekOpen` bỏ tuần đang chạy vì hướng của nó còn có thể đổi */
export function weeklySuperTrend(bars: DayBar[], lastWeekOpen: boolean): { up: boolean; line: number } | null {
  const weeks = groupBars(bars, '1W');
  if (lastWeekOpen) weeks.pop();
  if (weeks.length < MIN_WEEKS) return null;
  const st = calculateSuperTrend(asCandles(weeks), DEFAULT_SUPERTREND_SETTINGS);
  return { up: st.currentTrend === 1, line: st.currentValue };
}

export const isLastWeekOpen = (bars: DayBar[]) =>
  bars.length > 0 && isBarStillOpen(periodStart(bars[bars.length - 1].time, '1W'), '1W');

/** @param bars nến ngày, cũ trước mới sau; nến cuối có thể là phiên đang chạy */
export function readTimeframes(bars: DayBar[], lastWeekOpen = isLastWeekOpen(bars)): TimeframeReading {
  const empty: TimeframeReading = { month: null, week: null, day: null, verdict: null, upCount: 0, indicators: null, mcdx: null, momentum: null };
  if (bars.length === 0) return empty;
  const price = bars[bars.length - 1].close;
  const frame = (up: boolean, level: number): FrameState => ({
    up,
    level: Number(level.toFixed(2)),
    distPct: price > 0 ? Number((((level - price) / price) * 100).toFixed(1)) : 0,
  });

  const months = groupBars(bars, '1M');
  const monthMa = months.length >= MONTH_MA ? months.slice(-MONTH_MA).reduce((s, m) => s + m.close, 0) / MONTH_MA : null;
  const month = monthMa === null ? null : frame(price > monthMa, monthMa);

  const weekly = weeklySuperTrend(bars, lastWeekOpen);
  const week = weekly ? frame(weekly.up, weekly.line) : null;

  let day: FrameState | null = null;
  let indicators: number | null = null;
  let mcdx: number | null = null;
  if (bars.length >= MIN_DAYS) {
    const recent = asCandles(bars.slice(-DAILY_WINDOW));
    const st = calculateSuperTrend(recent, DEFAULT_SUPERTREND_SETTINGS);
    day = frame(st.currentTrend === 1, st.currentValue);
    indicators = calculateGeneralEvaluationDataset(recent).confluence?.bullishCount ?? null;
    mcdx = calculateMCDX(recent).latest?.banker ?? null;
  }

  const upCount = [month, week, day].filter((f) => f?.up).length;
  let verdict: FrameVerdict | null = null;
  if (month && week && day) {
    if (upCount === 3) verdict = 'ALIGNED';
    else if (upCount === 0) verdict = 'ALL_DOWN';
    else if (!month.up) verdict = 'MONTH_DOWN';
    else if (!week.up) verdict = 'WAIT_WEEK';
    else verdict = 'WAIT_DAY';
  }

  const momentum: MomentumLevel | null =
    indicators === null || mcdx === null ? null : mcdx >= 15 && indicators >= 4 ? 'STRONG' : mcdx >= 10 && indicators >= 4 ? 'GOOD' : 'SOFT';

  return { month, week, day, verdict, upCount, indicators, mcdx, momentum };
}
