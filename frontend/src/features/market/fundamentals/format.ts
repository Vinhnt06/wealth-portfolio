/** Định dạng số kiểu Việt Nam cho mục Phân tích cơ bản */
import type { Num } from './types';
import type { Unit } from './scoring';

export const DASH = '—';
const vi = (v: number, d: number) => v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });

export const fmt = (v: Num | undefined, d = 1): string => (v == null || !Number.isFinite(v) ? DASH : vi(v, d));
export const fmtPct = (v: Num | undefined, d = 1): string => (v == null || !Number.isFinite(v) ? DASH : `${vi(v, d)}%`);
export const fmtSigned = (v: Num | undefined, d = 1): string => (v == null || !Number.isFinite(v) ? DASH : `${v > 0 ? '+' : v < 0 ? '−' : ''}${vi(Math.abs(v), d)}%`);
export const fmtX = (v: Num | undefined, d = 1): string => (v == null || !Number.isFinite(v) ? DASH : `${vi(v, d)}x`);
/** Đồng */
export const fmtDong = (v: Num | undefined): string => (v == null || !Number.isFinite(v) ? DASH : vi(Math.round(v), 0));

/** Số tỷ đồng gọn: 21,6 · 726 · 8.511 · 2.682 nghìn tỷ */
export function fmtTy(v: Num | undefined, unit = false): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  const a = Math.abs(v);
  if (a >= 100_000) return `${vi(v / 1000, 0)}${unit ? ' nghìn tỷ' : 'K'}`;
  return `${vi(v, a >= 100 ? 0 : a >= 10 ? 1 : 2)}${unit ? ' tỷ' : ''}`;
}

export function fmtUnit(v: Num | undefined, unit: Unit): string {
  if (unit === '%') return fmtPct(v);
  if (unit === 'x') return fmtX(v, 2);
  if (unit === 'ty') return fmtTy(v, true);
  if (unit === 'ky') return v == null ? DASH : `${v}/5 kỳ lãi`;
  return fmt(v);
}

export const periodLabel = (p: { y: number; q: number }): string => (p.q > 0 ? `Q${p.q}/${String(p.y).slice(2)}` : p.q === 0 ? `${p.y}` : '4 quý');
