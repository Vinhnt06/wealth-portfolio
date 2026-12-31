/**
 * Vòng xoay RRG tuần và thanh khoản của nhóm ngành, tra theo từng mã.
 *
 * CHỈ ĐỂ THAM KHẢO, không phải điều kiện mua. Kiểm chứng 31/12/2026: lợi suất 60 phiên trừ trung bình mọi mã cùng ngày
 * (174 mã, 56.000 mẫu, 2016–2026, không nhìn trước; khoảng 95% lấy mẫu lại theo tháng):
 *  - Hạng ngành 3 tháng: nhóm yếu −0,96 [−1,6; −0,3]; nhóm giữa +0,89; nhóm mạnh −0,21 [−1,0; +0,6].
 *    Tránh ngành yếu thì có ích, đuổi theo ngành mạnh thì không.
 *  - RRG tuần "Dẫn dắt" +1,35 [+0,5; +2,5] nhưng từ 2024 còn −0,1; ba góc còn lại không khác 0. Chỉ phủ 81 mã.
 *  - Tỷ trọng thanh khoản 5 phiên so với 60 phiên: hút hơn −0,11, hút kém −0,16, không phân biệt được.
 */
import { getQuadrant, RRG_SECTOR_CONFIGS, type RRGQuadrant } from './rrgCalculator';
import { FLOW_SECTORS, FLOW_SECTOR_SYMBOLS, type FlowSectorKey } from './sectorFlowStats';

export interface SectorContext {
  /** Theo id nhóm của RRG_SECTOR_CONFIGS */
  rrg: Partial<Record<string, RRGQuadrant>>;
  /** Tỷ trọng thanh khoản 5 phiên / 60 phiên */
  flow: Partial<Record<FlowSectorKey, number>>;
}

export interface SymbolSectorContext {
  group: string | null;
  quadrant: RRGQuadrant | null;
  flowRatio: number | null;
}

const FLOW_SHORT = 5;
const FLOW_LONG = 60;

type FlowSession = { date: string } & Partial<Record<FlowSectorKey, { ratioPct: number }>>;

export function flowRatios(history: FlowSession[]): SectorContext['flow'] {
  const rows = [...history].sort((a, b) => b.date.localeCompare(a.date)).slice(0, FLOW_LONG);
  const out: SectorContext['flow'] = {};
  if (rows.length < FLOW_LONG) return out;
  const avg = (key: FlowSectorKey, n: number) => rows.slice(0, n).reduce((t, r) => t + (r[key]?.ratioPct ?? NaN), 0) / n;
  for (const key of FLOW_SECTORS) {
    const r = avg(key, FLOW_SHORT) / avg(key, FLOW_LONG);
    if (Number.isFinite(r)) out[key] = Math.round(r * 100) / 100;
  }
  return out;
}

export function rrgQuadrants(sectors: { id: string; currentPoint: { rsRatio: number; rsMomentum: number } }[]): SectorContext['rrg'] {
  return Object.fromEntries(sectors.map((s) => [s.id, getQuadrant(s.currentPoint.rsRatio, s.currentPoint.rsMomentum)]));
}

export function sectorContextOf(symbol: string, ctx: SectorContext): SymbolSectorContext {
  const g = RRG_SECTOR_CONFIGS.find((x) => x.symbols.includes(symbol));
  const key = FLOW_SECTORS.find((k) => FLOW_SECTOR_SYMBOLS[k].has(symbol));
  return { group: g?.shortName ?? null, quadrant: (g && ctx.rrg[g.id]) ?? null, flowRatio: (key && ctx.flow[key]) ?? null };
}
