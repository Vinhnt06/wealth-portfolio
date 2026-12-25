/**
 * Chấm điểm sức khoẻ doanh nghiệp, thang 0–100, gồm 6 nhóm như 6 trục của hồ sơ sức mạnh.
 * Điểm nói về chất lượng doanh nghiệp và mức giá so với ngành, KHÔNG dự báo giá cổ phiếu.
 * Chỉ tiêu thiếu số liệu thì bỏ ra và chia lại trọng số trong nhóm, không cho điểm đoán.
 */
import { mean, type Facts, type PeerStats, type StandingId } from './facts';
import type { CompanyKind, Num } from './types';
import type { Valuation } from './valuation';

export type GroupId = 'industry' | 'scale' | 'liquidity' | 'profit' | 'capital' | 'value';
export type Unit = '%' | 'x' | 'ty' | 'top' | 'ky';

export interface Criterion {
  id: string;
  group: GroupId;
  label: string;
  unit: Unit;
  now: Num;
  peerNow: Num;
  avg5: Num;
  peerAvg5: Num;
  /** Mốc để đạt điểm cao */
  goal: string;
  /** 0–10 */
  score: number;
  /** Điểm phần trăm trong tổng 100 */
  weight: number;
}
export interface GroupScore {
  id: GroupId;
  label: string;
  score: number;
  weight: number;
}
export type Grade = 'A' | 'B' | 'C' | 'D' | 'E';
export interface Scorecard {
  total: number;
  /** Điểm chỉ tính chất lượng doanh nghiệp, bỏ nhóm định giá */
  quality: number;
  grade: Grade;
  groups: GroupScore[];
  criteria: Criterion[];
}
/** Vị trí của mã so với các mã khác, phân vị 0–100 (100 = lớn nhất) */
export interface SizeRanks {
  revInSector: Num;
  taInSector: Num;
  mcapInMarket: Num;
}

export const GRADES: { grade: Grade; from: number; label: string }[] = [
  { grade: 'A', from: 70, label: 'Rất mạnh' },
  { grade: 'B', from: 60, label: 'Khá mạnh' },
  { grade: 'C', from: 50, label: 'Trung bình' },
  { grade: 'D', from: 40, label: 'Yếu' },
  { grade: 'E', from: 0, label: 'Rất yếu' },
];
export const gradeOf = (total: number) => GRADES.find((g) => total >= g.from) ?? GRADES[GRADES.length - 1];

const GROUP_WEIGHT: Record<GroupId, number> = { industry: 10, scale: 10, liquidity: 12, profit: 33, capital: 15, value: 20 };
const groupLabel = (id: GroupId, kind: CompanyKind): string =>
  ({
    industry: 'Ngành',
    scale: 'Quy mô',
    liquidity: kind === 'NH' ? 'Nguồn vốn huy động' : 'Khả năng thanh toán',
    profit: 'Hiệu quả & tăng trưởng',
    capital: kind === 'NH' ? 'Vốn & chất lượng nợ' : 'Cơ cấu vốn',
    value: 'Định giá',
  })[id];

