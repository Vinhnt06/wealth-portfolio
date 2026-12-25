/**
 * Ước tính giá trị một cổ phiếu bằng 7 cách rồi lấy trung vị.
 * Cách nào lệch quá xa trung vị chung thì loại. Việc loại KHÔNG dựa vào thị giá, để kết quả không bị kéo về thị giá.
 */
import { mean, median, type Facts, type PeerStats } from './facts';
import { onCurve } from './scoring';
import type { Num } from './types';

export type MethodId = 'pe' | 'pb' | 'ev' | 'graham' | 'grahamG' | 'rim' | 'dcf';
export interface ValuationMethod {
  id: MethodId;
  label: string;
  /** Đồng/cổ phiếu */
  value: Num;
  used: boolean;
  /** Lý do không tính được hoặc bị loại */
  note: string | null;
}
export interface Valuation {
  methods: ValuationMethod[];
  fair: Num;
  /** % giá trị ước tính cao/thấp hơn thị giá */
  upside: Num;
  /** Khoảng giữa của các cách được dùng */
  low: Num;
  high: Num;
  usedCount: number;
  confidence: 'cao' | 'trung bình' | 'thấp';
  verdict: 'CHEAP' | 'FAIR' | 'EXPENSIVE' | 'UNKNOWN';
  /** LNST dùng để định giá khác LNST 4 quý vì có đột biến */
  normalized: boolean;
  peg: Num;
  /** %/năm */
  costOfEquity: number;
}

const EQUITY_PREMIUM = 8;
const CORPORATE_SPREAD = 3.5;
const LONG_GROWTH = 4;
/**
 * Doanh nghiệp nhỏ ít thanh khoản nên thị trường luôn trả giá thấp hơn, doanh nghiệp đầu ngành thì ngược lại.
 * Trục là log10 vốn chủ (2 = 100 tỷ, 3 = 1.000 tỷ, 4,3 = 20.000 tỷ), không dùng vốn hoá để kết quả không phụ thuộc thị giá.
 */
const SIZE_MULTIPLE: [number, number][] = [[2, 0.72], [3, 0.88], [3.6, 1], [4.3, 1.1]];
const SIZE_PREMIUM: [number, number][] = [[2, 3], [3, 1.5], [3.6, 0], [4.3, -1]];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Lợi nhuận 4 quý vượt xa mức bình quân nhiều năm thường do khoản một lần: kéo về giữa hai mức */
export function normalizedProfit(f: Facts): { np: Num; normalized: boolean } {
  const ttm = f.c.np[4];
  const base = mean(f.c.np.slice(1, 4));
  if (ttm === null || base === null || ttm <= 0 || ttm <= base * 1.8) return { np: ttm, normalized: false };
  return { np: (ttm + Math.max(0, base)) / 2, normalized: true };
}

