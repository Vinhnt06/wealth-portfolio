/** Đánh giá mức cắt lỗ / mục tiêu so với biểu đồ ngày — module thuần. */
import { MAX_LOSS_PCT } from './signals';

export interface LevelNote {
  ok: boolean;
  text: string;
}

interface Bar {
  high: number;
  low: number;
  close: number;
}

const f = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

export function checkLevels(bars: Bar[], entry: number | null, stop: number | null, target: number | null): LevelNote[] {
  const notes: LevelNote[] = [];
  if (!entry) return notes;
  const recent = bars.slice(-15);
  // Biên dao động một phiên trung bình (ATR rút gọn)
  const atr = recent.length >= 10
    ? recent.slice(1).reduce((s, b, i) => s + Math.max(b.high - b.low, Math.abs(b.high - recent[i].close), Math.abs(b.low - recent[i].close)), 0) / (recent.length - 1)
    : null;

  if (stop && stop < entry) {
    const risk = ((entry - stop) / entry) * 100;
    if (risk > MAX_LOSS_PCT) notes.push({ ok: false, text: `Cắt lỗ sâu ${f(risk)}%, quá giới hạn ${MAX_LOSS_PCT}%. Nếu hỗ trợ ở xa thì mua ít lại hoặc chờ giá tốt hơn.` });
    if (atr && entry - stop < atr) notes.push({ ok: false, text: `Cắt lỗ quá sát: một phiên thường dao động ${f((atr / entry) * 100)}%, dễ bị quét.` });
    if (bars.length >= 20) {
      const low = Math.min(...bars.slice(-20).map((b) => b.low));
      if (stop > low && low < entry) notes.push({ ok: false, text: `Cắt lỗ nằm trên đáy 20 phiên (${f(low)}). Cân nhắc đặt ngay dưới đáy này.` });
      else notes.push({ ok: true, text: `Cắt lỗ nằm dưới đáy 20 phiên (${f(low)}).` });
    }
  }
  if (target && target > entry && bars.length >= 20) {
    const high = Math.max(...bars.slice(-60).map((b) => b.high));
    if (target > high) notes.push({ ok: false, text: `Mục tiêu cao hơn đỉnh 60 phiên (${f(high)}): giá phải vượt đỉnh mới tới.` });
    else notes.push({ ok: true, text: `Mục tiêu nằm trong vùng giá đã từng đạt (đỉnh 60 phiên ${f(high)}).` });
  }
  return notes;
}
