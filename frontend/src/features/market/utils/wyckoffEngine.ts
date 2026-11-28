/**
 * Máy chẩn đoán Wyckoff & VSA — module thuần đã hiệu chỉnh cho đặc thù TTCK Việt Nam
 * (biên độ HOSE ±7% / HNX ±10% / UPCoM ±15%, ATR14%, chu kỳ hàng về T+2.5, nền VCP đa khung 25/45/80 phiên).
 *
 * LƯU Ý QUAN TRỌNG VỀ PHẠM VI: máy này quét nền giá tích lũy (A→E). Kết quả luôn được đặt vào bối cảnh Stage
 * và dấu hiệu phân phối (xem wyckoffContext.ts) trước khi ra quyết định hợp nhất (decisionEngine.ts).
 */
export interface WyckoffInput {
  opens: number[];
  highs: number[];
  lows: number[];
  closes: number[];
  volumes: number[];
  isIndex: boolean;
  sma20: number;
  sma50: number;
  sma150: number;
  sma200: number;
  distFrom52WHighPct: number;
  /** Sàn giao dịch ('HOSE' | 'HNX' | 'UPCOM') để co giãn ngưỡng nến trần/sàn */
  exchange?: string;
}

export type WyckoffPhaseLetter = 'Phase A' | 'Phase B' | 'Phase C' | 'Phase D' | 'Phase E';
export type BuyPointCode = 'NONE' | 'BUY_1_SPRING' | 'BUY_2_LPS' | 'BUY_3_BREAKOUT_BU' | 'HOLD_MARKUP';

interface BaseMetrics {
  baseWindow: number;
  lastBaseHigh: number;
  lastBaseLow: number;
  baseRangePct: number;
  posInBasePct: number;
  firstHalfHigh: number;
  firstHalfLow: number;
  secondHalfHigh: number;
  secondHalfLow: number;
  firstHalfRangePct: number;
  secondHalfRangePct: number;
  maxBasePct: number;
}

function calcAtr14Pct(highs: number[], lows: number[], closes: number[]): number {
  const count = closes.length;
  const start = Math.max(1, count - 14);
  let sumPct = 0;
  let n = 0;
  for (let k = start; k < count; k++) {
    const prevC = closes[k - 1];
    if (prevC > 0) {
      const tr = Math.max(
        highs[k] - lows[k],
        Math.abs(highs[k] - prevC),
        Math.abs(lows[k] - prevC)
      );
      sumPct += (tr / prevC) * 100;
      n++;
    }
  }
  return n > 0 ? sumPct / n : 2.2;
}

function pickDynamicBaseWindow(
  highs: number[],
  lows: number[],
  currentPrice: number,
  atr14Pct: number
): BaseMetrics {
  const count = highs.length;
  const candidates = [25, 45, 80].filter((w) => w <= count);
  const windows = candidates.length > 0 ? candidates : [count];

  let bestScore = -Infinity;
  let bestMetrics: BaseMetrics | null = null;

  for (const w of windows) {
    const startIdx = count - w;
    const half = Math.max(5, Math.floor(w / 2));
    const midIdx = count - half;

    const wHigh = Math.max(...highs.slice(startIdx));
    const wLow = Math.min(...lows.slice(startIdx));
    const wRangePct = wLow > 0 ? Math.round(((wHigh - wLow) / wLow) * 1000) / 10 : 25;
    const height = wHigh - wLow;
    const wPosPct = height > 0 ? Math.round(((currentPrice - wLow) / height) * 100) : 50;

    const h1Highs = highs.slice(startIdx, midIdx);
    const h1Lows = lows.slice(startIdx, midIdx);
    const h2Highs = highs.slice(midIdx);
    const h2Lows = lows.slice(midIdx);

    const h1High = h1Highs.length > 0 ? Math.max(...h1Highs) : wHigh;
    const h1Low = h1Lows.length > 0 ? Math.min(...h1Lows) : wLow;
    const h2High = h2Highs.length > 0 ? Math.max(...h2Highs) : wHigh;
    const h2Low = h2Lows.length > 0 ? Math.min(...h2Lows) : wLow;

    const r1Pct = h1Low > 0 ? ((h1High - h1Low) / h1Low) * 100 : wRangePct;
    const r2Pct = h2Low > 0 ? ((h2High - h2Low) / h2Low) * 100 : wRangePct;
    const maxBasePct = Math.min(38, Math.max(22, atr14Pct * Math.sqrt(w) * 1.9));

    const score =
      (wRangePct <= maxBasePct ? 30 : 0) +
      (r2Pct <= r1Pct * 0.95 ? 25 : 0) +
      (h2Low >= h1Low * 0.985 ? 20 : 0) +
      (wPosPct >= 50 ? 15 : 0) +
      (w === 45 ? 5 : 0);

    if (score > bestScore) {
      bestScore = score;
      bestMetrics = {
        baseWindow: w,
        lastBaseHigh: wHigh,
        lastBaseLow: wLow,
        baseRangePct: wRangePct,
        posInBasePct: wPosPct,
        firstHalfHigh: h1High,
        firstHalfLow: h1Low,
        secondHalfHigh: h2High,
        secondHalfLow: h2Low,
        firstHalfRangePct: r1Pct,
        secondHalfRangePct: r2Pct,
        maxBasePct,
      };
    }
  }

  return bestMetrics!;
}

