/**
 * Cờ "đỉnh dòng tiền" / "vùng trũng" của từng ngành — module thuần.
 * Ngưỡng lấy theo phân vị lịch sử của chính ngành đó (trên 90% là đỉnh, dưới 10% là trũng), không dùng số cố định.
 */
export const FLOW_SECTORS = ['bds', 'nh', 'ck', 'thep', 'thuc_pham', 'cong_nghiep', 'ban_le', 'dau_khi', 'cntt', 'hoa_chat', 'vin'] as const;
export type FlowSectorKey = (typeof FLOW_SECTORS)[number];

/** Mã trụ dùng để đo thanh khoản của từng ngành */
export const FLOW_SECTOR_SYMBOLS = {
  bds: new Set(['VHM', 'NVL', 'PDR', 'DIG', 'DXG', 'CEO', 'KDH', 'NLG', 'TCH', 'KBC', 'IDC', 'SZC', 'BCM', 'HDG', 'NTL']),
  nh: new Set(['VCB', 'BID', 'CTG', 'TCB', 'MBB', 'ACB', 'VPB', 'HDB', 'STB', 'LPB', 'SHB', 'TPB', 'VIB', 'MSB', 'OCB', 'SSB', 'EIB', 'NAB', 'ABB', 'BAB', 'BVB']),
  ck: new Set(['SSI', 'VND', 'VCI', 'HCM', 'SHS', 'MBS', 'FTS', 'BSI', 'CTS', 'VIX', 'AGR', 'ORS', 'TVS', 'PHS']),
  thep: new Set(['HPG', 'HSG', 'NKG', 'VGS', 'TLH', 'SMC', 'TVN']),
  thuc_pham: new Set(['VNM', 'MSN', 'SAB', 'DBC', 'HAG', 'BAF', 'VHC', 'ANV', 'PAN']),
  cong_nghiep: new Set(['VCG', 'HHV', 'CII', 'CTD', 'FCN', 'LCG', 'GEX', 'GMD', 'HAH']),
  ban_le: new Set(['MWG', 'FRT', 'DGW', 'PET', 'PNJ']),
  dau_khi: new Set(['GAS', 'PLX', 'BSR', 'PVD', 'PVS', 'PVT']),
  cntt: new Set(['FPT', 'CMG', 'ELC', 'CTR']),
  hoa_chat: new Set(['DGC', 'DCM', 'DPM', 'GVR', 'CSV', 'LAS', 'BFC']),
  vin: new Set(['VIC', 'VHM', 'VRE']),
} satisfies Record<FlowSectorKey, Set<string>>;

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
