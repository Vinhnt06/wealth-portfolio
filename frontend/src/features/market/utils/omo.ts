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

export interface LiquidityRow extends OmoRow {
  /** Lãi liên ngân hàng qua đêm, %/năm */
  on?: number | null;
}

export interface LiquidityRegime extends OmoChange {
  /** Lãi qua đêm bình quân 5 phiên gần nhất và 5 phiên tính đến đầu kỳ */
  onNow: number;
  onPast: number;
  score: 1 | 0 | -1;
  /** EASING: bơm và lãi không tăng · STRESS: bơm nhưng lãi tăng (bơm để chữa thiếu tiền) ·
   *  TIGHTENING: hút và lãi tăng · SURPLUS: hút vì thừa tiền, lãi không tăng */
  kind: 'EASING' | 'STRESS' | 'TIGHTENING' | 'SURPLUS';
}

const ON_SESSIONS = 5;
/** Lãi qua đêm dao động mạnh từng phiên (0,6–7,4% trong 2 tháng cuối 2026), nên chỉ coi là tăng/giảm khi chênh từ 0,5 điểm */
const ON_BAND = 0.5;

/**
 * Thanh khoản theo cả lượng tiền NHNN bơm/hút qua OMO lẫn giá tiền trên liên ngân hàng.
 * Bơm ròng chỉ là "thuận" khi lãi qua đêm không tăng; bơm trong lúc lãi tăng là NHNN chữa thiếu hụt
 * (như cuối 11/2026: bơm ròng hơn 100 nghìn tỷ trong khi lãi qua đêm lên 7,4%), không phải nới lỏng.
 * Quy tắc theo định nghĩa, chưa kiểm chứng được với thị trường vì lịch sử theo ngày mới có vài tháng.
 */
export function liquidityRegime(rows: LiquidityRow[], windowDays: number, nowMs = Date.now()): LiquidityRegime | null {
  const c = omoChange(rows, windowDays, nowMs);
  if (!c) return null;
  const on = rows.filter((r): r is LiquidityRow & { on: number } => typeof r.on === 'number' && r.on > 0);
  const recent = on.filter((r) => r.date <= c.to).slice(-ON_SESSIONS);
  const before = on.filter((r) => r.date <= c.from).slice(-ON_SESSIONS);
  if (recent.length < 3 || before.length < 3) return null;
  const avg = (a: { on: number }[]) => Math.round((a.reduce((s, r) => s + r.on, 0) / a.length) * 100) / 100;
  const onNow = avg(recent);
  const onPast = avg(before);
  const rising = onNow - onPast >= ON_BAND;
  const kind = c.net > 0 ? (rising ? 'STRESS' : 'EASING') : rising ? 'TIGHTENING' : 'SURPLUS';
  const score = kind === 'EASING' ? 1 : kind === 'TIGHTENING' ? -1 : 0;
  return { ...c, onNow, onPast, score, kind };
}
