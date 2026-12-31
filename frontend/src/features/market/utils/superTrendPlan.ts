/**
 * Điểm mua bán theo SuperTrend + KAMA cho bảng Chiến lược (cổ phiếu Việt Nam, nến ngày).
 *
 * Kiểm chứng ngày 01/12/2026 trên 185 mã thuộc rổ bộ lọc, nến ngày 7 năm, theo luật thật (bán từ T+2, trừ 0,4% phí
 * và thuế, mở cửa vượt mốc thì khớp giá mở cửa, dừng cố định, chốt 3R hoặc thoát khi ST đảo xuống):
 *  - MUA ★ (KAMA 10 phiên chưa đi lên, đảo chiều sớm): 1.098 lệnh, thắng 45,1%, +0,35R mỗi lệnh.
 *    MUA thường: 2.072 lệnh, thắng 36,5%, +0,18R. Đúng ở cả giai đoạn đến 2022 và từ 2023.
 *  - Vào trễ: với MUA ★, vào trong 3 phiên sau tín hiệu khi giá chưa vượt giá vào quá 0,25R vẫn +0,36R;
 *    giá đã chạy 0,25–0,5R còn +0,19R, quá 0,5R còn +0,11R. Vì vậy điểm mua chỉ còn hiệu lực trong vùng đó.
 *  - ★ kèm xu hướng dài tốt (giá và MA50 trên MA200): 511 lệnh, thắng 47,0%, +0,44R (đúng ở cả hai giai đoạn).
 *  - Khung tuần (SuperTrend tuần đã đóng, kiểm chứng 31/12/2026, 187 mã, 2016–2026): ★ khi tuần tăng 771 lệnh, +0,44R;
 *    khi tuần giảm 1.118 lệnh, +0,14R. Lọc này tách rõ hơn MA200 (+0,35R / +0,17R) và đúng ở cả ba giai đoạn.
 *  - Lọc theo VN-Index trên MA200 không ổn định (giai đoạn này tốt, giai đoạn kia xấu) nên không dùng.
 * Rổ là các mã thanh khoản hiện nay, nên kết quả có thể đẹp hơn thực tế (mã đã huỷ niêm yết không có trong rổ).
 */
import type { SuperTrendResult, SuperTrendSignal } from './superTrend';

export const BUY_ZONE_BARS = 3;
export const BUY_ZONE_MAX_R = 0.25;

export type StPlanState =
  | 'BUY_ZONE' // điểm mua còn hiệu lực
  | 'PENDING' // tín hiệu trên nến chưa đóng cửa
  | 'MISSED' // xu hướng tăng nhưng đã qua điểm mua
  | 'TARGET' // lệnh của tín hiệu gần nhất đã đạt chốt 3R
  | 'STOPPED' // lệnh của tín hiệu gần nhất đã chạm dừng
  | 'OUT'; // xu hướng giảm, đứng ngoài

export interface StPlanPoint {
  type: 'BUY' | 'SELL';
  star: boolean;
  date: string;
  price: number;
  /** Kết quả lệnh MUA theo luật thật (R); null nếu đang mở hoặc là tín hiệu BÁN */
  resultR: number | null;
  exit: 'TARGET_3R' | 'STOP_LOSS' | 'TREND_REVERSAL' | 'HOLDING' | null;
}

export interface StPlan {
  state: StPlanState;
  signal: SuperTrendSignal | null;
  star: boolean;
  /** Số phiên kể từ tín hiệu (0 = phiên tín hiệu) */
  barsSince: number;
  /** Giá hiện tại cao hơn giá vào bao nhiêu R */
  extR: number;
  price: number;
  /** Giá và MA50 trên MA200 */
  trendOk: boolean | null;
  /** Đường SuperTrend hiện tại và khoảng cách từ giá, % */
  stLine: number;
  stDistPct: number;
  recent: StPlanPoint[];
  stats: SuperTrendResult['backtest']['star'] & { plain: SuperTrendResult['backtest']['plain'] };
}

interface Bar {
  time: unknown;
  high: number;
  low: number;
  close: number;
}

const sma = (values: number[], n: number) => (values.length >= n ? values.slice(-n).reduce((a, b) => a + b, 0) / n : NaN);
const dayOf = (time: unknown) =>
  typeof time === 'string' ? time : new Date((Number(time) + 7 * 3600) * 1000).toISOString().slice(0, 10);

/**
 * @param bars nến ngày đã dùng để tính `result` (cùng thứ tự)
 * @param livePrice giá khớp hiện tại theo nghìn đồng (nếu có), dùng thay giá đóng cửa của nến cuối
 * @param lastBarOpen nến cuối còn đang chạy
 */
export function buildStPlan(result: SuperTrendResult, bars: Bar[], livePrice: number | null, lastBarOpen: boolean): StPlan {
  const last = bars.length - 1;
  const price = livePrice && livePrice > 0 ? livePrice : bars[last].close;
  const closes = bars.map((b) => b.close);
  const ma200 = sma(closes, 200);
  const trendOk = Number.isFinite(ma200) ? price > ma200 && sma(closes, 50) > ma200 : null;
  const signal = result.activeSignal;
  const barsSince = signal ? last - signal.candleIndex : 0;
  const risk = signal ? Math.abs(signal.entryPrice - signal.stopLossPrice) : 0;
  const extR = signal && risk > 0 ? (signal.type === 'BUY' ? price - signal.entryPrice : signal.entryPrice - price) / risk : 0;

  let state: StPlanState = 'OUT';
  if (signal && signal.candleIndex === last && lastBarOpen) state = 'PENDING';
  else if (signal?.type === 'BUY') {
    // Lệnh của tín hiệu đã kết thúc chưa (dừng trước, rồi mới xét chốt; như phần kiểm chứng)
    state = 'MISSED';
    for (let i = signal.candleIndex + 1; i <= last; i++) {
      const low = i === last ? Math.min(bars[i].low, price) : bars[i].low;
      const high = i === last ? Math.max(bars[i].high, price) : bars[i].high;
      if (low <= signal.stopLossPrice) {
        state = 'STOPPED';
        break;
      }
      if (high >= signal.target3R) {
        state = 'TARGET';
        break;
      }
    }
    if (state === 'MISSED' && barsSince <= BUY_ZONE_BARS && extR <= BUY_ZONE_MAX_R) state = 'BUY_ZONE';
  }

  const trades = new Map(result.backtest.trades.map((t) => [String(t.entryDate), t]));
  const recent: StPlanPoint[] = result.allSignals.slice(-6).reverse().map((s) => {
    const t = s.type === 'BUY' ? trades.get(String(s.time)) : undefined;
    return {
      type: s.type,
      star: s.confirmed,
      date: dayOf(s.time),
      price: s.entryPrice,
      resultR: t && t.status !== 'HOLDING' ? t.pnlR : null,
      exit: t ? t.exitReason === 'TARGET_1_5R' ? 'HOLDING' : t.exitReason : null,
    };
  });

  return {
    state,
    signal,
    star: !!signal?.confirmed,
    barsSince,
    extR: Number(extR.toFixed(2)),
    price,
    trendOk,
    stLine: result.currentValue,
    stDistPct: price > 0 ? Number((((result.currentValue - price) / price) * 100).toFixed(1)) : 0,
    recent,
    stats: { ...result.backtest.star, plain: result.backtest.plain },
  };
}
