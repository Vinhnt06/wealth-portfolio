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
const NEAR_TARGET_PCT = 3;

export type SignalLevel = 'ACT' | 'WATCH' | 'HOLD';

export interface SignalInput {
  /** Nghìn đồng */
  price: number;
  avgCost: number;
  stopLoss: number | null;
  /** Cắt lỗ đặt lần đầu, để tính 1R */
  initialStop?: number | null;
  target: number | null;
  /** Tỷ trọng trong danh mục cổ phiếu, % */
  weightPct: number;
  positions: number;
  stState: StPlanState | null;
  ma50: number | null;
  sectorTone: SectorTone | null;
  market: MarketStateKey | null;
  /** R:R tối thiểu bạn muốn */
  minRR?: number;
}

export interface DailySignal {
  level: SignalLevel;
  headline: string;
  reasons: string[];
  /** Mốc cần chú ý đang bị "Xu hướng ngày đã gãy" che mất, để bộ báo Telegram vẫn nhắn được */
  behind?: { headline: string; reasons: string[] };
}

export const TREND_BROKEN = 'Xu hướng ngày đã gãy';
export const SIGNAL_STOPPED = 'Điểm mua gần nhất đã chạm dừng';

const k = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

export function dailySignal(i: SignalInput): DailySignal {
  const pnlPct = i.avgCost > 0 ? (i.price / i.avgCost - 1) * 100 : 0;
  const act: [string, string][] = [];
  const watch: [string, string][] = [];
  const notes: string[] = [];

  const locked = !!i.stopLoss && i.stopLoss >= i.avgCost;
  if (i.stopLoss && i.price <= i.stopLoss)
    act.push(locked
      ? ['Chạm mức bảo vệ lời', `Giá ${k(i.price)} ≤ ${k(i.stopLoss)}: bán để giữ phần lời đã khoá`]
      : ['Đã thủng cắt lỗ', `Giá ${k(i.price)} ≤ cắt lỗ ${k(i.stopLoss)} bạn đặt`]);
  else if (pnlPct <= -MAX_LOSS_PCT) act.push(['Lỗ vượt giới hạn', `Đang lỗ ${k(-pnlPct)}%, quá mức ${MAX_LOSS_PCT}%`]);

  if (i.stState === 'OUT') act.push([TREND_BROKEN, 'SuperTrend ngày không còn xu hướng tăng']);
  // SuperTrend vẫn có thể đang tăng: chỉ giá từng chạm mốc dừng của điểm mua, không được gọi là gãy xu hướng
  else if (i.stState === 'STOPPED') act.push([SIGNAL_STOPPED, 'Giá đã chạm mốc dừng của điểm mua SuperTrend gần nhất']);

  if (i.target && i.price >= i.target) watch.push(['Đã đạt mục tiêu', `Giá ${k(i.price)} ≥ mục tiêu ${k(i.target)}: xem lại kế hoạch chốt`]);
  if (i.stopLoss && i.price > i.stopLoss && (i.price / i.stopLoss - 1) * 100 <= NEAR_STOP_PCT)
    watch.push([locked ? 'Sát mức bảo vệ lời' : 'Sát cắt lỗ', `Cách ${locked ? 'mức bảo vệ' : 'cắt lỗ'} ${k(i.stopLoss)} chỉ ${k((i.price / i.stopLoss - 1) * 100)}%`]);
  if (i.target && i.price < i.target && (i.target / i.price - 1) * 100 <= NEAR_TARGET_PCT)
    watch.push(['Gần mục tiêu', `Còn ${k((i.target / i.price - 1) * 100)}% tới mục tiêu ${k(i.target)}`]);
  const risk = i.stopLoss && i.stopLoss < i.avgCost ? i.avgCost - i.stopLoss : null;
  // 1R tính theo cắt lỗ đặt lần đầu; chưa có thì theo cắt lỗ hiện tại
  const r0 = i.initialStop && i.initialStop < i.avgCost ? i.avgCost - i.initialStop : risk;
  const gain = i.price - i.avgCost;
  if (r0 && i.stopLoss && !(i.target && i.price >= i.target)) {
    if (gain >= 2 * r0 && i.stopLoss < i.avgCost + r0 - 0.001) watch.push(['Đã lãi 2R', 'Cân nhắc dời cắt lỗ lên khoá ít nhất 1R lời']);
    else if (gain >= r0 && !locked) watch.push(['Đã lãi 1R', 'Cân nhắc dời cắt lỗ về hoà vốn để không lãi thành lỗ']);
  }
  if (i.ma50 && i.price < i.ma50) watch.push(['Dưới MA50', `Giá dưới đường trung bình 50 phiên (${k(i.ma50)})`]);
  if (i.positions > 1 && i.weightPct > BIG_WEIGHT_PCT) watch.push(['Tỷ trọng lớn', `Chiếm ${Math.round(i.weightPct)}% danh mục`]);

  if (!i.stopLoss) notes.push('Chưa đặt giá cắt lỗ');
  else if (!i.target) notes.push('Chưa đặt mục tiêu nên chưa biết lời/rủi ro');
  if (risk && i.target && i.minRR && (i.target - i.avgCost) / risk < i.minRR - 0.05)
    notes.push(`Lời/rủi ro 1:${k(Math.max(0, (i.target - i.avgCost) / risk))} thấp hơn mức bạn muốn 1:${k(i.minRR)}`);
  if (i.sectorTone === 'HEADWIND') notes.push('Ngành đang ngược gió');
  if (i.market === 'UNFAVORABLE') notes.push('Thị trường bất lợi, không nên mua thêm');
  if (pnlPct < 0) notes.push('Đang lỗ: không mua thêm để bình quân giá');

  if (act.length) {
    const behind = act[0][0] === TREND_BROKEN && watch.length ? { headline: watch[0][0], reasons: watch.map((w) => w[1]).slice(0, 2) } : undefined;
    return { level: 'ACT', headline: act[0][0], reasons: [...act.map((a) => a[1]), ...notes].slice(0, 2), behind };
  }
  if (watch.length) return { level: 'WATCH', headline: watch[0][0], reasons: [...watch.map((a) => a[1]), ...notes].slice(0, 2) };

  const canAdd = i.stState === 'BUY_ZONE' && pnlPct >= 0 && i.market !== 'UNFAVORABLE';
  return {
    level: 'HOLD',
    headline: canAdd ? 'Giữ, đang có điểm mua' : 'Giữ theo kế hoạch',
    reasons: (notes.length ? notes : ['Chưa chạm mốc nào trong kế hoạch, xu hướng ngày còn tăng']).slice(0, 2),
  };
}
