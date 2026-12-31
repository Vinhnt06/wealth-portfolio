/**
 * Các bước mua của một mã, đọc từ rộng tới hẹp: thị trường → ngành → cổ phiếu → thời điểm, rồi tới lúc bán.
 * Bắt buộc: thị trường, Minervini 8/8, SuperTrend MUA ★. Ngành chỉ để tham khảo (utils/sectorContext.ts).
 *
 * Kiểm chứng cách bán 31/12/2026 (174 mã, 2016–2026, mua ở MUA ★, 1.288 lệnh, bán từ T+2, trừ 0,4%):
 *  - Bán khi SuperTrend đảo xuống: +5,5% mỗi lệnh (thắng TB +22,3, thua TB −7,9).
 *  - Bán khi hệ 5 chỉ báo tắt: +2,2% (+14,1 / −4,9). Tắt và chưa đủ ba khung: +4,1%.
 *  - Bán khi một trong hai báo xấu: +2,0%. Từ 2024: SuperTrend +3,9, hệ 5 chỉ báo +0,7.
 *  Hệ 5 chỉ báo thoát sớm, lỗ nhỏ hơn nhưng bỏ lỡ sóng lớn, nên chỉ dùng để nhắc, không phải lệnh bán.
 * Bước thị trường quyết định mua bao nhiêu vốn (utils/deployPlan.ts), không giúp chọn mã: MUA ★ vào lúc Bất lợi
 * không kém các lúc khác (407 lệnh, dồn vào vài đợt hồi 4/2020, 4/2025).
 */
import type { ConfluenceTrendState } from './confluenceTrend';
import type { StPlan } from './superTrendPlan';

export type EntryStatus = 'BUY' | 'WAIT_CLOSE' | 'PLAIN' | 'WAIT_WEEK' | 'MISSED' | 'STOPPED' | 'DOWN';
export type HoldStatus = 'HOLD' | 'HOLD_SOFT' | 'TARGET' | 'WAIT_CLOSE' | 'STOPPED' | 'SELL';

export function entryStatus(p: StPlan, weekUp: boolean | null): EntryStatus {
  if (p.state === 'OUT' || p.signal?.type === 'SELL') return 'DOWN';
  if (p.state === 'STOPPED') return 'STOPPED';
  if (p.state === 'MISSED' || p.state === 'TARGET') return 'MISSED';
  if (!p.star) return 'PLAIN';
  if (weekUp === false) return 'WAIT_WEEK';
  return p.state === 'PENDING' ? 'WAIT_CLOSE' : 'BUY';
}

export function holdStatus(p: StPlan, confluence: ConfluenceTrendState | null): HoldStatus {
  if (p.state === 'OUT') return 'SELL';
  if (p.state === 'STOPPED') return 'STOPPED';
  if (p.state === 'PENDING' && p.signal?.type === 'SELL') return 'WAIT_CLOSE';
  if (p.state === 'TARGET') return 'TARGET';
  return confluence === 'WEAK' || confluence === 'PAUSE' ? 'HOLD_SOFT' : 'HOLD';
}

export type RequiredStep = 'MARKET' | 'STOCK' | 'ENTRY';
export interface BuySteps {
  passed: number;
  /** Bước đầu tiên chưa đạt; null khi đủ cả ba */
  waitFor: RequiredStep | null;
  /** Bước đầu tiên chưa đạt là do thiếu số liệu */
  unknown: boolean;
}

export function buySteps(ok: Record<RequiredStep, boolean | null>): BuySteps {
  const order: RequiredStep[] = ['MARKET', 'STOCK', 'ENTRY'];
  // Bước chắc chắn chưa đạt đáng nói hơn bước thiếu số
  const waitFor = order.find((k) => ok[k] === false) ?? order.find((k) => ok[k] === null) ?? null;
  return { passed: order.filter((k) => ok[k]).length, waitFor, unknown: waitFor !== null && ok[waitFor] === null };
}
