import { MinerviniScreenerItem } from '../types/minervini.types';
import universeRules from '../data/screenerUniverseRules.json';
import outstandingShares from '../data/outstandingSharesM.json';

/** Ngưỡng rổ cổ phiếu đủ chuẩn (dùng chung với scripts/cron_scan_minervini.js) */
export const VN_UNIVERSE_RULES = {
  minAvgVol20: universeRules.minAvgVol20,
  minMedianVol10: universeRules.minMedianVol10,
  minMktCapB: universeRules.minMktCapB,
};

/** Số CP lưu hành ghi sẵn (triệu CP) — dự phòng khi không lấy được số mới */
export const OUTSTANDING_SHARES_M: Record<string, number> = outstandingShares.shares;

/**
 * 8 tiêu chí chính thức của Bộ lọc Mark Minervini (SEPA Trend Template - Stage 2 Uptrend)
 */
export const MINERVINI_8_CRITERIA_META = [
  { id: 1, shortLabel: '1. Giá > MA150 & MA200', fullLabel: 'Giá hiện tại nằm trên cả MA150 và MA200' },
  { id: 2, shortLabel: '2. MA150 > MA200', fullLabel: 'Đường MA150 nằm trên đường MA200' },
  { id: 3, shortLabel: '3. MA200 dốc lên (≥1 tháng)', fullLabel: 'Đường MA200 đang hướng lên tối thiểu 22 phiên giao dịch' },
  { id: 4, shortLabel: '4. MA50 > MA150 & MA200', fullLabel: 'Đường MA50 nằm trên cả MA150 và MA200' },
  { id: 5, shortLabel: '5. Giá > MA50', fullLabel: 'Giá hiện tại nằm trên đường MA50' },
  { id: 6, shortLabel: '6. Giá ≥ +30% từ đáy 52T', fullLabel: 'Giá hiện tại cao hơn tối thiểu 30% so với đáy 52 tuần' },
  { id: 7, shortLabel: '7. Cách đỉnh 52T ≤ 25%', fullLabel: 'Giá hiện tại nằm trong vùng 25% tính từ đỉnh 52 tuần' },
  { id: 8, shortLabel: '8. RS Rating ≥ 70', fullLabel: 'Chỉ số Sức mạnh giá tương đối (IBD Percentile 1-99) đạt từ 70 trở lên' },
] as const;

/**
 * Vốn hoá (tỷ VND) = số CP (triệu) × giá (nghìn đồng).
 * Ưu tiên số CP lưu hành mới nhất (`listedSharesM`, xem utils/sharesOutstanding.ts); bảng ghi sẵn chỉ là dự phòng khi nguồn lỗi.
 * Mã không có trong cả hai → 15 triệu CP (cố tình nhỏ để không phóng đại vốn hoá ảo).
 */
export function calcMarketCapT(symbol: string, priceK: number, listedSharesM?: number | null): number {
  if (!priceK || priceK <= 0) return 0;
  const sharesM =
    listedSharesM && listedSharesM > 0 ? listedSharesM : OUTSTANDING_SHARES_M[symbol.toUpperCase()] || 15;
  return Math.round(sharesM * priceK);
}

/** Mã có thuộc rổ đủ chuẩn (khối lượng TB20 và vốn hoá) không — dùng cho dữ liệu đã lưu không còn nến gốc. */
export function passesVnInvestableUniverse(
  item: Pick<MinerviniScreenerItem, 'symbol' | 'price' | 'avgVol20' | 'liqVol20' | 'listedSharesM'>
): boolean {
  const priceK = (item.price || 0) / 1000;
  const vol20 = item.liqVol20 ?? item.avgVol20 ?? 0;
  const mktCap = calcMarketCapT(item.symbol, priceK, item.listedSharesM);
  return vol20 >= VN_UNIVERSE_RULES.minAvgVol20 && mktCap >= VN_UNIVERSE_RULES.minMktCapB;
}

