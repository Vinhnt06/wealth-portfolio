/**
 * "6 biến số & giải ngân 3 bước" — khung của VPBankS Research (10/12/2026), thay ngưỡng cố định bằng số đo của app.
 *
 * Kiểm chứng 16/12/2026 (VN-Index 12/2014–12/2026, lợi suất sau 60 phiên, nền +3,0%; các phiên chồng lấn nhau):
 *  - Thanh khoản TB 20 phiên / trung vị 250 phiên: dưới 0,8 → −0,8%; 0,8–1,2 → +2,1%; từ 1,2 → +5,3%.
 *    Cùng chiều ở cả 2014–2022 và 2023–2026. Không dùng mốc 10.000/15.000 tỷ của khung gốc vì quy mô thị trường đổi theo năm.
 *  - Khối ngoại 20 phiên (từ 2018): mua ròng +1,0%, bán mạnh +5,9% → KHÔNG dự báo được, chỉ để tham khảo.
 *  - Vượt đỉnh 60 phiên: +5,6%. Đủ cả ba điều kiện bước 3: +5,6% nhưng chỉ 56 phiên, 2018–2022 thắng 39% → mẫu yếu.
 *  - Tỷ giá, Fed, lợi nhuận: chưa kiểm chứng.
 * Cổng "Khi nào được mua mới" (utils/buyTiming.ts) được ưu tiên: cổng chưa mở thì không bước nào được mở.
 */
import type { TimingVerdict, Valuation, YieldTrend } from './buyTiming';

export type Light = 'GREEN' | 'AMBER' | 'RED' | null;
export type FactorKey = 'rates' | 'earnings' | 'liquidity' | 'fx' | 'catalyst' | 'price';

export interface Factor {
  key: FactorKey;
  label: string;
  light: Light;
  value: string;
}

export interface MarketTape {
  date: string;
  close: number;
  /** Đỉnh đóng cửa 60 phiên trước đó */
  high60: number;
  /** Thanh khoản TB 20 phiên, tỷ đồng (HOSE) */
  avg20: number;
  /** avg20 / trung vị 250 phiên */
  ratio: number;
}

export interface SixFactorInputs {
  verdict: TimingVerdict;
  marketOpen: boolean | null;
  capital: YieldTrend | null;
  valuation: Valuation | null;
  earnings: { direction: 'UP' | 'DOWN' | 'UNCLEAR'; latestPeriod: string | null; pct: number | null } | null;
  tape: MarketTape | null;
  /** Khối ngoại mua/bán ròng 20 phiên, tỷ đồng (HOSE) */
  foreign20: number | null;
  /** % thay đổi USD/VND 1 tháng và DXY 3 tháng */
  usdVnd1M: number | null;
  dxy3M: number | null;
  /** Thay đổi lãi suất Fed trong 6 tháng, điểm % */
  fed6M: number | null;
}

export type StepStatus = 'OPEN' | 'WAIT' | 'UNKNOWN';
export interface Step {
  pct: number;
  title: string;
  status: StepStatus;
  /** Điều còn thiếu */
  missing: string[];
}

const DRY = 0.8;
const RICH = 1.2;
const f = (v: number, d = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });
const s = (v: number, d = 1) => `${v > 0 ? '+' : ''}${f(v, d)}`;

const median = (a: number[]) => {
  const b = [...a].sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
};

/** `rows` tăng dần theo ngày, chỉ gồm phiên đã đóng cửa; value = tỷ đồng */
export function marketTape(rows: { date: string; close: number; value: number }[]): MarketTape | null {
  if (rows.length < 250) return null;
  const avg20 = rows.slice(-20).reduce((t, r) => t + r.value, 0) / 20;
  const mid = median(rows.slice(-250).map((r) => r.value));
  if (!(mid > 0)) return null;
  const last = rows[rows.length - 1];
  return { date: last.date, close: last.close, high60: Math.max(...rows.slice(-61, -1).map((r) => r.close)), avg20, ratio: avg20 / mid };
}

const fxBad = (i: SixFactorInputs): boolean | null =>
  i.usdVnd1M === null || i.dxy3M === null ? null : i.usdVnd1M >= 1 || i.dxy3M >= 3;

