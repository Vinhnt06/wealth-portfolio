/**
 * Lời / rủi ro (R) — module thuần.
 *  1R = số tiền chịu mất nếu chạm cắt lỗ. R:R = phần lời kỳ vọng tới mục tiêu / phần lỗ tới cắt lỗ.
 * Không dự đoán xác suất: "cần thắng bao nhiêu %" là phép toán từ R:R, "bạn thắng bao nhiêu %" là lịch sử đã ghi.
 */
import type { Cycle } from './ledger';

export const DEFAULT_TARGET_RR = 2;
/** Lỗ quá mức này (so với 1R) coi như không cắt lỗ đúng điểm */
const OVER_LOSS_R = -1.15;

export interface Levels {
  /** R:R của kế hoạch so với giá vốn; null khi thiếu mức hoặc cắt lỗ đã ở trên giá vốn */
  rr: number | null;
  /** Đang lãi/lỗ bao nhiêu R */
  rNow: number | null;
  /** Tỷ lệ thắng tối thiểu để không lỗ với R:R này, % */
  breakevenWinRate: number | null;
  /** Giá còn phải tăng tới mục tiêu / giảm tới cắt lỗ, % so với giá hiện tại */
  toTargetPct: number | null;
  toStopPct: number | null;
  /** Đã đi bao nhiêu % quãng đường từ giá vốn tới mục tiêu (dương) hoặc tới cắt lỗ (âm) */
  progress: number | null;
  /** Cắt lỗ đã bằng hoặc trên giá vốn: lệnh không còn rủi ro lỗ vốn nếu giữ đúng */
  locked: boolean;
}

export const breakeven = (rr: number) => 100 / (1 + rr);

export function levels(avgCost: number, price: number, stop: number | null, target: number | null): Levels {
  const risk = stop !== null && stop < avgCost ? avgCost - stop : null;
  const reward = target !== null && target > avgCost ? target - avgCost : null;
  const rr = risk && reward ? reward / risk : null;
  let progress: number | null = null;
  if (price >= avgCost && reward) progress = ((price - avgCost) / reward) * 100;
  else if (price < avgCost && risk) progress = -((avgCost - price) / risk) * 100;
  return {
    rr,
    rNow: risk ? (price - avgCost) / risk : null,
    breakevenWinRate: rr !== null ? breakeven(rr) : null,
    toTargetPct: target !== null && price > 0 ? (target / price - 1) * 100 : null,
    toStopPct: stop !== null && price > 0 ? (stop / price - 1) * 100 : null,
    progress,
    locked: stop !== null && stop >= avgCost,
  };
}

/** Giá mục tiêu để đạt R:R mong muốn */
export const targetFor = (entry: number, stop: number, rr: number) => +(entry + rr * (entry - stop)).toFixed(2);

/** R:R đã đặt lúc vào lệnh */
export function plannedRR(c: Cycle): number | null {
  const { initialStop: s, initialTarget: t, avgBuyPrice: b } = c;
  return s !== null && t !== null && s < b && t > b ? (t - b) / (b - s) : null;
}

export interface RRStats {
  /** Số vòng đã đóng có cắt lỗ (tính được R) và số vòng không có */
  count: number;
  noStop: number;
  plannedRR: number | null;
  /** Kỳ vọng mỗi lệnh, R */
  avgR: number | null;
  avgWinR: number | null;
  avgLossR: number | null;
  /** Lời TB / lỗ TB thực tế */
  realRR: number | null;
  winRate: number | null;
  breakevenWinRate: number | null;
  targetHits: number;
  targetCount: number;
  overLoss: number;
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

export function rrStats(closed: Cycle[]): RRStats {
  const withR = closed.filter((c) => c.rMultiple !== null);
  const wins = withR.filter((c) => c.rMultiple! > 0).map((c) => c.rMultiple!);
  const losses = withR.filter((c) => c.rMultiple! <= 0).map((c) => c.rMultiple!);
  const avgWinR = avg(wins);
  const avgLossR = avg(losses);
  const realRR = avgWinR !== null && avgLossR !== null && avgLossR < 0 ? avgWinR / -avgLossR : null;
  const withTarget = closed.filter((c) => c.initialTarget !== null);
  return {
    count: withR.length,
    noStop: closed.length - withR.length,
    plannedRR: avg(closed.map(plannedRR).filter((v): v is number => v !== null)),
    avgR: avg(withR.map((c) => c.rMultiple!)),
    avgWinR,
    avgLossR,
    realRR,
    winRate: withR.length ? (wins.length / withR.length) * 100 : null,
    breakevenWinRate: realRR !== null ? breakeven(realRR) : null,
    // Giá bán trung bình đạt mục tiêu (chấp nhận hụt 1%)
    targetHits: withTarget.filter((c) => c.avgSellPrice >= c.initialTarget! * 0.99).length,
    targetCount: withTarget.length,
    overLoss: losses.filter((r) => r < OVER_LOSS_R).length,
  };
}