/** Nến cuối có phải phiên HÔM NAY đang giao dịch dở (chưa đóng cửa) không */
export function isLastBarInProgress(lastBarTimeSec: number | undefined, nowMs = Date.now()): boolean {
  if (!lastBarTimeSec) return false;
  const vnDay = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
  if (vnDay(lastBarTimeSec * 1000) !== vnDay(nowMs)) return false;
  const vnMinutes = Math.floor(((nowMs + 7 * 3600_000) % 86_400_000) / 60_000);
  return vnMinutes < 15 * 60; // trước 15:00 phiên chưa chốt (ATC 14:45, thoả thuận đến 15:00)
}

export function calcStrictSMA(closes: number[], period: number, endIdx: number = closes.length - 1): number {
  if (endIdx < period - 1 || closes.length < period) return 0;
  let sum = 0;
  for (let i = endIdx - period + 1; i <= endIdx; i++) {
    sum += closes[i];
  }
  return sum / period;
}

export interface RawIbdRsResult {
  q1: number;
  q2: number;
  q3: number;
  q4: number;
  rawRsScore: number;
}

/**
 * Công thức Sức mạnh giá (Relative Strength) chuẩn William O'Neil (IBD) & Mark Minervini:
 * Raw RS = 40% * ROC(63) + 20% * ROC(126) + 20% * ROC(189) + 20% * ROC(252)
 */
export function calcRawIbdRs(closes: number[]): RawIbdRsResult {
  const len = closes.length;
  if (len < 20) {
    return { q1: 0, q2: 0, q3: 0, q4: 0, rawRsScore: 0 };
  }
  const currentPrice = closes[len - 1];
  const getRoc = (barsAgo: number): number => {
    const idx = Math.max(0, len - 1 - barsAgo);
    const pastPrice = closes[idx];
    return pastPrice > 0 ? (currentPrice - pastPrice) / pastPrice : 0;
  };

  const q1 = getRoc(63);
  const q2 = len > 126 ? getRoc(126) : q1;
  const q3 = len > 189 ? getRoc(189) : q2;
  const q4 = len > 220 ? getRoc(Math.min(252, len - 1)) : q3;
  const rawRsScore = 0.4 * q1 + 0.2 * q2 + 0.2 * q3 + 0.2 * q4;

  return { q1, q2, q3, q4, rawRsScore };
}

/**
 * Tính toán RS Rating Percentile (1 - 99) cho 1 cổ phiếu bất kỳ dựa trên phân phối thực tế của toàn thị trường
 */
export function computePercentileRsAgainstUniverse(
  targetRawScore: number,
  universeRawScores: number[]
): { rsRating: number; rank: number; total: number } {
  const validScores = universeRawScores.filter((v) => typeof v === 'number' && !isNaN(v));
  if (validScores.length === 0) {
    // Fallback chỉ khi hoàn toàn chưa có dữ liệu thị trường
    const fallback = Math.min(99, Math.max(1, Math.round(55 + targetRawScore * 90)));
    return { rsRating: fallback, rank: 1, total: 1 };
  }

  let betterCount = 0;
  for (const s of validScores) {
    if (s > targetRawScore + 1e-9) {
      betterCount++;
    }
  }
  const total = validScores.length;
  const rank = Math.min(total, betterCount + 1);
  const percentile =
    total <= 1 ? 50 : Math.round(99.0 - ((rank - 1) / (total - 1)) * 98.0);
  const rsRating = Math.max(1, Math.min(99, percentile));

  return { rsRating, rank, total };
}

export interface EvaluatedCriteriaSummary {
  score: number;
  criteriaPassed: number;
  isStage2: boolean;
  isStage2Eligible: boolean;
  distHigh: number;
  distLow: number;
  pctFrom52WHigh: number;
  pctAbove52WLow: number;
  failedCriteria: string[];
}

/**
 * Đánh giá chính xác 8/8 tiêu chí Trend Template của Mark Minervini
 * Có thể gọi lại tức thì khi có giá khớp lệnh realtime (SSI / DNSE WebSocket) mà không bao giờ bị lệch điểm.
 */
