/**
 * Lọc nhật ký theo năm hoặc quý — module thuần.
 * Kỳ null = tất cả.
 */
import { rebase, type DayPoint } from './performance';

export interface Period {
  year: number;
  /** null = cả năm */
  quarter: number | null;
}

export interface Bounds {
  from: string;
  to: string;
}

export function periodBounds(p: Period | null): Bounds | null {
  if (!p) return null;
  const start = p.quarter ? (p.quarter - 1) * 3 + 1 : 1;
  const end = p.quarter ? p.quarter * 3 : 12;
  const mm = (m: number) => String(m).padStart(2, '0');
  return { from: `${p.year}-${mm(start)}-01`, to: `${p.year}-${mm(end)}-${end === 6 || end === 9 ? 30 : 31}` };
}

export const periodLabel = (p: Period | null) => (!p ? 'Tất cả' : p.quarter ? `Quý ${p.quarter}/${p.year}` : `Năm ${p.year}`);

export const within = (date: string, b: Bounds | null) => !b || (date >= b.from && date <= b.to);

/** Các năm và quý có dữ liệu: từ lệnh đầu tiên đến hôm nay, mới nhất trước */
export function periodOptions(firstDate: string | null, today: string): { year: number; quarters: number[] }[] {
  if (!firstDate) return [];
  const quarterOf = (d: string) => Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1;
  const first = Number(firstDate.slice(0, 4));
  const last = Number(today.slice(0, 4));
  const out: { year: number; quarters: number[] }[] = [];
  for (let year = last; year >= first; year--) {
    const lo = year === first ? quarterOf(firstDate) : 1;
    const hi = year === last ? quarterOf(today) : 4;
    out.push({ year, quarters: Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i) });
  }
  return out;
}

/** Đường hiệu suất trong kỳ, tính lại mốc 0% từ đầu kỳ */
export function slicePoints(points: DayPoint[], b: Bounds | null): DayPoint[] {
  return b ? rebase(points, b.from).filter((p) => p.date <= b.to) : points;
}