type Curve = [number, number][];
/** Nội suy tuyến tính giữa các mốc [giá trị, điểm] xếp theo giá trị tăng dần */
export function onCurve(v: number, curve: Curve): number {
  if (v <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (v <= x1) {
      const [x0, y0] = curve[i - 1];
      return y0 + ((v - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return curve[curve.length - 1][1];
}
const CHEAPNESS: Curve = [[0.4, 10], [0.7, 8.5], [1, 6], [1.4, 3], [2, 0]];
const ABOVE_PEER: Curve = [[0, 0], [0.5, 3], [1, 5.5], [1.5, 8.5], [2, 10]];
const PERCENTILE: Curve = [[0, 0], [100, 10]];

export function scoreCompany(f: Facts, peers: PeerStats, ranks: SizeRanks, v: Valuation): Scorecard {
  const { c } = f;
  const bank = c.k === 'NH';
  const m = peers.med;
  const rows: (Omit<Criterion, 'weight'> & { w: number })[] = [];
  type Extra = { peer?: Num; avg5?: Num; peerAvg5?: Num; w?: number };
  const put = (group: GroupId, id: string, label: string, unit: Unit, now: Num, goal: string, score: Num, x: Extra = {}) => {
    if (score === null || !Number.isFinite(score)) return;
    rows.push({ group, id, label, unit, now, goal, score: Math.min(10, Math.max(0, score)), peerNow: x.peer ?? null, avg5: x.avg5 ?? null, peerAvg5: x.peerAvg5 ?? null, w: x.w ?? 1 });
  };
  const curve = (value: Num, k: Curve): Num => (value === null ? null : onCurve(value, k));
  /** Trộn 60% hiện tại + 40% bình quân 5 kỳ để một kỳ đột biến không quyết định cả điểm */
  const blend = (now: Num, avg: Num, k: Curve): Num => (now === null ? null : avg === null ? onCurve(now, k) : 0.6 * onCurve(now, k) + 0.4 * onCurve(avg, k));
  const versus = (now: Num, peer: Num): Num => (now === null || peer === null || peer <= 0 ? null : onCurve(now / peer, ABOVE_PEER));

  // 1. Ngành: nửa điểm theo mức tuyệt đối, nửa điểm theo thứ hạng giữa các ngành
  const industry = (id: StandingId, label: string, goal: string, k: Curve) => {
    const x = peers.standing[id];
    const abs = curve(x.now, k);
    put('industry', `ind-${id}`, label, '%', x.now, goal, abs === null || x.rank === null ? abs : 0.5 * abs + 0.5 * onCurve(x.rank, PERCENTILE), { peer: x.market });
  };
  industry('revG', 'Doanh thu của ngành tăng', '≥ 25% và dẫn đầu các ngành', [[-10, 0], [0, 3], [10, 6], [25, 10]]);
  industry('npG', 'Lợi nhuận của ngành tăng', '≥ 40% và dẫn đầu các ngành', [[-20, 0], [0, 3], [15, 6], [40, 10]]);
  industry('roe', 'ROE toàn ngành', '≥ 22% và dẫn đầu các ngành', [[0, 0], [8, 3], [14, 6], [22, 10]]);
  industry('upShare', 'Số doanh nghiệp tăng lợi nhuận', '≥ 85% và dẫn đầu các ngành', [[25, 0], [55, 4], [70, 7], [85, 10]]);

  // 2. Quy mô
  const share = c.rev[4] !== null && peers.total.rev ? (c.rev[4] / peers.total.rev) * 100 : null;
  put('scale', 'revRank', 'Doanh thu', 'ty', c.rev[4], 'nhóm lớn nhất ngành', curve(ranks.revInSector, PERCENTILE), { peer: m.rev, avg5: mean(c.rev) });
  put('scale', 'taRank', 'Tổng tài sản', 'ty', c.ta[4], 'nhóm lớn nhất ngành', curve(ranks.taInSector, PERCENTILE), { peer: m.ta, avg5: mean(c.ta) });
  put('scale', 'mcap', 'Vốn hoá', 'ty', f.mcap, 'nhóm lớn nhất thị trường', curve(ranks.mcapInMarket, PERCENTILE), { peer: m.mcap });
  put('scale', 'share', 'Thị phần doanh thu trong ngành', '%', share, '≥ 15%', curve(share, [[0, 0], [1, 3], [5, 6], [15, 10]]));

  // 3. Khả năng thanh toán (ngân hàng: nguồn vốn huy động)
  if (bank) {
    put('liquidity', 'ldr', 'Cho vay / tiền gửi', '%', c.b?.ldr ?? null, '≤ 85%', curve(c.b?.ldr ?? null, [[80, 10], [90, 8], [105, 5], [125, 0]]), { peer: m.ldr });
    put('liquidity', 'dep', 'Tiền gửi khách hàng / tổng tài sản', '%', c.b?.dep ?? null, '≥ 72%', curve(c.b?.dep ?? null, [[40, 0], [55, 4], [64, 7], [72, 10]]), { peer: m.dep });
  } else {
    const cur5 = mean(c.cur);
    put('liquidity', 'cur', 'Thanh toán hiện hành', 'x', c.cur[4], '≥ 4 lần', blend(c.cur[4], cur5, [[0.5, 0], [1, 3], [1.5, 5.5], [2.5, 8], [4, 10]]), { peer: m.cur, avg5: cur5, peerAvg5: peers.avg5.cur });
    put('liquidity', 'qk', 'Thanh toán nhanh', 'x', c.qk, '≥ 3 lần', curve(c.qk, [[0.2, 0], [0.7, 3.5], [1.2, 6], [2, 8], [3, 10]]), { peer: m.qk });
    put('liquidity', 'cr', 'Tiền / nợ ngắn hạn', 'x', c.cr, '≥ 2 lần', curve(c.cr, [[0, 0], [0.2, 3.5], [0.5, 6], [1, 8], [2, 10]]), { peer: m.cr });
    if (c.k !== 'CK') {
      const np3 = c.np.slice(2).reduce<number>((s, x) => s + (x ?? 0), 0);
      const s = f.cfoNp !== null ? onCurve(f.cfoNp, [[-0.5, 0], [0, 1.5], [0.7, 4.5], [1, 6.5], [1.8, 10]]) : np3 <= 0 && c.cfo[4] !== null ? (c.cfo[4] > 0 ? 4 : 0) : null;
      put('liquidity', 'cfoNp', 'Tiền thật thu về / lợi nhuận', 'x', f.cfoNp, '≥ 1,8 lần', s, { peer: m.cfoNp, w: 1.4 });
    }
  }

  // 4. Hiệu quả & tăng trưởng
  const roe5 = mean(f.roe);
  const roa5 = mean(f.roa);
  put('profit', 'roe', 'ROE', '%', f.roe[4], '≥ 25%', blend(f.roe[4], roe5, [[0, 0], [8, 3.5], [12, 5.5], [15, 7], [20, 9], [25, 10]]), { peer: m.roe, avg5: roe5, peerAvg5: peers.avg5.roe, w: 2.4 });
  if (bank) {
    put('profit', 'roa', 'ROA', '%', f.roa[4], '≥ 2%', blend(f.roa[4], roa5, [[0, 0], [0.6, 4], [1.2, 7], [2, 10]]), { peer: m.roa, avg5: roa5, peerAvg5: peers.avg5.roa });
    put('profit', 'nim', 'Biên lãi thuần (NIM)', '%', c.b?.nim ?? null, '≥ 4%', curve(c.b?.nim ?? null, [[1.2, 0], [2.4, 4], [3.2, 7], [4.2, 10]]), { peer: m.nim });
    put('profit', 'cir', 'Chi phí / thu nhập (CIR)', '%', c.b?.cir ?? null, '≤ 30%', curve(c.b?.cir ?? null, [[28, 10], [36, 7], [48, 4], [65, 0]]), { peer: m.cir });
  } else {
    put('profit', 'roa', 'ROA', '%', f.roa[4], '≥ 14%', blend(f.roa[4], roa5, [[0, 0], [3, 3.5], [6, 6], [10, 8.5], [14, 10]]), { peer: m.roa, avg5: roa5, peerAvg5: peers.avg5.roa });
    const gm5 = mean(f.gm);
    const nm5 = mean(f.nm);
    const vs = (now: Num, avg: Num, p: Num, pAvg: Num): Num => {
      const a = versus(now, p);
      const b = versus(avg, pAvg);
      return a === null ? null : b === null ? a : 0.6 * a + 0.4 * b;
    };
    put('profit', 'gm', c.k === 'BH' ? 'Biên lợi nhuận bảo hiểm' : 'Biên lợi nhuận gộp', '%', f.gm[4], 'gấp đôi ngành', vs(f.gm[4], gm5, m.gm, peers.avg5.gm), { peer: m.gm, avg5: gm5, peerAvg5: peers.avg5.gm });
    put('profit', 'nm', 'Biên lợi nhuận ròng', '%', f.nm[4], 'gấp đôi ngành', vs(f.nm[4], nm5, m.nm, peers.avg5.nm), { peer: m.nm, avg5: nm5, peerAvg5: peers.avg5.nm });
  }
  put('profit', 'revG', 'Tăng trưởng doanh thu 4 quý', '%', f.revG, '≥ 40%', curve(f.revG, [[-20, 0], [0, 3], [10, 5.5], [20, 7.5], [40, 10]]), { peer: m.revG, w: 1.2 });
  const [npNow, npBefore] = [c.np[4], c.np0];
  const turn = npNow !== null && npBefore !== null && npBefore <= 0 ? (npNow > 0 ? 6.5 : npNow > npBefore ? 2 : 0) : null;
  put('profit', 'npG', 'Tăng trưởng lợi nhuận 4 quý', '%', f.npG, '≥ 60%', turn ?? curve(f.npG, [[-30, 0], [0, 3], [15, 5.5], [30, 7.5], [60, 10]]), { peer: m.npG, w: 1.5 });
  const years = c.np.slice(0, 4).filter((x) => x !== null) as number[];
  const shrunk = years.length >= 3 && (years[0] <= 0 || years[years.length - 1] <= 0);
  put('profit', 'npCagr', 'Tăng trưởng lợi nhuận kép nhiều năm', '%', f.npCagr, '≥ 35%/năm', shrunk && years[years.length - 1] <= 0 ? 0 : curve(f.npCagr, [[-15, 0], [0, 3], [10, 5.5], [20, 8], [35, 10]]), { peer: m.npCagr, w: 1.2 });
  const all = c.np.filter((x) => x !== null) as number[];
  if (all.length >= 4) {
    const profitable = all.filter((x) => x > 0).length;
    const avg = all.reduce((s, x) => s + x, 0) / all.length;
    const sd = Math.sqrt(all.reduce((s, x) => s + (x - avg) ** 2, 0) / all.length);
    const wobble = avg > 0 ? sd / avg : 2;
    put('profit', 'stable', 'Độ ổn định lợi nhuận', 'ky', profitable, '5/5 kỳ có lãi, ít biến động', (profitable / all.length) * onCurve(wobble, [[0.1, 10], [0.3, 7], [0.6, 4.5], [1.2, 1]]), { w: 1.2 });
  }

  // 5. Cơ cấu vốn
  if (bank) {
    const eqTa = c.eq[4] !== null && c.ta[4] ? (c.eq[4] / c.ta[4]) * 100 : null;
    put('capital', 'eqTa', 'Vốn chủ / tổng tài sản', '%', eqTa, '≥ 11%', curve(eqTa, [[4, 0], [7, 4], [9, 7], [11.5, 10]]), { peer: m.eqAssets });
    put('capital', 'npl', 'Tỷ lệ nợ xấu', '%', c.b?.npl ?? null, '≤ 1%', curve(c.b?.npl ?? null, [[0.8, 10], [1.5, 7], [2.5, 3], [4, 0]]), { peer: m.npl, w: 1.5 });
    put('capital', 'llr', 'Dự phòng / nợ xấu', '%', c.b?.llr ?? null, '≥ 180%', curve(c.b?.llr ?? null, [[35, 0], [70, 4], [110, 7], [180, 10]]), { peer: m.llr });
  } else {
    const de5 = mean(f.de);
    const curveDe: Curve = c.k === 'BH' ? [[0.5, 10], [2, 7], [4, 3], [7, 0]] : c.k === 'CK' ? [[0.2, 10], [0.8, 7], [1.5, 5], [2.5, 2.5], [4, 0]] : [[0.15, 10], [0.5, 7.5], [1, 5.5], [2, 3], [4, 0]];
    const deScore = c.eq[4] !== null && c.eq[4] <= 0 ? 0 : blend(f.de[4], de5, curveDe);
    put('capital', 'de', 'Nợ phải trả / vốn chủ', 'x', f.de[4], c.k === 'BH' ? '≤ 0,5 lần' : '≤ 0,2 lần', deScore, { peer: m.de, avg5: de5, peerAvg5: peers.avg5.de });
    if (c.k === 'CT') {
      put('capital', 'netDebt', 'Nợ vay ròng / vốn chủ', 'x', f.netDebtEq, 'tiền nhiều hơn nợ vay bằng nửa vốn chủ', c.eq[4] !== null && c.eq[4] <= 0 ? 0 : curve(f.netDebtEq, [[-0.5, 10], [-0.15, 8], [0, 6.5], [0.3, 5], [0.7, 3], [1.6, 0]]), { peer: m.netDebtEq, w: 1.3 });
      const noDebt = (c.debt ?? 0) < 1 && c.debt !== null;
      put('capital', 'coverage', 'Lợi nhuận / lãi vay phải trả', 'x', noDebt ? null : f.coverage, '≥ 25 lần hoặc không vay', noDebt ? 10 : curve(f.coverage, [[0.5, 0], [1.5, 2], [3, 4.5], [6, 6.5], [12, 8.5], [25, 10]]), { peer: m.coverage, w: 1.3 });
    }
  }
  put('capital', 'eqCagr', 'Vốn chủ tăng mỗi năm', '%', f.eqCagr, '≥ 25%/năm', c.eq[4] !== null && c.eq[4] <= 0 ? 0 : curve(f.eqCagr, [[-8, 0], [0, 3], [8, 5.5], [15, 7.5], [25, 10]]), { w: 0.7 });

  // 6. Định giá
  const peScore = f.pe === null ? (c.np[4] !== null && c.np[4] <= 0 && f.price ? 0 : null) : (() => {
    const abs = onCurve(f.pe, [[5, 10], [9, 8], [14, 5.5], [22, 2.5], [40, 0]]);
    return m.pe ? 0.5 * abs + 0.5 * onCurve(f.pe / m.pe, CHEAPNESS) : abs;
  })();
  put('value', 'pe', 'P/E 4 quý', 'x', f.pe, 'thấp hơn ngành', peScore, { peer: m.pe });
  // P/B hợp lý ≈ ROE / chi phí vốn: P/B thấp vì sinh lời kém thì không phải là rẻ
  const roeMix = mean([f.roe[4], roe5]);
  const pbScore = f.pb === null ? null : (() => {
    const deserved = Math.min(5, Math.max(0.4, (roeMix ?? 0) / v.costOfEquity));
    const abs = onCurve(f.pb / deserved, CHEAPNESS);
    return m.pb ? 0.5 * abs + 0.5 * onCurve(f.pb / m.pb, CHEAPNESS) : abs;
  })();
  put('value', 'pb', 'P/B', 'x', f.pb, 'thấp so với ngành và ROE', pbScore, { peer: m.pb });
  if (c.k === 'CT') put('value', 'ev', 'EV/EBITDA', 'x', f.evEbitda, 'thấp hơn ngành', f.evEbitda === null || !m.evEbitda ? (c.ebitda !== null && c.ebitda <= 0 && f.price ? 0 : null) : onCurve(f.evEbitda / m.evEbitda, CHEAPNESS), { peer: m.evEbitda });
  put('value', 'fair', 'Giá trị ước tính so với thị giá', '%', v.upside, 'cao hơn 40%', curve(v.upside, [[-50, 0], [-20, 2.5], [0, 5], [20, 7.5], [45, 10]]), { w: 2 });
  put('value', 'yield', 'Suất cổ tức tiền mặt', '%', f.divYield, '≥ 7%', f.price ? curve(f.divYield, [[0, 2], [3, 5], [5, 8], [7, 10]]) : null, { peer: m.divYield, w: 0.6 });

  const ids = (Object.keys(GROUP_WEIGHT) as GroupId[]).filter((g) => rows.some((r) => r.group === g));
  const weightAll = ids.reduce((s, g) => s + GROUP_WEIGHT[g], 0);
  const criteria: Criterion[] = [];
  const groups: GroupScore[] = ids.map((g) => {
    const own = rows.filter((r) => r.group === g);
    const w = own.reduce((s, r) => s + r.w, 0);
    const weight = (GROUP_WEIGHT[g] / weightAll) * 100;
    own.forEach(({ w: rw, ...rest }) => criteria.push({ ...rest, weight: (rw / w) * weight }));
    return { id: g, label: groupLabel(g, c.k), score: own.reduce((s, r) => s + r.score * r.w, 0) / w, weight };
  });
  const average = (list: GroupScore[]) => {
    const w = list.reduce((s, g) => s + g.weight, 0);
    return w > 0 ? (list.reduce((s, g) => s + g.score * g.weight, 0) / w) * 10 : 0;
  };
  const total = average(groups);
  return { total, quality: average(groups.filter((g) => g.id !== 'value')), grade: gradeOf(total).grade, groups, criteria };
}

/** Điểm cộng/trừ của một tiêu chí vào tổng 100 so với mức trung tính 5/10 */
export const contribution = (x: Criterion): number => ((x.score - 5) / 10) * x.weight;