export function evaluateMinerviniCriteria(params: {
  priceK: number;
  sma50?: number;
  sma150?: number;
  sma200?: number;
  sma200SlopeUp?: boolean;
  high52W?: number;
  low52W?: number;
  distHigh?: number;
  distLow?: number;
  rsRating: number;
}): EvaluatedCriteriaSummary {
  const { priceK, sma50 = 0, sma150 = 0, sma200 = 0, sma200SlopeUp = false, rsRating } = params;

  const effectiveHigh52W =
    params.high52W && params.high52W > 0 ? Math.max(params.high52W, priceK) : 0;
  const effectiveLow52W =
    params.low52W && params.low52W > 0 ? Math.min(params.low52W, priceK) : 0;

  const distHigh =
    effectiveHigh52W > 0
      ? Math.round(((priceK - effectiveHigh52W) / effectiveHigh52W) * 1000) / 10
      : (params.distHigh ?? -100);

  const distLow =
    effectiveLow52W > 0
      ? Math.round(((priceK - effectiveLow52W) / effectiveLow52W) * 1000) / 10
      : (params.distLow ?? 0);

  const c1 = sma150 > 0 && sma200 > 0 && priceK > sma150 && priceK > sma200;
  const c2 = sma150 > 0 && sma200 > 0 && sma150 > sma200;
  // Fallback nếu bản ghi cũ chưa lưu boolean sma200SlopeUp nhưng đã có sma150 > sma200
  const c3 = Boolean(sma200SlopeUp);
  // Đúng nguyên bản Minervini: MA50 nằm trên CẢ MA150 và MA200 (thứ tự MA150 > MA200 đã là tiêu chí 2,
  // ghép vào đây sẽ trừ điểm 2 lần cho cùng một lỗi)
  const c4 = sma50 > 0 && sma150 > 0 && sma200 > 0 && sma50 > sma150 && sma50 > sma200;
  const c5 = sma50 > 0 && priceK > sma50;
  const c6 = distLow >= 30;
  const c7 = distHigh >= -25;
  const c8 = rsRating >= 70;

  const flags = [c1, c2, c3, c4, c5, c6, c7, c8];
  const failedCriteria: string[] = [];
  flags.forEach((passed, idx) => {
    if (!passed) {
      failedCriteria.push(MINERVINI_8_CRITERIA_META[idx].shortLabel);
    }
  });

  const score = flags.filter(Boolean).length;
  const isStage2 = score === 8;

  return {
    score,
    criteriaPassed: score,
    isStage2,
    isStage2Eligible: isStage2,
    distHigh,
    distLow,
    pctFrom52WHigh: Math.round((100 + distHigh) * 10) / 10,
    pctAbove52WLow: Math.round((100 + distLow) * 10) / 10,
    failedCriteria,
  };
}

/**
 * Xây dựng dữ liệu phân tích thô của 1 mã từ chuỗi nến OHLCV của DNSE Entrade
 * (Trước bước xếp hạng RS Percentile toàn thị trường)
 */