export function valuate(f: Facts, peers: PeerStats, riskFree: number): Valuation {
  const { c } = f;
  const size = Math.log10(Math.max(1, c.eq[4] ?? 1));
  const sizeMultiple = onCurve(size, SIZE_MULTIPLE);
  const ke = (riskFree + EQUITY_PREMIUM + onCurve(size, SIZE_PREMIUM)) / 100;
  const { np, normalized } = normalizedProfit(f);
  const eps = np !== null && c.sh ? (np / c.sh) * 1000 : null;
  const bvps = f.bvps;
  const out: ValuationMethod[] = [];
  const push = (id: MethodId, label: string, value: Num, note: string | null = null) => {
    const ok = value !== null && Number.isFinite(value) && value > 0;
    out.push({ id, label, value: ok ? Math.round(value) : null, used: ok, note: ok ? null : note });
  };
  const loss = 'đang lỗ';
  const few = 'ngành có quá ít mã để so';
  const growthRate = clamp(mean([f.npCagr, f.revCagr]) ?? 0, 0, 15);

  // Doanh nghiệp sinh lời tốt hơn ngành thì xứng đáng được trả cao hơn ngành, và ngược lại
  const roe = mean([f.roe[4], mean(f.roe)]);
  const better = roe !== null && peers.med.roe && peers.med.roe > 0 ? Math.max(0.01, roe / peers.med.roe) : 1;
  push('pe', 'P/E so với ngành', eps && eps > 0 && peers.med.pe ? eps * clamp(peers.med.pe, 5, 25) * clamp(Math.sqrt(better), 0.8, 1.3) * sizeMultiple : null, eps && eps > 0 ? few : loss);
  push('pb', 'P/B so với ngành', bvps && bvps > 0 && peers.med.pb ? bvps * peers.med.pb * clamp(better, 0.6, 1.6) * sizeMultiple : null, bvps && bvps > 0 ? few : 'vốn chủ âm');

  if (c.k === 'CT') {
    const equityValue = c.ebitda && c.ebitda > 0 && peers.med.evEbitda ? clamp(peers.med.evEbitda, 4, 20) * sizeMultiple * c.ebitda - (c.debt ?? 0) - (c.mi ?? 0) + (c.cash ?? 0) : null;
    push('ev', 'EV/EBITDA so với ngành', equityValue !== null && c.sh ? (equityValue / c.sh) * 1000 : null, c.ebitda && c.ebitda > 0 ? 'nợ vay lớn hơn giá trị hoạt động' : 'EBITDA âm');
  }

  push('graham', 'Graham √(EPS × BVPS)', eps && eps > 0 && bvps && bvps > 0 ? Math.sqrt(22.5 * eps * bvps) : null, loss);
  push('grahamG', 'Graham có tăng trưởng', eps && eps > 0 ? (eps * (7 + growthRate) * 4.4) / (riskFree + CORPORATE_SPREAD) : null, loss);

  // Thu nhập thặng dư: phần lời vượt chi phí vốn, tắt dần về 0 sau 10 năm
  const roeStart = mean(f.roe);
  if (bvps && bvps > 0 && roeStart !== null) {
    let book = bvps;
    let value = bvps;
    const start = clamp(roeStart / 100, -0.1, 0.28);
    for (let t = 1; t <= 10; t++) {
      const roeT = start + ((ke - start) * (t - 1)) / 10;
      value += ((roeT - ke) * book) / (1 + ke) ** t;
      book *= 1 + Math.max(0, roeT) * 0.6;
    }
    push('rim', 'Thu nhập thặng dư', value, 'giá trị âm');
  } else push('rim', 'Thu nhập thặng dư', null, 'vốn chủ âm hoặc thiếu số liệu');

  if (c.k === 'CT') {
    // Dòng tiền kinh doanh theo chuẩn VN đã trừ lãi vay nên chiết khấu thẳng về giá trị vốn chủ
    const base = f.fcf.slice(1).filter((x) => x !== null).length >= 3 ? mean(f.fcf.slice(1)) : null;
    let value: Num = null;
    if (base !== null && base > 0) {
      const g = clamp(f.revCagr ?? 0, 0, 12) / 100;
      let cash = base;
      value = 0;
      for (let t = 1; t <= 5; t++) {
        cash *= 1 + g;
        value += cash / (1 + ke) ** t;
      }
      value += (cash * (1 + LONG_GROWTH / 100)) / (ke - LONG_GROWTH / 100) / (1 + ke) ** 5;
    }
    push('dcf', 'Chiết khấu dòng tiền tự do', value !== null && c.sh ? (value / c.sh) * 1000 : null, base === null ? 'thiếu báo cáo dòng tiền' : 'dòng tiền tự do bình quân các năm âm');
  }

  const center = median(out.filter((m) => m.used).map((m) => m.value));
  for (const m of out) {
    if (m.used && center !== null && (m.value! > center * 2.5 || m.value! < center * 0.4)) {
      m.used = false;
      m.note = 'lệch quá xa các cách khác';
    }
  }
  const used = out.filter((m) => m.used).map((m) => m.value as number).sort((a, b) => a - b);
  const fair = used.length >= 2 ? median(used) : null;
  const at = (q: number) => used[Math.min(used.length - 1, Math.round((used.length - 1) * q))];
  const low = used.length >= 2 ? at(0.25) : null;
  const high = used.length >= 2 ? at(0.75) : null;
  const spread = fair && low !== null && high !== null ? (high - low) / fair : 9;
  const upside = fair && f.price ? (fair / f.price - 1) * 100 : null;
  const volatile = normalized || (c.np[4] ?? 0) <= 0;
  // Lệch rất xa thị giá thường vì có điều báo cáo tài chính chưa cho thấy, nên không coi là chắc chắn
  const extreme = upside !== null && (upside > 120 || upside < -65);
  const confidence = extreme || (c.np[4] ?? 0) <= 0 ? 'thấp' : used.length >= 5 && spread <= 0.35 && !volatile ? 'cao' : used.length >= 4 && spread <= 0.7 ? 'trung bình' : 'thấp';
  const g = f.npG !== null && f.npG > 0 ? Math.min(f.npG, 50) : null;
  return {
    methods: out,
    fair: fair === null ? null : Math.round(fair),
    upside,
    low,
    high,
    usedCount: used.length,
    confidence,
    verdict: upside === null ? 'UNKNOWN' : upside >= 20 ? 'CHEAP' : upside <= -15 ? 'EXPENSIVE' : 'FAIR',
    normalized,
    peg: f.pe !== null && g !== null && g >= 3 ? f.pe / g : null,
    costOfEquity: ke * 100,
  };
}
