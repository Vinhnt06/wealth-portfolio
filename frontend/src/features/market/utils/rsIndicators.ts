import { CandlestickData, Time } from 'lightweight-charts';

/** Mỗi nến của cổ phiếu có đúng một điểm; nến chưa đủ dữ liệu để tính thì bỏ trống giá trị (vẫn giữ chỗ trên trục thời gian) */
export interface RSLinePoint {
  time: Time;
  rs?: number;
  ma50?: number;
}

export interface MansfieldPoint {
  time: Time;
  value?: number;
  color: string;
}

export interface OneilRSPoint {
  time: Time;
  score?: number;
}

export interface RSTemplateDataset {
  rsPoints: RSLinePoint[];
  mansfieldPoints: MansfieldPoint[];
  oneilPoints: OneilRSPoint[];
  currentRS?: number;
  currentMA50?: number;
  currentMansfield?: number;
  currentOneilScore?: number;
}

const EMPTY: RSTemplateDataset = { rsPoints: [], mansfieldPoints: [], oneilPoints: [] };

/** Số nến ứng với 3, 6, 9, 12 tháng của từng khung. Khung trong ngày không có đủ một năm dữ liệu nên không chấm điểm. */
const QUARTERS: Record<string, [number, number, number, number]> = {
  '1D': [63, 126, 189, 252],
  '1W': [13, 26, 39, 52],
  '1M': [3, 6, 9, 12],
  '3M': [1, 2, 3, 4],
};

/**
 * Đổi chênh lệch sức mạnh so với VNINDEX ra thang 1–99 như RS Rating của bộ lọc.
 * RS Rating thật là thứ hạng trong cả rổ nên phải có giá của mọi mã; ở đây chỉ có một mã, nên dùng bảng quy đổi đo trên
 * rổ của bộ lọc qua 240 phiên (01–12/2026). Lệch trung bình khoảng 7 điểm so với thứ hạng thật.
 */
const SCORE_CURVE: [number, number][] = [
  [-0.398, 1], [-0.344, 5], [-0.309, 10], [-0.257, 20], [-0.212, 30], [-0.171, 40], [-0.126, 50],
  [-0.08, 60], [-0.035, 70], [0.033, 80], [0.134, 90], [0.276, 95], [0.632, 99],
];

function toScore(diff: number): number {
  if (diff <= SCORE_CURVE[0][0]) return 1;
  for (let k = 1; k < SCORE_CURVE.length; k++) {
    const [d1, s1] = SCORE_CURVE[k];
    if (diff > d1) continue;
    const [d0, s0] = SCORE_CURVE[k - 1];
    return Math.round(s0 + ((s1 - s0) * (diff - d0)) / (d1 - d0));
  }
  return 99;
}

/** 40% quý gần nhất + 20% cho mỗi quý trước; thiếu lịch sử thì lấy theo quý liền trước, giống bộ lọc */
function weightedReturn(closes: number[], i: number, q: [number, number, number, number]): number | null {
  const ret = (k: number) => (i >= k ? closes[i] / closes[i - k] - 1 : null);
  const r1 = ret(q[0]);
  if (r1 === null) return null;
  const r2 = ret(q[1]) ?? r1;
  const r3 = ret(q[2]) ?? r2;
  const r4 = ret(q[3]) ?? r3;
  return 0.4 * r1 + 0.2 * (r2 + r3 + r4);
}

/**
 * Bộ ba chỉ báo sức mạnh giá:
 * 1. Đường RS so với chỉ số, kèm trung bình 50 nến
 * 2. Mansfield RS
 * 3. RS Score 1–99 (ước tính)
 *
 * Nến của cổ phiếu và chỉ số ghép theo thời gian: mỗi nến lấy giá chỉ số tại nến gần nhất KHÔNG SAU nó. Hai dãy phải cùng khung.
 */
export function calculateRSTemplate(
  stockCandles: CandlestickData<Time>[],
  benchCandles: CandlestickData<Time>[],
  resolution = '1D'
): RSTemplateDataset {
  if (!stockCandles?.length || !benchCandles?.length) return EMPTY;

  const bench: (number | null)[] = [];
  let k = -1;
  for (const s of stockCandles) {
    while (k + 1 < benchCandles.length && benchCandles[k + 1].time <= s.time) k++;
    bench.push(k >= 0 && benchCandles[k].close > 0 && s.close > 0 ? benchCandles[k].close : null);
  }

  // Phần trước khi chỉ số có dữ liệu thì không so sánh được
  const start = bench.findIndex((b) => b !== null);
  if (start < 0) return EMPTY;

  const scale = 100 / (stockCandles[start].close / (bench[start] as number));
  const rsPoints: RSLinePoint[] = [];
  const mansfieldPoints: MansfieldPoint[] = [];
  const window: number[] = [];
  let sum = 0;
  stockCandles.forEach((s, i) => {
    const b = bench[i];
    if (b === null) {
      rsPoints.push({ time: s.time });
      mansfieldPoints.push({ time: s.time, color: '#71717a' });
      return;
    }
    const rs = (s.close / b) * scale;
    window.push(rs);
    sum += rs;
    if (window.length > 50) sum -= window.shift() as number;
    const ma50 = window.length === 50 ? sum / 50 : undefined;
    rsPoints.push({
      time: s.time,
      rs: Math.round(rs * 100) / 100,
      ma50: ma50 === undefined ? undefined : Math.round(ma50 * 100) / 100,
    });
    const value = ma50 === undefined ? undefined : Math.round((rs / ma50 - 1) * 10000) / 100;
    mansfieldPoints.push({ time: s.time, value, color: value === undefined ? '#71717a' : value >= 0 ? '#2dd4bf' : '#0d9488' });
  });

  const quarters = QUARTERS[resolution];
  const benchCloses = benchCandles.map((c) => c.close);
  const stockCloses = stockCandles.map((c) => c.close);
  let b = -1;
  const oneilPoints: OneilRSPoint[] = stockCandles.map((s, i) => {
    while (b + 1 < benchCandles.length && benchCandles[b + 1].time <= s.time) b++;
    if (!quarters || bench[i] === null) return { time: s.time };
    const own = weightedReturn(stockCloses, i, quarters);
    const market = weightedReturn(benchCloses, b, quarters);
    return own === null || market === null ? { time: s.time } : { time: s.time, score: toScore(own - market) };
  });

  const lastRS = rsPoints[rsPoints.length - 1];
  return {
    rsPoints,
    mansfieldPoints,
    oneilPoints,
    currentRS: lastRS.rs,
    currentMA50: lastRS.ma50,
    currentMansfield: mansfieldPoints[mansfieldPoints.length - 1].value,
    currentOneilScore: oneilPoints[oneilPoints.length - 1].score,
  };
}
