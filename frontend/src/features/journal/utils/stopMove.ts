/**
 * Dời cắt lỗ để bảo toàn vốn và lợi nhuận — module thuần.
 *
 * Nguyên tắc: cắt lỗ chỉ dời LÊN (về hoà vốn, rồi khoá dần phần lời), không dời xuống.
 * Hoà vốn tính cả phí bán và thuế bán 0,1%: bán đúng ở mức này thì không lỗ đồng nào.
 * Giá làm tròn theo bước giá sàn: mức hoà vốn / khoá lời làm tròn lên (chắc chắn đủ), mức bám theo
 * biểu đồ làm tròn xuống (rộng hơn một chút).
 */
import type { StopMove } from '../types';

export const SELL_TAX = 0.001;

interface Bar {
  date?: string;
  time?: string;
  high: number;
  low: number;
  close: number;
}

/** Bước giá, nghìn đồng. HOSE: <10 → 10đ, 10–<50 → 50đ, ≥50 → 100đ; HNX/UPCoM: 100đ */
export function tickSize(price: number, exchange?: string): number {
  const ex = (exchange ?? '').toUpperCase();
  if (ex && !ex.includes('HOSE') && !ex.includes('HSX')) return 0.1;
  return price < 10 ? 0.01 : price < 50 ? 0.05 : 0.1;
}

const roundTo = (v: number, tick: number, mode: 'up' | 'down') => {
  const n = v / tick;
  const r = mode === 'up' ? Math.ceil(n - 1e-9) : Math.floor(n + 1e-9);
  return +(r * tick).toFixed(2);
};

/** Giá bán tối thiểu để không lỗ sau phí bán và thuế */
export const breakevenStop = (avgCost: number, sellRate: number, exchange?: string) =>
  roundTo(avgCost / (1 - sellRate), tickSize(avgCost, exchange), 'up');

/** Lãi/lỗ (đồng) nếu bán toàn bộ đúng ở giá cắt lỗ, đã trừ phí bán và thuế */
export const pnlAtStop = (stop: number, avgCost: number, qty: number, sellRate: number) =>
  Math.round((stop * (1 - sellRate) - avgCost) * qty * 1000);

/** Biên dao động một phiên trung bình (ATR 14 phiên) */
export function atr(bars: Bar[], n = 14): number | null {
  const recent = bars.slice(-(n + 1));
  if (recent.length < n + 1) return null;
  let sum = 0;
  for (let i = 1; i < recent.length; i++) {
    const b = recent[i];
    const prev = recent[i - 1].close;
    sum += Math.max(b.high - b.low, Math.abs(b.high - prev), Math.abs(b.low - prev));
  }
  return sum / n;
}

export type StopOptionKey = 'breakeven' | 'lock1r' | 'half' | 'trail' | 'swing' | 'st';

export interface StopOption {
  key: StopOptionKey;
  label: string;
  /** Một dòng giải thích ngắn */
  hint: string;
  stop: number;
  /** Giá hiện tại cách mức này chưa tới một phiên dao động: dễ bị quét */
  tight: boolean;
}

export interface StopContext {
  avgCost: number;
  price: number;
  /** Cắt lỗ đang áp dụng */
  stop: number | null;
  /** Cắt lỗ đặt lần đầu, để tính 1R */
  initialStop: number | null;
  openDate: string;
  bars: Bar[];
  /** Đường SuperTrend ngày khi đang xu hướng tăng */
  stLine: number | null;
  sellRate: number;
  exchange?: string;
}

/** Các mức có thể dời lên: chỉ những mức cao hơn cắt lỗ hiện tại và thấp hơn giá hiện tại */
export function stopOptions(c: StopContext): StopOption[] {
  const tick = tickSize(c.price, c.exchange);
  const a = atr(c.bars);
  const out: Omit<StopOption, 'tight'>[] = [];

  const be = breakevenStop(c.avgCost, c.sellRate, c.exchange);
  out.push({ key: 'breakeven', label: 'Về hoà vốn', hint: 'Chạm thì bán không lỗ đồng nào (đã tính phí, thuế)', stop: be });

  const risk = c.initialStop !== null && c.initialStop < c.avgCost ? c.avgCost - c.initialStop : null;
  if (risk) out.push({ key: 'lock1r', label: 'Khoá 1R lời', hint: 'Giữ chắc phần lời bằng số tiền đã chịu rủi ro lúc mua', stop: roundTo(c.avgCost + risk, tick, 'up') });

  if (c.price > be) {
    const half = roundTo(c.avgCost + (c.price - c.avgCost) / 2, tick, 'up');
    if (half > be) out.push({ key: 'half', label: 'Giữ nửa phần lãi', hint: 'Giá quay đầu vẫn còn một nửa số lãi đang có', stop: half });
  }

  const since = c.bars.filter((b) => (b.date ?? b.time ?? '') >= c.openDate);
  if (a && since.length >= 2) {
    const high = Math.max(...since.map((b) => b.high));
    out.push({ key: 'trail', label: 'Bám theo đỉnh', hint: 'Cách đỉnh từ lúc mua 2 lần biên độ phiên: để lời chạy, chỉ bán khi giá gãy hẳn', stop: roundTo(high - 2 * a, tick, 'down') });
  }

  if (c.bars.length >= 10) {
    const low = Math.min(...c.bars.slice(-10).map((b) => b.low));
    out.push({ key: 'swing', label: 'Dưới đáy 10 phiên', hint: 'Thủng đáy gần nhất là xu hướng ngắn đã hỏng', stop: roundTo(low - tick, tick, 'down') });
  }

  if (c.stLine) out.push({ key: 'st', label: 'Theo SuperTrend ngày', hint: 'Thủng đường SuperTrend là hết xu hướng tăng', stop: roundTo(c.stLine, tick, 'down') });

  const seen = new Set<number>();
  return out
    .filter((o) => o.stop > 0 && o.stop < c.price && (c.stop === null || o.stop > c.stop + tick / 2))
    .filter((o) => (seen.has(o.stop) ? false : (seen.add(o.stop), true)))
    .map((o) => ({ ...o, tight: a !== null && c.price - o.stop < a }))
    .sort((x, y) => x.stop - y.stop);
}

export interface StopCheck {
  /** Không cho lưu */
  error: string | null;
  /** Dời xuống thấp hơn mức cũ: phá kỷ luật, phải xác nhận */
  loosen: boolean;
}

export function checkNewStop(next: number | null, current: number | null, price: number): StopCheck {
  if (next === null || !(next > 0)) return { error: 'Nhập giá cắt lỗ mới.', loosen: false };
  if (next >= price) return { error: `Giá hiện tại đã ở dưới mức này: đặt vào là phải bán ngay. Muốn chốt thì ghi lệnh bán.`, loosen: false };
  if (current !== null && Math.abs(next - current) < 0.001) return { error: 'Bằng mức cắt lỗ đang đặt.', loosen: false };
  return { error: null, loosen: current !== null && next < current };
}

/** Các lần dời thuộc vòng đang giữ (từ ngày mở vòng) */
export const movesOf = (moves: StopMove[], symbol: string, from: string, to?: string | null) =>
  moves
    .filter((m) => m.symbol === symbol && m.date >= from && (!to || m.date <= to))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
