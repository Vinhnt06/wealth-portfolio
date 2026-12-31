/**
 * Trạng thái ổn định của hệ 5 chỉ báo: lọc nhiễu nhảy 4/5 ↔ 5/5 và cảnh báo nhịp tăng dễ là bull trap.
 *
 * Kiểm chứng ngày 31/12/2026: 187 mã, 2016–2026, 398.865 mã-phiên, không nhìn trước.
 *  - Đếm từng phiên rất nhiễu: 30% số phiên đổi số đếm; 43% đợt "≥ 4/5" tắt trong 3 phiên; mỗi mã đổi trạng thái 21 lần/năm.
 *    Lấy trung bình 3 phiên (bật khi ≥ 4, tắt khi ≤ 2,5): còn 10 lần/năm, chỉ 5% đợt tắt trong 3 phiên, lợi thế giữ nguyên.
 *  - Lợi suất 60 phiên trừ mặt bằng cùng ngày khi đang bật: đủ ba khung +1,94; chưa đủ −0,72 (điểm %).
 *  - KHÔNG giảm được bẫy: chờ thêm 2–8 phiên, khối lượng ≥ 1,5 lần, vượt đỉnh 20 phiên, VN-Index trên MA50/MA200.
 *    Tỷ lệ chạm −2 ATR trước +2 ATR luôn khoảng 40% với mọi bộ lọc, kể cả đủ ba khung, nên vẫn phải có cắt lỗ.
 */
import type { CandlestickData, Time } from 'lightweight-charts';
import type { GeneralEvaluationDataset } from './generalEvaluationIndicators';
import { calculateSuperTrend, DEFAULT_SUPERTREND_SETTINGS } from './superTrend';
import { groupBars, isLastWeekOpen, MIN_DAYS, MIN_WEEKS, MONTH_MA, type DayBar } from './timeframes';
import { periodKey } from './liveCandle';

export type ConfluenceTrendState = 'UP' | 'REBOUND' | 'PAUSE' | 'WEAK' | 'LEAN_UP' | 'LEAN_DOWN';

export interface ConfluenceTrend {
  state: ConfluenceTrendState;
  /** Số khung tháng/tuần/ngày đang tăng; null khi không phải nến ngày hoặc thiếu lịch sử */
  framesUp: number | null;
}

const SMOOTH = 3;
const ON_AT = 4;
const OFF_AT = 2.5;

/** Số chỉ báo tăng (0–5) của từng nến, null khi còn thiếu chỉ báo */
export function bullishCounts(candles: CandlestickData<Time>[], ds: GeneralEvaluationDataset): (number | null)[] {
  const n = candles.length;
  // Mọi chuỗi đều kết thúc ở nến cuối nên căn từ phải sang
  const at = (pts: { value: number }[], i: number): number | undefined => pts[i - (n - pts.length)]?.value;
  return candles.map((c, i) => {
    const kama = at(ds.kamaPoints, i);
    const vp = at(ds.viPlusPoints, i);
    const vm = at(ds.viMinusPoints, i);
    const macd = at(ds.macdPoints, i);
    const sig = at(ds.signalPoints, i);
    const ao = at(ds.aoPoints, i);
    const rsi = at(ds.rsiPoints, i);
    if (kama === undefined || vp === undefined || vm === undefined || macd === undefined || sig === undefined || ao === undefined || rsi === undefined) return null;
    return Number(c.close >= kama) + Number(vp > vm) + Number(macd > sig) + Number(ao > 0) + Number(rsi >= 50);
  });
}

/** Bật/tắt có độ trễ theo trung bình 3 nến */
export function smoothOnOff(counts: (number | null)[]): (boolean | null)[] {
  let on = false;
  return counts.map((_, i) => {
    let sum = 0;
    for (let k = i - SMOOTH + 1; k <= i; k++) {
      const v = counts[k];
      if (v === null || v === undefined) return null;
      sum += v;
    }
    const avg = sum / SMOOTH;
    if (avg >= ON_AT) on = true;
    else if (avg <= OFF_AT) on = false;
    return on;
  });
}

