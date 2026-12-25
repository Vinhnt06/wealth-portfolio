/** Dòng định giá gọn cho trang Tổng quan, trả về từ /api/market/valuation. */
import type { Num } from './types';

export interface ValuationRow {
  symbol: string;
  name: string;
  sector: string;
  pe: Num;
  sectorPe: Num;
  pb: Num;
  sectorPb: Num;
  peg: Num;
  /** LNST 4 quý gần nhất so với 4 quý liền trước, % */
  growth: Num;
  verdict: 'CHEAP' | 'FAIR' | 'EXPENSIVE' | 'UNKNOWN';
  /** Kỳ báo cáo gần nhất: "Q3/2026" */
  period: string;
}