export function sixFactors(i: SixFactorInputs): Factor[] {
  const c = i.capital;
  const e = i.earnings;
  const t = i.tape;
  const fx = fxBad(i);
  const bad = Number(fx === true) + Number(i.foreign20 !== null && i.foreign20 < 0);
  return [
    {
      key: 'rates',
      label: 'Lãi suất',
      light: c ? (c.trend === 'FALLING' ? 'GREEN' : c.trend === 'RISING' ? 'RED' : 'AMBER') : null,
      value: c ? `TPCP 10N ${f(c.value, 2)}%, ${c.trend === 'FALLING' ? 'đang giảm' : c.trend === 'RISING' ? 'đang tăng' : 'đi ngang'}` : 'Chưa có số',
    },
    {
      key: 'earnings',
      label: 'Lợi nhuận',
      light: e && e.pct !== null ? (e.direction === 'UP' ? 'GREEN' : e.direction === 'DOWN' ? 'RED' : 'AMBER') : null,
      value: e && e.pct !== null ? `LNST 12 tháng ${s(e.pct)}% so với quý trước (${e.latestPeriod})` : 'Chưa có số',
    },
    {
      key: 'liquidity',
      label: 'Dòng tiền',
      light: t ? (t.ratio >= RICH ? 'GREEN' : t.ratio < DRY ? 'RED' : 'AMBER') : null,
      value: t ? `${f(t.avg20, 0)} tỷ/phiên, bằng ${f(t.ratio * 100, 0)}% mức thường` : 'Chưa có số',
    },
    {
      key: 'fx',
      label: 'Tỷ giá, vốn ngoại',
      light: fx === null || i.foreign20 === null ? null : bad === 2 ? 'RED' : bad === 1 ? 'AMBER' : 'GREEN',
      value:
        [
          i.usdVnd1M === null ? '' : `USD/VND ${s(i.usdVnd1M)}%`,
          i.foreign20 === null ? '' : `ngoại ${i.foreign20 < 0 ? 'bán' : 'mua'} ròng ${f(Math.abs(i.foreign20), 0)} tỷ/20 phiên`,
        ]
          .filter(Boolean)
          .join(', ') || 'Chưa có số',
    },
    {
      key: 'catalyst',
      label: 'Chất xúc tác (Fed)',
      light: i.fed6M === null ? null : i.fed6M < 0 ? 'GREEN' : i.fed6M > 0 ? 'RED' : 'AMBER',
      value: i.fed6M === null ? 'Chưa có số' : i.fed6M === 0 ? 'Fed giữ nguyên 6 tháng' : `Fed ${i.fed6M > 0 ? 'tăng' : 'giảm'} ${f(Math.abs(i.fed6M), 2)} điểm/6 tháng`,
    },
    {
      key: 'price',
      label: 'Tín hiệu giá',
      light: i.marketOpen === false ? 'RED' : i.marketOpen === null || !t ? null : t.close > t.high60 ? 'GREEN' : 'AMBER',
      value: t ? `VN-Index ${f(t.close, 0)}, đỉnh 60 phiên ${f(t.high60, 0)}` : 'Chưa có số',
    },
  ];
}

/** Ba bước mở lần lượt: bước sau chỉ mở khi bước trước đã mở */
export function deploymentSteps(i: SixFactorInputs): Step[] {
  const v = i.valuation;
  const cheap = v && v.overBond !== null && v.typicalOverBond !== null ? v.overBond >= v.typicalOverBond : null;
  const fx = fxBad(i);
  const t = i.tape;
  const plan: { pct: number; title: string; checks: [boolean | null, string][] }[] = [
    {
      pct: 30,
      title: 'Định giá rẻ',
      checks: [
        [cheap, 'định giá rẻ'],
        [i.verdict === 'UNKNOWN' ? null : i.verdict === 'OK', 'cổng mua mới mở'],
      ],
    },
    {
      pct: 30,
      title: 'Lãi suất qua đỉnh',
      checks: [
        [i.capital ? i.capital.trend !== 'RISING' : null, 'lợi suất TPCP ngừng tăng'],
        [i.fed6M === null ? null : i.fed6M <= 0, 'Fed ngừng tăng'],
        [fx === null ? null : !fx, 'tỷ giá ổn định'],
      ],
    },
    {
      pct: 40,
      title: 'Xu hướng xác nhận',
      checks: [
        [t ? t.close > t.high60 : null, 'VN-Index vượt đỉnh 60 phiên'],
        [t ? t.ratio >= 1 : null, 'thanh khoản trên mức thường'],
        [i.foreign20 === null ? null : i.foreign20 >= 0, 'khối ngoại mua ròng'],
      ],
    },
  ];
  let prevOpen = true;
  return plan.map(({ pct, title, checks }) => {
    const missing = checks.filter(([ok]) => ok === false).map(([, name]) => name);
    const unknown = checks.some(([ok]) => ok === null);
    if (!missing.length && !unknown && !prevOpen) missing.push('bước trước mở');
    const status: StepStatus = missing.length ? 'WAIT' : unknown ? 'UNKNOWN' : 'OPEN';
    prevOpen = status === 'OPEN';
    return { pct, title, status, missing };
  });
}