/** Số khung tăng tại từng phiên, chỉ dùng dữ liệu tới phiên đó; cùng định nghĩa với readTimeframes */
export function framesUpSeries(bars: DayBar[], lastWeekOpen = isLastWeekOpen(bars)): (number | null)[] {
  if (bars.length < MIN_DAYS) return bars.map(() => null);
  const trend = (b: DayBar[]) => calculateSuperTrend(b as unknown as CandlestickData<Time>[], DEFAULT_SUPERTREND_SETTINGS).bands.map((x) => x.trend === 1);
  const dayUp = trend(bars);
  const weeks = groupBars(bars, '1W');
  const weekUp = weeks.length >= MIN_WEEKS ? trend(weeks) : [];
  const monthCloses: number[] = [];
  let w = -1;
  let weekKey = '';
  let monthKey = '';
  return bars.map((b, i) => {
    const wk = periodKey(b.time, '1W');
    if (wk !== weekKey) {
      weekKey = wk;
      w++;
    }
    const mk = periodKey(b.time, '1M');
    if (mk !== monthKey) {
      monthKey = mk;
      monthCloses.push(b.close);
    } else monthCloses[monthCloses.length - 1] = b.close;

    const next = bars[i + 1];
    const weekClosed = next ? periodKey(next.time, '1W') !== wk : !lastWeekOpen;
    const cw = weekClosed ? w : w - 1;
    if (i + 1 < MIN_DAYS || cw + 1 < MIN_WEEKS || monthCloses.length < MONTH_MA) return null;
    const ma = monthCloses.slice(-MONTH_MA).reduce((s, v) => s + v, 0) / MONTH_MA;
    return Number(b.close > ma) + Number(weekUp[cw]) + Number(dayUp[i]);
  });
}

function stateOf(on: boolean, framesUp: number | null): ConfluenceTrendState {
  if (framesUp === null) return on ? 'LEAN_UP' : 'LEAN_DOWN';
  if (framesUp === 3) return on ? 'UP' : 'PAUSE';
  return on ? 'REBOUND' : 'WEAK';
}

/**
 * Trạng thái của từng nến, cùng thứ tự với `candles`.
 * `lastWeekOpen` bỏ trống thì xét theo giờ hiện tại; chế độ tua lại phải truyền vì nến cuối nằm trong quá khứ.
 */
export function confluenceTrendSeries(
  candles: CandlestickData<Time>[],
  ds: GeneralEvaluationDataset,
  isDaily: boolean,
  lastWeekOpen?: boolean
): (ConfluenceTrend | null)[] {
  const on = smoothOnOff(bullishCounts(candles, ds));
  const hasDays = isDaily && candles.every((c) => typeof c.time === 'string');
  const frames = hasDays ? framesUpSeries(candles as unknown as DayBar[], lastWeekOpen) : null;
  return on.map((v, i) => {
    if (v === null) return null;
    const framesUp = frames?.[i] ?? null;
    return { state: stateOf(v, framesUp), framesUp };
  });
}

/** `count`: số chỉ báo tăng của riêng nến đó, để nhận ra lúc vừa nhảy lên 4/5, 5/5 mà trạng thái chưa đổi */
export function confluenceTrendText(t: ConfluenceTrend, count?: number): { label: string; note: string; cls: string } {
  if (count !== undefined && count >= ON_AT && (t.state === 'WEAK' || t.state === 'PAUSE' || t.state === 'LEAN_DOWN')) {
    return {
      label: `MỚI BẬT, CHƯA CHẮC${t.framesUp === null ? '' : ` · ${t.framesUp}/3 KHUNG`}`,
      note: 'Số chỉ báo vừa nhảy lên, chưa giữ đủ 3 nến.',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    };
  }
  switch (t.state) {
    case 'UP':
      return { label: 'TĂNG · ĐỦ 3 KHUNG', note: 'Thuận tháng, tuần, ngày. Điểm mua xem ở Tổng kết.', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' };
    case 'REBOUND':
      return { label: `HỒI, DỄ BẪY · ${t.framesUp}/3 KHUNG`, note: 'Chỉ báo ngày đẹp nhưng khung lớn chưa ủng hộ. Trong quá khứ nhóm này kém mặt bằng chung.', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40' };
    case 'PAUSE':
      return { label: 'ĐANG NGHỈ · ĐỦ 3 KHUNG', note: 'Xu hướng lớn còn tăng, động lượng ngày đang yếu.', cls: 'bg-zinc-800 text-zinc-200 border-zinc-700' };
    case 'WEAK':
      return { label: `YẾU · ${t.framesUp}/3 KHUNG`, note: 'Động lượng yếu và khung lớn chưa ủng hộ.', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40' };
    case 'LEAN_UP':
      return { label: 'NGHIÊNG TĂNG', note: 'Chỉ đọc theo khung đang xem.', cls: 'bg-zinc-800 text-emerald-300 border-zinc-700' };
    case 'LEAN_DOWN':
      return { label: 'NGHIÊNG GIẢM', note: 'Chỉ đọc theo khung đang xem.', cls: 'bg-zinc-800 text-rose-300 border-zinc-700' };
  }
}