export function analyzeRawStockCandles(params: {
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  closes: number[];
  highs: number[];
  lows: number[];
  volumes: number[];
  pe?: number | null;
  epsGrowthYoY?: number | null;
  epsTTM?: number | null;
  dividendYield?: number | null;
  /** Số CP niêm yết thật (triệu CP); thiếu thì dùng bảng ghi cứng */
  listedSharesM?: number | null;
  /** true = nến cuối là phiên hôm nay chưa đóng cửa → không dùng nó để đo thanh khoản */
  lastBarInProgress?: boolean;
}): MinerviniScreenerItem | null {
  const {
    symbol,
    name,
    sector,
    exchange,
    closes,
    highs,
    lows,
    volumes,
    pe = null,
    epsGrowthYoY = null,
    epsTTM = null,
    dividendYield = null,
    listedSharesM = null,
    lastBarInProgress = false,
  } = params;
  const len = closes.length;
  if (len < 50) return null;

  const priceK = closes[len - 1];
  if (!priceK || priceK <= 0) return null;

  const prevK = len > 1 ? closes[len - 2] : priceK;
  const chgPct = prevK > 0 ? Math.round(((priceK - prevK) / prevK) * 10000) / 100 : 0;
  const vol = volumes[len - 1] || 0;

  // Các đường SMA chuẩn (yêu cầu đủ số phiên lịch sử, tuyệt đối không rút ngắn chu kỳ MA)
  const sma20 = len >= 20 ? calcStrictSMA(closes, 20, len - 1) : 0;
  const sma50 = len >= 50 ? calcStrictSMA(closes, 50, len - 1) : 0;
  const sma150 = len >= 150 ? calcStrictSMA(closes, 150, len - 1) : 0;
  const sma200 = len >= 200 ? calcStrictSMA(closes, 200, len - 1) : 0;

  // Kháng cự đỉnh nền 20 phiên liền trước (không tính nến hiện tại để bắt đúng điểm Breakout vượt nền) & Đáy 15 phiên
  const priorEnd = Math.max(1, len - 1);
  const priorHighSlice = highs.slice(Math.max(0, priorEnd - 20), priorEnd);
  const pivot20 = priorHighSlice.length > 0 ? Math.max(...priorHighSlice) : 0;
  const recentLowSlice = lows.slice(Math.max(0, len - 15), len);
  const swingLow15 = recentLowSlice.length > 0 ? Math.min(...recentLowSlice) : 0;

  // Kiểm tra độ dốc MA200 (tăng trưởng tối thiểu 1 tháng = 22 phiên giao dịch và không gãy trong 11 phiên gần nhất)
  const sma200Past = len >= 222 ? calcStrictSMA(closes, 200, len - 1 - 22) : 0;
  const sma200Mid = len >= 211 ? calcStrictSMA(closes, 200, len - 1 - 11) : 0;
  const sma200SlopeUp =
    sma200 > 0 && sma200Past > 0 && sma200 > sma200Past && (sma200Mid === 0 || sma200 >= sma200Mid * 0.999);

  // Đỉnh / Đáy 52 tuần (252 phiên giao dịch)
  const lookback52W = Math.min(252, len);
  const high52W = Math.max(...highs.slice(len - lookback52W));
  const low52W = Math.min(...lows.slice(len - lookback52W));

  // Điểm Raw RS theo trọng số IBD (40% Q1 + 20% Q2 + 20% Q3 + 20% Q4)
  const { q1, q2, q3, q4, rawRsScore } = calcRawIbdRs(closes);

  // Khối lượng tương đối so với TB 20 phiên & Các chỉ báo Dòng tiền / Thanh khoản TTCK Việt Nam
  const start20 = Math.max(0, len - 20);
  const volSlice = volumes.slice(start20);
  const avgVol20 = volSlice.reduce((a, b) => a + b, 0) / Math.max(1, volSlice.length);
  const relVol = avgVol20 > 0 ? Math.round((vol / avgVol20) * 100) / 100 : 1;

  // Tỷ lệ Khối lượng Phiên Tăng / Phiên Giảm trong 20 phiên (Up/Down Volume Ratio) & Pocket Pivot
  let upVolSum = 0;
  let downVolSum = 0;
  let maxDownVol10 = 0;
  const start10 = Math.max(1, len - 10);

  for (let idx = Math.max(1, start20); idx < len; idx++) {
    const v = volumes[idx] || 0;
    const diff = closes[idx] - closes[idx - 1];
    if (diff > 0) upVolSum += v;
    else if (diff < 0) downVolSum += v;

    if (idx >= start10) {
      if (diff < 0 && idx < len - 1 && v > maxDownVol10) {
        maxDownVol10 = v;
      }
    }
  }

  const upDownVolRatio =
    downVolSum > 0
      ? Math.round((upVolSum / downVolSum) * 100) / 100
      : upVolSum > 0
      ? 2.5
      : 1.0;

  const volSignal: 'BREAKOUT' | 'POCKET_PIVOT' | 'VCP_DRYUP' | 'NORMAL' | 'DISTRIBUTION' =
    relVol >= 1.5 && chgPct >= 2.0
      ? 'BREAKOUT'
      : chgPct > 0.5 && maxDownVol10 > 0 && vol > maxDownVol10 && relVol >= 1.05
      ? 'POCKET_PIVOT'
      : relVol <= 0.65 && Math.abs(chgPct) <= 1.5 && priceK > sma50
      ? 'VCP_DRYUP'
      : relVol >= 1.4 && chgPct <= -2.0
      ? 'DISTRIBUTION'
      : 'NORMAL';

  const priceVnd = Math.round(priceK * 1000);
  const mktCapT = calcMarketCapT(symbol, priceK, listedSharesM);

  // Rổ đủ chuẩn: thanh khoản đo bằng KHỐI LƯỢNG (cổ phiếu/phiên), ngưỡng ở screenerUniverseRules.json
  // - Khối lượng TB 20 phiên ≥ minAvgVol20
  // - Trung vị 10 phiên ≥ minMedianVol10 và 10 phiên gần nhất phiên nào cũng khớp lệnh
  //   (loại mã bùng khối lượng 1-2 phiên rồi tắt thanh khoản)
  // - Vốn hoá thật ≥ minMktCapB
  // Phiên hôm nay chưa đóng cửa thì không tính (khối lượng buổi sáng luôn nhỏ, sẽ loại oan).
  const liqEnd = lastBarInProgress && len > 21 ? len - 1 : len;
  const lastVols = (n: number) => volumes.slice(Math.max(0, liqEnd - n), liqEnd).map((v) => v || 0);
  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  const meanValueB = (n: number) => {
    let sum = 0;
    const from = Math.max(0, liqEnd - n);
    for (let idx = from; idx < liqEnd; idx++) sum += ((volumes[idx] || 0) * closes[idx]) / 1_000_000;
    return sum / Math.max(1, liqEnd - from);
  };
  const avgValue20B = meanValueB(20);
  const avgValue10B = meanValueB(10);
  const vol10 = lastVols(10);
  const liqVol20 = mean(lastVols(20));
  const medianVol10 = [...vol10].sort((a, b) => a - b)[Math.floor(vol10.length / 2)] || 0;

  const R = VN_UNIVERSE_RULES;
  const isVnLiquidStandard =
    vol10.every((v) => v > 0) &&
    liqVol20 >= R.minAvgVol20 &&
    medianVol10 >= R.minMedianVol10 &&
    mktCapT >= R.minMktCapB;

  const p1W = len > 5 ? Math.round(((priceK - closes[len - 1 - 5]) / closes[len - 1 - 5]) * 10000) / 100 : chgPct;
  const p1M = len > 22 ? Math.round(((priceK - closes[len - 1 - 22]) / closes[len - 1 - 22]) * 10000) / 100 : 0;
  const p1Y =
    len > 220
      ? Math.round(
          ((priceK - closes[Math.max(0, len - 1 - 252)]) / closes[Math.max(0, len - 1 - 252)]) * 10000
        ) / 100
      : 0;

  // Tạm tính RS trước khi chuẩn hóa Percentile toàn rổ
  const tempRsRating = Math.min(99, Math.max(1, Math.round(55 + rawRsScore * 90)));
  const evalResult = evaluateMinerviniCriteria({
    priceK,
    sma50,
    sma150,
    sma200,
    sma200SlopeUp,
    high52W,
    low52W,
    rsRating: tempRsRating,
  });

  return {
    symbol: symbol.toUpperCase(),
    name,
    sector,
    exchange: exchange || 'HOSE',
    price: priceVnd,
    changePct: chgPct,
    volume: vol,
    avgVol20: Math.round(avgVol20),
    liqVol20: Math.round(liqVol20),
    avgVal20B: Math.round(avgValue20B * 100) / 100,
    avgVal10B: Math.round(avgValue10B * 100) / 100,
    listedSharesM: listedSharesM && listedSharesM > 0 ? Math.round(listedSharesM * 100) / 100 : undefined,
    upDownVolRatio,
    volSignal,
    isVnLiquidStandard,
    relVol,
    mktCapT,
    pe,
    epsGrowthYoY,
    epsTTM,
    analystRating: 'No rating',
    rsRating: tempRsRating,
    rawRsScore: Math.round(rawRsScore * 10000) / 10000,
    q1Perf: Math.round(q1 * 1000) / 10,
    q2Perf: Math.round(q2 * 1000) / 10,
    q3Perf: Math.round(q3 * 1000) / 10,
    q4Perf: Math.round(q4 * 1000) / 10,
    score: evalResult.score,
    isStage2: evalResult.isStage2,
    isStage2Eligible: evalResult.isStage2Eligible,
    criteriaPassed: evalResult.criteriaPassed,
    failedCriteria: evalResult.failedCriteria,
    sma20: sma20 > 0 ? Math.round(sma20 * 100) / 100 : undefined,
    sma50: Math.round(sma50 * 100) / 100,
    sma150: Math.round(sma150 * 100) / 100,
    sma200: Math.round(sma200 * 100) / 100,
    sma200Past: Math.round(sma200Past * 100) / 100,
    sma200SlopeUp,
    pivot20: pivot20 > 0 ? Math.round(pivot20 * 100) / 100 : undefined,
    swingLow15: swingLow15 > 0 ? Math.round(swingLow15 * 100) / 100 : undefined,
    maxDownVol10: maxDownVol10 > 0 ? Math.round(maxDownVol10) : undefined,
    high52W: Math.round(high52W * 100) / 100,
    low52W: Math.round(low52W * 100) / 100,
    distHigh: evalResult.distHigh,
    distLow: evalResult.distLow,
    pctFrom52WHigh: evalResult.pctFrom52WHigh,
    pctAbove52WLow: evalResult.pctAbove52WLow,
    perf1W: p1W,
    perf1M: p1M,
    perf1Y: p1Y,
    dividendYield,
  };
}

