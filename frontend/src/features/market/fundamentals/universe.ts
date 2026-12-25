/**
 * Báo cáo tài chính rút gọn của mọi mã đang niêm yết, lịch chạy tối cập nhật (scripts/cron_sync_fundamentals.mjs).
 * Chỉ dùng phía server: file khoảng 1 MB.
 */
import universe from '../data/fundamentalsUniverse.json';
import type { QuarterRec } from '../utils/fundamentalsEngine';
import { factsOf } from './facts';
import type { IndustryTree } from './industries';
import type { CompactCompany, Num } from './types';

export const COMPANIES = universe.companies as unknown as CompactCompany[];
export const INDUSTRIES = universe.industries as IndustryTree;
export const UNIVERSE_DATE = universe.updated;
const BY_SYMBOL = new Map(COMPANIES.map((c) => [c.s, c]));
export const companyOf = (symbol: string) => BY_SYMBOL.get(symbol);

export interface PriceFacts {
  pe: Num;
  /** LNST 4 quý gần nhất so với 4 quý liền trước, % */
  epsGrowthYoY: Num;
  /** Đồng/cổ phiếu, cộng 4 quý gần nhất */
  epsTTM: Num;
  /** Cổ tức tiền mặt đã trả trong 4 quý so với thị giá, % */
  dividendYield: Num;
}
const round = (v: Num, d: number): Num => (v === null ? null : Number(v.toFixed(d)));

/** Các tỷ số theo giá (đồng), cùng cách tính với tab Phân tích cơ bản */
export function priceFacts(symbol: string, price: Num): PriceFacts {
  const c = BY_SYMBOL.get(symbol);
  if (!c) return { pe: null, epsGrowthYoY: null, epsTTM: null, dividendYield: null };
  const f = factsOf(c, price && price > 0 ? price : null);
  return { pe: round(f.pe, 2), epsGrowthYoY: round(f.npG, 1), epsTTM: round(f.eps, 0), dividendYield: round(f.divYield, 1) };
}

/** 8 quý gần nhất của một mã, cũ → mới, tỷ đồng; bỏ quý thiếu báo cáo */
export function quartersOf(c: CompactCompany | undefined): QuarterRec[] {
  if (!c?.qe || !c.qn) return [];
  const end = Number(c.qe.slice(0, 4)) * 4 + Number(c.qe.slice(5)) - 1;
  return c.qn.flatMap((np, i) => {
    const at = end - (c.qn!.length - 1 - i);
    const quarter = (at % 4) + 1;
    const year = Math.floor(at / 4);
    return np === null ? [] : [{ quarter, year, periodLabel: `Q${quarter}/${year}`, revenue: c.qr?.[i] ?? 0, netProfit: np }];
  });
}
