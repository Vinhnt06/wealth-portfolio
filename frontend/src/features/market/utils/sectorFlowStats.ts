/**
 * Cờ "đỉnh dòng tiền" / "vùng trũng" của từng ngành — module thuần.
 * Ngưỡng lấy theo phân vị lịch sử của chính ngành đó (trên 90% là đỉnh, dưới 10% là trũng), không dùng số cố định.
 */
export const FLOW_SECTORS = ['bds', 'nh', 'ck', 'thep', 'thuc_pham', 'cong_nghiep', 'ban_le', 'dau_khi', 'cntt', 'hoa_chat', 'vin'] as const;
export type FlowSectorKey = (typeof FLOW_SECTORS)[number];

export const CLIMAX_PERCENTILE = 90;
export const TROUGH_PERCENTILE = 10;
/** Cần đủ số phiên thì phân vị mới có nghĩa */
const MIN_SESSIONS = 60;

interface Item {
  ratioPct: number;
  isClimax: boolean;
  isTrough: boolean;
}
type Session = { date: string } & Partial<Record<FlowSectorKey, Item>>;

export function percentile(values: number[], p: number): number {
  const a = [...values].sort((x, y) => x - y);
  if (a.length === 0) return NaN;
  const pos = ((a.length - 1) * p) / 100;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

export type FlowThresholds = Partial<Record<FlowSectorKey, { climax: number; trough: number }>>;

export function flowThresholds(history: Session[]): FlowThresholds {
  const out: FlowThresholds = {};
  for (const key of FLOW_SECTORS) {
    const ratios = history.map((s) => s[key]?.ratioPct).filter((v): v is number => typeof v === 'number' && v > 0);
    if (ratios.length >= MIN_SESSIONS) {
      out[key] = { climax: +percentile(ratios, CLIMAX_PERCENTILE).toFixed(2), trough: +percentile(ratios, TROUGH_PERCENTILE).toFixed(2) };
    }
  }
  return out;
}

/** Gắn cờ cho mọi phiên (sửa tại chỗ) và trả về ngưỡng đã dùng */
export function applyFlowFlags(history: Session[]): FlowThresholds {
  const th = flowThresholds(history);
  for (const s of history) {
    for (const key of FLOW_SECTORS) {
      const item = s[key];
      const t = th[key];
      if (!item) continue;
      item.isClimax = !!t && item.ratioPct >= t.climax;
      item.isTrough = !!t && item.ratioPct <= t.trough;
    }
  }
  return th;
}