/**
 * Chuẩn hóa điểm RS Rating (Percentile 1-99) trên toàn bộ danh sách cổ phiếu và đánh giá lại 8 tiêu chí
 */
export function assignCrossSectionalRsAndEvaluate(items: MinerviniScreenerItem[]): MinerviniScreenerItem[] {
  if (!items || items.length === 0) return [];

  // Sắp xếp theo rawRsScore giảm dần (nếu bản ghi cũ thiếu rawRsScore thì suy ngược từ perf1Y/perf1M)
  const withRaw = items.map((it) => {
    const raw =
      typeof it.rawRsScore === 'number' && !isNaN(it.rawRsScore)
        ? it.rawRsScore
        : ((it.perf1M || 0) * 0.4 + (it.perf1Y || 0) * 0.6) / 100;
    return { ...it, rawRsScore: raw };
  });

  withRaw.sort((a, b) => (b.rawRsScore ?? 0) - (a.rawRsScore ?? 0));

  // Rổ chuẩn (Benchmark Universe) để tính phân vị RS Rating 1-99: chỉ các mã đủ khối lượng & vốn hoá
  // (chống nhiễu từ các mã bo cung / vốn hoá nhỏ)
  const benchmarkScores = withRaw.filter((it) => passesVnInvestableUniverse(it)).map((it) => it.rawRsScore ?? 0);

  const referenceScores =
    benchmarkScores.length >= 50 ? benchmarkScores : withRaw.map((it) => it.rawRsScore ?? 0);
  const total = withRaw.length;

  return withRaw.map((item, idx) => {
    const rank = idx + 1;
    const { rsRating } = computePercentileRsAgainstUniverse(item.rawRsScore ?? 0, referenceScores);

    const priceK = (item.price || 0) / 1000;
    const evalResult = evaluateMinerviniCriteria({
      priceK,
      sma50: item.sma50,
      sma150: item.sma150,
      sma200: item.sma200,
      sma200SlopeUp: item.sma200SlopeUp,
      high52W: item.high52W,
      low52W: item.low52W,
      distHigh: item.distHigh,
      distLow: item.distLow,
      rsRating,
    });

    return {
      ...item,
      rsRating,
      rsRank: rank,
      rsUniverseTotal: total,
      score: evalResult.score,
      criteriaPassed: evalResult.criteriaPassed,
      isStage2: evalResult.isStage2,
      isStage2Eligible: evalResult.isStage2Eligible,
      distHigh: evalResult.distHigh,
      distLow: evalResult.distLow,
      pctFrom52WHigh: evalResult.pctFrom52WHigh,
      pctAbove52WLow: evalResult.pctAbove52WLow,
      failedCriteria: evalResult.failedCriteria,
    };
  });
}
