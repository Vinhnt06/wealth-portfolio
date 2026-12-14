/**
 * Nhận định hằng ngày cho mã đang giữ — module thuần, chạy theo quy tắc cố định. Không phải lời khuyên đầu tư.
 *
 * Thứ tự ưu tiên: kế hoạch bạn đã ghi (cắt lỗ, mục tiêu) → xu hướng ngày (SuperTrend, đã kiểm chứng ở
 * utils/superTrendPlan.ts) → kỷ luật quản trị vốn (lỗ quá 8%, không bình quân giá xuống, tỷ trọng) → bối cảnh.
 * Giao diện chỉ hiện kết luận và tối đa hai lý do; ngưỡng nằm trong code.
 */
import type { StPlanState } from '../../market/utils/superTrendPlan';
import type { SectorTone } from '../../market/utils/sectorStrength';
import type { MarketStateKey } from '../../market/utils/marketState';

export const MAX_LOSS_PCT = 8;
const NEAR_STOP_PCT = 3;
const BIG_WEIGHT_PCT = 30;

export type SignalLevel = 'ACT' | 'WATCH' | 'HOLD';

export interface SignalInput {
  /** Nghìn đồng */
  price: number;
  avgCost: number;
  stopLoss: number | null;
  target: number | null;
  /** Tỷ trọng trong danh mục cổ phiếu, % */
  weightPct: number;
  positions: number;
  stState: StPlanState | null;
  ma50: number | null;
  sectorTone: SectorTone | null;
  market: MarketStateKey | null;
}

export interface DailySignal {
  level: SignalLevel;
  headline: string;
  reasons: string[];
}

const k = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

export function dailySignal(i: SignalInput): DailySignal {
  const pnlPct = i.avgCost > 0 ? (i.price / i.avgCost - 1) * 100 : 0;
  const act: [string, string][] = [];
  const watch: [string, string][] = [];
  const notes: string[] = [];

  if (i.stopLoss && i.price <= i.stopLoss) act.push(['Đã thủng cắt lỗ', `Giá ${k(i.price)} ≤ cắt lỗ ${k(i.stopLoss)} bạn đặt`]);
  else if (pnlPct <= -MAX_LOSS_PCT) act.push(['Lỗ vượt giới hạn', `Đang lỗ ${k(-pnlPct)}%, quá mức ${MAX_LOSS_PCT}%`]);

  if (i.stState === 'OUT' || i.stState === 'STOPPED') act.push(['Xu hướng ngày đã gãy', 'SuperTrend ngày không còn xu hướng tăng']);

  if (i.target && i.price >= i.target) watch.push(['Đã đạt mục tiêu', `Giá ${k(i.price)} ≥ mục tiêu ${k(i.target)}: xem lại kế hoạch chốt`]);
  if (i.stopLoss && i.price > i.stopLoss && (i.price / i.stopLoss - 1) * 100 <= NEAR_STOP_PCT)
    watch.push(['Sát cắt lỗ', `Cách cắt lỗ ${k(i.stopLoss)} chỉ ${k((i.price / i.stopLoss - 1) * 100)}%`]);
  if (i.ma50 && i.price < i.ma50) watch.push(['Dưới MA50', `Giá dưới đường trung bình 50 phiên (${k(i.ma50)})`]);
  if (i.positions > 1 && i.weightPct > BIG_WEIGHT_PCT) watch.push(['Tỷ trọng lớn', `Chiếm ${Math.round(i.weightPct)}% danh mục`]);

  if (!i.stopLoss) notes.push('Chưa đặt giá cắt lỗ');
  if (i.sectorTone === 'HEADWIND') notes.push('Ngành đang ngược gió');
  if (i.market === 'UNFAVORABLE') notes.push('Thị trường bất lợi, không nên mua thêm');
  if (pnlPct < 0) notes.push('Đang lỗ: không mua thêm để bình quân giá');

  if (act.length) return { level: 'ACT', headline: act[0][0], reasons: [...act.map((a) => a[1]), ...notes].slice(0, 2) };
  if (watch.length) return { level: 'WATCH', headline: watch[0][0], reasons: [...watch.map((a) => a[1]), ...notes].slice(0, 2) };

  const canAdd = i.stState === 'BUY_ZONE' && pnlPct >= 0 && i.market !== 'UNFAVORABLE';
  return {
    level: 'HOLD',
    headline: canAdd ? 'Giữ, đang có điểm mua' : 'Giữ theo kế hoạch',
    reasons: (notes.length ? notes : ['Chưa chạm mốc nào trong kế hoạch, xu hướng ngày còn tăng']).slice(0, 2),
  };
}
