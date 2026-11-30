/**
 * Bơm/hút ròng OMO trong một khoảng = thay đổi DƯ NỢ OMO giữa hai ngày.
 * Không cộng số bơm ròng từng ngày: lịch sử ghi hằng ngày có ngày bị thiếu nên tổng sẽ sai
 * (30/11/2026: cộng 20 dòng ra 37.512 tỷ trong khi dư nợ cùng khoảng chỉ tăng 23.360 tỷ).
 */
export interface OmoRow {
  date: string;
  omoOutstanding?: number | null;
}

export interface OmoChange {
  /** Tỷ đồng; dương = bơm ròng */
  net: number;
  from: string;
  to: string;
}

const DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** Mốc đầu kỳ được lệch tối đa, và số cuối kỳ được cũ tối đa */
const TOLERANCE_DAYS = 10;

/** `rows` tăng dần theo ngày. null nếu thiếu mốc đầu kỳ gần đúng hoặc số mới nhất đã cũ. */
export function omoChange(rows: OmoRow[], windowDays: number, nowMs = Date.now()): OmoChange | null {
  const known = rows.filter((r) => typeof r.omoOutstanding === 'number');
  const last = known[known.length - 1];
  if (!last || nowMs - at(last.date) > TOLERANCE_DAYS * DAY) return null;
  const cutoff = at(last.date) - windowDays * DAY;
  const past = [...known].reverse().find((r) => at(r.date) <= cutoff);
  if (!past || cutoff - at(past.date) > TOLERANCE_DAYS * DAY) return null;
  return { net: (last.omoOutstanding as number) - (past.omoOutstanding as number), from: past.date, to: last.date };
}