export function analyzeWyckoff(input: WyckoffInput) {
  const { opens, highs, lows, closes, volumes, isIndex, sma20, sma50, sma150, sma200, distFrom52WHighPct, exchange } = input;
  const count = closes.length;
  const currentPrice = closes[count - 1];
  const prevPrice = count > 1 ? closes[count - 2] : currentPrice;
  const currentChangePct = prevPrice > 0 ? ((currentPrice - prevPrice) / prevPrice) * 100 : 0;
  const currentVol = volumes[count - 1] || 0;
  const distFromSMA20Pct = sma20 > 0 ? Math.round(((currentPrice - sma20) / sma20) * 1000) / 10 : 0;

  const formatPrice = (val: number) =>
    !isIndex && val > 2000 ? (val / 1000).toFixed(1) : Number(val.toFixed(2)).toString();

  // Biên độ trần/sàn theo sàn Việt Nam & ATR14% thích ứng từng cổ phiếu
  const ex = (exchange || 'HOSE').toUpperCase();
  const limitPct = ex.includes('UPCOM') ? 15 : ex.includes('HNX') ? 10 : 7;
  const atr14Pct = calcAtr14Pct(highs, lows, closes);
  const sosGainMin = Math.min(3.5, Math.max(1.5, atr14Pct * 1.1));
  const sowDropMin = Math.min(4.0, Math.max(1.8, atr14Pct * 1.25));

  // 1. Bộ chọn nền giá động 3 khung (25 / 45 / 80 phiên)
  const base = pickDynamicBaseWindow(highs, lows, currentPrice, atr14Pct);
  const {
    baseWindow,
    lastBaseHigh,
    lastBaseLow,
    baseRangePct,
    posInBasePct,
    firstHalfHigh: first20High,
    firstHalfLow: first20Low,
    secondHalfHigh: last20High,
    secondHalfLow: last20Low,
    firstHalfRangePct,
    secondHalfRangePct,
    maxBasePct,
  } = base;
  const baseStartIdx = count - baseWindow;

  // Đỉnh kháng cự ngay trước phiên hiện tại (trần nền Pivot thực tế)
  const priorPivotSlice = count > 1 ? highs.slice(Math.max(0, count - 21), count - 1) : [];
  const pivotPrice = priorPivotSlice.length > 0 ? Math.max(...priorPivotSlice) : last20High;

  // Đáy sau cao hơn đáy trước (HL) & Đỉnh sau cao hơn (HH) hoặc thu hẹp VCP giữ trên MA20/MA50
  const isHigherLow = last20Low >= first20Low * 0.99;
  const isHigherHighOrTightVcp =
    last20High >= first20High * 0.985 ||
    (secondHalfRangePct < firstHalfRangePct && currentPrice >= sma20 && posInBasePct >= 55);
  const hhHlPassed =
    isHigherLow && isHigherHighOrTightVcp && currentPrice >= last20Low * 1.015 && currentPrice > sma50;

  // 2. Phân tích VSA (Volume & Spread) trên chuỗi 20 phiên gần nhất
  const sma50Vol = Math.round(
    volumes.slice(Math.max(0, count - 50)).reduce((a, b) => a + b, 0) / Math.min(50, count)
  );
  const volRatio = sma50Vol > 0 ? Math.round((currentVol / sma50Vol) * 10) / 10 : 1;

  const vsaLookback = Math.min(20, count - 1);
  const vsaStartIdx = count - vsaLookback;

  let demandDays = 0;
  let supplyDays = 0;
  let demandVolSum = 0;
  let supplyVolSum = 0;
  let demandSpreadSum = 0;
  let supplySpreadSum = 0;
  let totalSpreadSum = 0;
  let vduCount = 0; // Số phiên cạn cung (Volume Dry-Up < 0.78x SMA50 Vol)
  let recent15DownVolSum = 0;
  let recent15DownDays = 0;
  let sosCount = 0;
  let sowCount = 0;
  let lastSosIdx = -1;
  let lastSosLow = 0;
  let lastSowIdx = -1;
  let recentUpthrust = false;

  for (let i = vsaStartIdx; i < count; i++) {
    const o = opens[i];
    const c = closes[i];
    const prevC = i > 0 ? closes[i - 1] : c;
    const h = highs[i];
    const l = lows[i];
    const v = volumes[i] || 0;
    const spread = Math.max(0, h - l);
    const spreadPct = prevC > 0 ? (spread / prevC) * 100 : 0;
    const closePos = spread > 0 ? (c - l) / spread : 0.5;
    const barChgPct = prevC > 0 ? ((c - prevC) / prevC) * 100 : 0;

    totalSpreadSum += spreadPct;

    // Phân loại Nến Cầu (Demand) vs Nến Cung (Supply) theo chuẩn VSA:
    const isUpthrustBar = sma50Vol > 0 && v >= sma50Vol * 1.25 && closePos <= 0.35 && barChgPct < 1.0;
    const isBullishShakeout = barChgPct >= -0.5 && closePos >= 0.65 && c > o;

    if ((c > prevC && !isUpthrustBar) || isBullishShakeout) {
      demandDays++;
      demandVolSum += v;
      demandSpreadSum += spreadPct;
    } else if (c < prevC || isUpthrustBar) {
      supplyDays++;
      supplyVolSum += v;
      supplySpreadSum += spreadPct;
    }

    // Thống kê 15 phiên gần nhất cho VDU, SOS (kèm nến Trần), Pocket Pivot & SOW (kèm nến Sàn)
    if (i >= count - Math.min(15, vsaLookback)) {
      if (c < prevC || (c === prevC && closePos < 0.45)) {
        recent15DownDays++;
        recent15DownVolSum += v;
      }
      if (sma50Vol > 0 && v <= sma50Vol * 0.78 && barChgPct > -1.8) {
        vduCount++;
      }

      let maxPrior10DownVol = 0;
      for (let j = Math.max(1, i - 10); j < i; j++) {
        if (closes[j] < closes[j - 1] && volumes[j] > maxPrior10DownVol) {
          maxPrior10DownVol = volumes[j];
        }
      }
      const isPocketPivotVol = maxPrior10DownVol > 0 && v > maxPrior10DownVol;

      const isCeilingSos =
        !isIndex &&
        barChgPct >= limitPct * 0.88 &&
        closePos >= 0.88 &&
        (sma50Vol === 0 || v >= sma50Vol * 0.85);
      const isNormalSos =
        barChgPct >= sosGainMin &&
        closePos >= 0.55 &&
        c >= o &&
        ((sma50Vol > 0 && v >= sma50Vol * 1.15) || isPocketPivotVol);

      if (isCeilingSos || isNormalSos) {
        sosCount++;
        lastSosIdx = i;
        lastSosLow = l;
      }

      const isFloorSow =
        !isIndex &&
        barChgPct <= -limitPct * 0.88 &&
        closePos <= 0.15 &&
        (sma50Vol === 0 || v >= sma50Vol * 1.1);
      const isNormalSow =
        barChgPct <= -sowDropMin && closePos <= 0.45 && sma50Vol > 0 && v >= sma50Vol * 1.2;

      if (isFloorSow || isNormalSow) {
        sowCount++;
        lastSowIdx = i;
      }
    }

    // Upthrust trong 3 phiên cuối
    if (i >= count - 3 && sma50Vol > 0 && v >= sma50Vol * 1.3 && closePos <= 0.35 && barChgPct < 1.0) {
      recentUpthrust = true;
    }
  }

  const avgSpread20Pct = vsaLookback > 0 ? totalSpreadSum / vsaLookback : 2.0;
  const avgDemandSpreadPct = demandDays > 0 ? demandSpreadSum / demandDays : avgSpread20Pct;
  const avgSupplySpreadPct = supplyDays > 0 ? supplySpreadSum / supplyDays : avgSpread20Pct;
  const spreadRatio = avgSupplySpreadPct > 0 ? avgDemandSpreadPct / avgSupplySpreadPct : 1.0;

  const avgDemandVol = demandDays > 0 ? demandVolSum / demandDays : sma50Vol;
  const avgSupplyVol = supplyDays > 0 ? supplyVolSum / supplyDays : sma50Vol;
  const upDownVolRatio = avgSupplyVol > 0 ? avgDemandVol / avgSupplyVol : 1.0;

  const avgRecentDownVol = recent15DownDays > 0 ? recent15DownVolSum / recent15DownDays : currentVol * 0.8;
  const downVolAvgRatio = sma50Vol > 0 ? avgRecentDownVol / sma50Vol : 1.0;

  // Đặc tính cây nến hiện tại
  const currentOpen = opens[count - 1];
  const currentSpread = Math.max(0, highs[count - 1] - lows[count - 1]);
  const currentSpreadPct = prevPrice > 0 ? (currentSpread / prevPrice) * 100 : 0;
  const currentClosePos = currentSpread > 0 ? (currentPrice - lows[count - 1]) / currentSpread : 0.5;
  const lastSosBarsAgo = lastSosIdx >= 0 ? count - 1 - lastSosIdx : null;

  // 3. Hỗ trợ đáy nền & phát hiện hành vi Spring / Shakeout
  const priorLows = lows.slice(baseStartIdx, Math.max(baseStartIdx + 1, count - 10));
  const priorBaseLow = priorLows.length > 0 ? Math.min(...priorLows) : null;
  const recent10Closes = closes.slice(Math.max(0, count - 10));
  const recent10Lows = lows.slice(Math.max(0, count - 10));
  const minCloseLast10 = Math.min(...recent10Closes);
  const minLowLast10 = Math.min(...recent10Lows);

  const supportHeldPassed =
    priorBaseLow !== null &&
    minCloseLast10 >= priorBaseLow * 0.99 &&
    currentPrice >= priorBaseLow;

  const hasSpringAction =
    priorBaseLow !== null &&
    minLowLast10 <= priorBaseLow * 1.02 &&
    minLowLast10 >= priorBaseLow * 0.95 &&
    currentPrice >= priorBaseLow * 1.01 &&
    currentClosePos >= 0.45;

  // 4. Đánh giá 8 tiêu chí Wyckoff & VSA
  const vcpBasePassed = baseRangePct <= maxBasePct && secondHalfRangePct <= Math.max(16, firstHalfRangePct * 1.1);
  const upperHalfPassed = posInBasePct >= 50;
  const vduPassed = downVolAvgRatio <= 1.0 && (downVolAvgRatio <= 0.92 || vduCount >= 3);
  const sosStructureIntact =
    lastSosIdx >= 0 &&
    currentPrice >= lastSosLow * 0.99 &&
    (sosCount > sowCount || lastSosIdx > lastSowIdx);
  const sosPassed = sosCount >= 1 && sosStructureIntact;

  const isHealthyCurrentBar =
    (currentChangePct > 0 && currentClosePos >= 0.48) ||
    (currentChangePct <= 0 &&
      currentChangePct >= -1.5 &&
      (currentClosePos >= 0.45 ||
        currentPrice >= currentOpen ||
        (currentChangePct >= -1.2 && currentSpreadPct <= avgSpread20Pct && volRatio <= 0.95)));
  const spreadVsaPassed = spreadRatio >= 0.95 && isHealthyCurrentBar;

  const absorptionPassed =
    upDownVolRatio >= 1.05 && posInBasePct >= 55 && distFrom52WHighPct >= -22 && !recentUpthrust;

  const wyckoffCriteria = [
    {
      id: 1,
      label: 'Cấu trúc đỉnh & đáy sau cao hơn (HH-HL)',
      passed: hhHlPassed,
      value: `Đáy ${formatPrice(first20Low)}→${formatPrice(last20Low)} · Đỉnh ${formatPrice(first20High)}→${formatPrice(last20High)}`,
    },
    {
      id: 2,
      label: 'Nền giá tích lũy thu hẹp VCP (đa khung 25–80p)',
      passed: vcpBasePassed,
      value: `Nền ${baseWindow}p: ${baseRangePct}% (Nửa sau ${secondHalfRangePct.toFixed(1)}%)`,
    },
    {
      id: 3,
      label: 'Giá nằm nửa trên của nền (Trading Range)',
      passed: upperHalfPassed,
      value: `${posInBasePct}% chiều cao nền`,
    },
    {
      id: 4,
      label: 'Cạn kiệt cung nhịp chỉnh (No Supply / VDU)',
      passed: vduPassed,
      value: `Vol giảm ${Math.round(downVolAvgRatio * 100)}% TB50 · ${vduCount} phiên VDU`,
    },
    {
      id: 5,
      label: 'Cây nến SOS / Pocket Pivot dòng tiền vào',
      passed: sosPassed,
      value:
        lastSosBarsAgo === 0
          ? `Hôm nay SOS (Vol x${volRatio} TB)`
          : sosCount > 0
          ? `${sosCount} nến SOS / 15p (${lastSosBarsAgo}p trước)`
          : `Chưa có SOS (Vol x${volRatio} TB)`,
    },
    {
      id: 6,
      label: 'Không vi phạm đáy nền (10 phiên gần nhất)',
      passed: supportHeldPassed,
      value:
        priorBaseLow !== null
          ? `Đáy nền ${formatPrice(priorBaseLow)} (Min 10p: ${formatPrice(minCloseLast10)})`
          : 'Chưa đủ dữ liệu',
    },
    {
      id: 7,
      label: 'Spread nến mở rộng chiều tăng (VSA)',
      passed: spreadVsaPassed,
      value: `Spread T/G ${spreadRatio.toFixed(2)}x · Đóng nến ${Math.round(currentClosePos * 100)}%`,
    },
    {
      id: 8,
      label: 'Hấp thụ nguồn cung tại kháng cự',
      passed: absorptionPassed,
      value: `Vol T/G ${upDownVolRatio.toFixed(2)}x · ${distFrom52WHighPct}% đỉnh`,
    },
  ];

  const wyckoffPassedCount = wyckoffCriteria.filter((c) => c.passed).length;

  // 5. CỖ MÁY CHUYỂN TRẠNG THÁI WYCKOFF + PHƯƠNG ÁN A (ĐIỂM MUA CHẶT T+2.5)
  let wyckoffPhase: WyckoffPhaseLetter = 'Phase B';
  let phaseIndex = 1;
  let wyckoffPhaseName = 'Phase B — Tích lũy xây dựng nguyên nhân';
  let actionAdvice = 'Chờ quá trình thắt chặt biên độ nền giá VCP và cạn kiệt nguồn cung';
  let isBuyPhase = false;
  let buyPointCode: BuyPointCode = 'NONE';
  let buyPointLabel = '⏳ CHƯA CÓ ĐIỂM MUA CHUẨN (ĐỨNG NGOÀI / QUAN SÁT)';
  let buyPointDetail =
    'Cổ phiếu đang trong giai đoạn gom hàng đi ngang (Phase B). Tuyệt đối không mua sớm tránh chôn vốn.';
  const supportBaseRef = priorBaseLow !== null ? priorBaseLow : last20Low;
  let wyckoffBuyZone = `Chờ tín hiệu quanh ${formatPrice(sma20)} - ${formatPrice(pivotPrice)}`;
  let wyckoffStopLoss = `${formatPrice(supportBaseRef * 0.97)} (-3% dưới đáy nền)`;
  let completedPhases: string[] = ['Phase A'];
  let nextMilestone =
    'Cạn kiệt nguồn cung và xuất hiện nhịp rũ bỏ Spring (Phase C) hoặc nổ Vol SOS vượt nửa trên nền (Phase D)';
  let phaseProgressPct = 35;

  const isSevereDowntrendOrBreakdown =
    (priorBaseLow !== null && currentPrice < priorBaseLow * 0.96 && minCloseLast10 < priorBaseLow * 0.97) ||
    (distFrom52WHighPct < -32 && currentPrice < sma50 && sma50 < sma200 && posInBasePct < 25 && downVolAvgRatio > 1.15) ||
    (wyckoffPassedCount <= 1 && posInBasePct < 20 && currentPrice < sma20 && currentPrice < sma50);

  const isPhaseEEligible =
    !isSevereDowntrendOrBreakdown &&
    wyckoffPassedCount >= 6 &&
    posInBasePct >= 75 &&
    distFrom52WHighPct >= -12 &&
    currentPrice > sma50 &&
    sma50 > sma150 &&
    currentPrice > sma200 &&
    (currentPrice >= last20High * 0.985 || distFrom52WHighPct >= -6);

  const isPhaseDEligible =
    !isSevereDowntrendOrBreakdown &&
    !isPhaseEEligible &&
    wyckoffPassedCount >= 5 &&
    posInBasePct >= 48 &&
    (sosPassed || absorptionPassed || (hhHlPassed && upDownVolRatio >= 1.05)) &&
    currentPrice >= Math.min(sma20, sma50) * 0.985;

  const isPhaseCEligible =
    !isSevereDowntrendOrBreakdown &&
    !isPhaseEEligible &&
    !isPhaseDEligible &&
    (hasSpringAction ||
      (supportHeldPassed && vduPassed && posInBasePct <= 35 && minLowLast10 <= supportBaseRef * 1.03 && upDownVolRatio >= 0.95));

  // Điều kiện hấp thụ hàng T+2.5 sau cây nến SOS
  const t2SosHeld =
    lastSosBarsAgo === null ||
    (lastSosBarsAgo >= 2 && currentPrice >= lastSosLow * 0.99);

  if (isSevereDowntrendOrBreakdown) {
    wyckoffPhase = 'Phase A';
    phaseIndex = 0;
    wyckoffPhaseName = 'Phase A — Hãm đà giảm (SC / AR)';
    actionAdvice = 'Đứng ngoài quan sát, chưa tạo đáy xong';
    isBuyPhase = false;
    buyPointCode = 'NONE';
    buyPointLabel = '🚫 KHÔNG MUA (Phase A — Đang rơi)';
    buyPointDetail =
      'Cổ phiếu đang chịu áp lực bán tháo hoặc chưa tạo đáy cân bằng. Đứng ngoài chờ thiết lập Trading Range.';
    wyckoffBuyZone = 'Đứng ngoài';
    wyckoffStopLoss = `${formatPrice(lastBaseLow * 0.96)}`;
    completedPhases = [];
    nextMilestone = 'Tạo đáy Selling Climax (SC) và hồi phục Automatic Rally (AR) để xác lập biên độ tích lũy';
    phaseProgressPct = 15;
  } else if (isPhaseEEligible) {
    wyckoffPhase = 'Phase E';
    phaseIndex = 4;
    wyckoffPhaseName = 'Phase E — Đẩy giá thoát nền (Markup)';
    completedPhases = ['Phase A', 'Phase B', 'Phase C', 'Phase D'];
    nextMilestone = 'Duy trì xu hướng tăng giá Markup, giữ tới khi có tín hiệu bán';
    phaseProgressPct = 95;

    const priorCeiling = pivotPrice > 0 ? pivotPrice : last20High;
    const isCleanBreakoutToday =
      currentPrice > priorCeiling &&
      currentChangePct >= Math.max(2.0, sosGainMin) &&
      currentClosePos >= 0.75 &&
      (volRatio >= 1.35 || (!isIndex && currentChangePct >= limitPct * 0.88)) &&
      distFromSMA20Pct <= 4.0 &&
      !recentUpthrust;

    const isCleanBackUp =
      t2SosHeld &&
      distFromSMA20Pct >= -1.0 &&
      distFromSMA20Pct <= 3.5 &&
      volRatio <= 0.9 &&
      Math.abs(currentChangePct) <= Math.max(2.0, atr14Pct * 0.9) &&
      currentClosePos >= 0.42 &&
      !recentUpthrust;

    if (isCleanBreakoutToday || isCleanBackUp) {
      isBuyPhase = true;
      buyPointCode = 'BUY_3_BREAKOUT_BU';
      buyPointLabel = isCleanBreakoutToday
        ? '🚀 ĐIỂM MUA #3: Nổ Vol vượt đỉnh nền JAC (Gia tăng 20-30%)'
        : '🚀 ĐIỂM MUA #3: Back-up (BU) test đỉnh nền cạn cung (Gia tăng 20-30%)';
      buyPointDetail = isCleanBreakoutToday
        ? 'Phiên bứt phá vượt đỉnh nền đóng cửa cao kèm dòng tiền mạnh, tránh bẫy bulltrap ATC.'
        : 'Giá kiểm định lại trần nền vừa vượt với khối lượng cạn kiệt sau khi hàng T+2 đã hấp thụ ổn định.';
      actionAdvice = isCleanBreakoutToday
        ? 'Mua gia tăng 20–30% phiên nổ vượt đỉnh nền đóng cửa cao'
        : 'Mua gia tăng 20–30% nhịp test đỉnh nền vừa vượt (BU) Vol thấp';
      wyckoffBuyZone = `${formatPrice(Math.min(currentPrice, priorCeiling * 0.99))} – ${formatPrice(currentPrice * 1.01)}`;
      wyckoffStopLoss = `${formatPrice(Math.max(sma20 * 0.97, last20Low))}`;
    } else if (distFromSMA20Pct > 5.0 || posInBasePct > 96) {
      isBuyPhase = false;
      buyPointCode = 'HOLD_MARKUP';
      buyPointLabel = '🔒 NẮM GIỮ GỒNG LÃI (Phase E đã chạy xa nền — Cấm mua đuổi)';
      buyPointDetail = 'Cổ phiếu đã chạy xa điểm pivot bứt phá hoặc MA20. Tuyệt đối không mua đuổi, chỉ nắm giữ gồng lãi.';
      actionAdvice = 'Giữ hàng gồng lãi, chặn lãi theo MA20';
      wyckoffBuyZone = `Chờ chỉnh về MA20 (${formatPrice(sma20)})`;
      wyckoffStopLoss = `${formatPrice(sma20 * 0.97)} (MA20)`;
    } else {
      isBuyPhase = false;
      buyPointCode = 'NONE';
      buyPointLabel = '⏳ PHASE E — ĐANG TRONG SÓNG TĂNG, CHỜ TEST ĐỈNH NỀN (BU) HOẶC MA20';
      buyPointDetail = 'Cấu trúc Phase E khỏe nhưng phiên hiện tại chưa phải điểm kích hoạt Breakout hay Back-up cạn cung.';
      actionAdvice = 'Giữ vị thế đang có; mua mới chờ nhịp chỉnh Vol thấp về đỉnh nền hoặc MA20';
      wyckoffBuyZone = `Canh BU quanh ${formatPrice(priorCeiling)} · MA20 (${formatPrice(sma20)})`;
      wyckoffStopLoss = `${formatPrice(Math.max(sma20 * 0.97, last20Low))}`;
    }
  } else if (isPhaseDEligible) {
    wyckoffPhase = 'Phase D';
    phaseIndex = 3;
    wyckoffPhaseName = 'Phase D — SOS / LPS (Quan trọng nhất ⭐)';
    completedPhases = ['Phase A', 'Phase B', 'Phase C'];
    nextMilestone = 'Hấp thụ xong hàng T+2 quanh MA20 (LPS) hoặc nổ Vol vượt Pivot bước vào Phase E';
    phaseProgressPct = 75;

    const isTightLpsEntry =
      t2SosHeld &&
      distFromSMA20Pct >= -2.5 &&
      distFromSMA20Pct <= 2.8 &&
      volRatio <= 0.9 &&
      Math.abs(currentChangePct) <= Math.max(2.0, atr14Pct * 0.9) &&
      currentClosePos >= 0.38 &&
      !recentUpthrust &&
      (lastSowIdx < 0 || count - 1 - lastSowIdx > 5);

    const lpsLow = Math.min(currentPrice, sma20 > 0 ? sma20 : currentPrice);
    const lpsHigh = Math.max(currentPrice, sma20 > 0 ? sma20 * 1.02 : currentPrice * 1.01);

    if (isTightLpsEntry) {
      isBuyPhase = true;
      buyPointCode = 'BUY_2_LPS';
      buyPointLabel = '⭐ ĐIỂM MUA CHUẨN #2: Phase D — Test cung T+2 (LPS) quanh MA20';
      buyPointDetail =
        'Đã hấp thụ xong lượng hàng T+2 sau cây SOS và giá siết chặt quanh MA20 với áp lực bán suy kiệt.';
      actionAdvice = 'Giải ngân chủ lực 40–50% khi đã hấp thụ hàng T+2 của cây SOS và siết Vol quanh MA20';
      wyckoffBuyZone = `${formatPrice(lpsLow * 0.99)} – ${formatPrice(lpsHigh)}`;
      wyckoffStopLoss = `${formatPrice(Math.max(last20Low * 0.98, currentPrice * 0.93))}`;
    } else {
      isBuyPhase = false;
      buyPointCode = 'NONE';
      buyPointLabel = '⏳ PHASE D — ĐÃ CÓ DÒNG TIỀN SOS, CHỜ TEST CUNG T+2 QUANH MA20';
      buyPointDetail =
        'Cấu trúc Phase D tích cực nhưng giá đang lơ lửng hoặc chưa kiểm định xong lượng hàng T+2 về. Kiên nhẫn chờ nhịp chỉnh Vol thấp về sát MA20 hoặc vượt hẳn Pivot.';
      actionAdvice = `Chờ nhịp test cạn cung T+2 quanh MA20 (${formatPrice(sma20)}) hoặc nổ Vol vượt Pivot (${formatPrice(pivotPrice)})`;
      wyckoffBuyZone = `Canh LPS quanh MA20 (${formatPrice(sma20)}) · Pivot ${formatPrice(pivotPrice)}`;
      wyckoffStopLoss = `${formatPrice(Math.max(last20Low * 0.98, currentPrice * 0.93))}`;
    }
  } else if (isPhaseCEligible) {
    wyckoffPhase = 'Phase C';
    phaseIndex = 2;
    wyckoffPhaseName = 'Phase C — Spring / Test cạn cung';
    completedPhases = ['Phase A', 'Phase B'];
    nextMilestone = 'Xuất hiện cây nến SOS bứt phá vượt qua nửa trên nền kèm Volume lớn để chuyển sang Phase D';
    phaseProgressPct = 55;
    isBuyPhase = true;
    buyPointCode = 'BUY_1_SPRING';
    buyPointLabel = '🎯 ĐIỂM MUA #1: Phase C — Test Spring cạn cung (Thăm dò 20-30%)';
    buyPointDetail = 'Nhịp rũ bỏ Spring bẫy phe bán dưới đáy nền hoặc kiểm định đáy với thanh khoản cạn kiệt thành công.';
    actionAdvice = 'Mua thăm dò 20–30% khi nến rút chân và Test lại đáy nền Vol thấp';
    wyckoffBuyZone = `${formatPrice(supportBaseRef)} – ${formatPrice(supportBaseRef * 1.03)}`;
    wyckoffStopLoss = `${formatPrice(minLowLast10 * 0.975)}`;
  } else {
    wyckoffPhase = 'Phase B';
    phaseIndex = 1;
    wyckoffPhaseName = 'Phase B — Gom hàng đi ngang';
    completedPhases = ['Phase A'];
    nextMilestone =
      'Xuất hiện nhịp rũ bỏ Spring cạn cung (Phase C) hoặc nổ Vol SOS vượt nửa trên nền (Phase D)';
    phaseProgressPct = 35;
    isBuyPhase = false;
    buyPointCode = 'NONE';
    buyPointLabel = '⏳ CHƯA MUA (Phase B — Đi ngang gom hàng, chờ sang Phase C/D)';
    buyPointDetail =
      'Cổ phiếu đang tích lũy đi ngang hấp thụ nguồn cung trong Trading Range. Kiên nhẫn chờ điểm rũ bỏ hoặc bứt phá.';
    actionAdvice = 'Chờ rũ bỏ Spring (Phase C) hoặc nổ Vol SOS (Phase D)';
    wyckoffBuyZone = `Chờ quanh ${formatPrice(supportBaseRef)}`;
    wyckoffStopLoss = `${formatPrice(supportBaseRef * 0.96)}`;
  }

  return {
    wyckoffCriteria,
    wyckoffPassedCount,
    wyckoffPhase,
    phaseIndex,
    wyckoffPhaseName,
    actionAdvice,
    isBuyPhase,
    buyPointCode,
    buyPointLabel,
    buyPointDetail,
    wyckoffBuyZone,
    wyckoffStopLoss,
    completedPhases,
    nextMilestone,
    phaseProgressPct,
    diagnostics: {
      sosCount,
      sowCount,
      lastSosIdx,
      lastSowIdx,
      recentUpthrust,
      posInBasePct,
      baseRangePct,
      upDownVolRatio,
      downVolAvgRatio,
      vduCount,
      priorBaseLow,
      last40High: lastBaseHigh,
      last40Low: lastBaseLow,
      last20High,
      last20Low,
      baseWindow,
      atr14Pct: Number(atr14Pct.toFixed(2)),
      pivotPrice,
      t2SosHeld,
      hasSpringAction,
      isSevereDowntrendOrBreakdown,
      supportBaseRef,
      sma50Vol,
      volRatio,
    },
  };
}

export type WyckoffAnalysis = ReturnType<typeof analyzeWyckoff>;
