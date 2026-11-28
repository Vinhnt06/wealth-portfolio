import { NextResponse } from 'next/server';
import { lookupEmpirical } from '../../../../../features/market/utils/setupEmpirical';
import { EXIT_STOP_PCT, exitStopPrice, roundVnTickVnd } from '../../../../../features/market/utils/exitPlan';

export const runtime = 'nodejs';
export const preferredRegion = 'sin1';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface WinRateFactor {
  name: string;
  category: 'market' | 'wyckoff' | 'trend' | 'rs' | 'volume';
  score: number; // 0 - 100
  weight: number; // percentage
  deltaPct: number; // impact on win rate (-15 to +15)
  details: string;
}

/**
 * GET /api/market/minervini/win-rate?symbol=HPG
 * Quantitatively estimates empirical trading Win Rate based on:
 * 1. General Market Regime (VN-Index status & breadth) - 25%
 * 2. Wyckoff & VSA Accumulation Structure (Phase A-E & Buy Points) - 25%
 * 3. Minervini Trend Template & Stage 2 Quality - 20%
 * 4. Relative Strength (RS Rating) - 15%
 * 5. Volume Surge & Momentum (rVol & Price Change) - 15%
 * 
 * STRICT ZERO MOCK DATA: All figures derived from live DNSE/Entrade OHLC feeds.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get('symbol') || 'HPG').toUpperCase().trim();

  try {
    const origin = new URL(request.url).origin;

    // Concurrently fetch real analysis for target stock and market index
    const [stockRes, marketRes] = await Promise.all([
      fetch(`${origin}/api/market/minervini/analysis?symbol=${encodeURIComponent(symbol)}`, {
        cache: 'no-store',
      }).then((r) => r.json()).catch(() => null),
      fetch(`${origin}/api/market/minervini/analysis?symbol=VNINDEX`, {
        cache: 'no-store',
      }).then((r) => r.json()).catch(() => null),
    ]);

    const stockData = stockRes?.success ? stockRes.data : null;
    const marketData = marketRes?.success ? marketRes.data : null;

    if (!stockData) {
      return NextResponse.json({
        success: false,
        error: `Không thể phân tích dữ liệu kỹ thuật thực tế cho mã ${symbol}`,
      });
    }

    const exchange = (stockData.exchange as string) || 'HOSE';

    // Baseline Win Rate for a classic Minervini growth trader
    const baseWinRate = 45; // 45% default
    const factors: WinRateFactor[] = [];

    // ── 1. GENERAL MARKET REGIME (25% Weight) ──
    // Minervini Rule: "3 out of 4 stocks follow the market trend."
    // Ưu tiên đồng bộ trực tiếp với marketState từ engine chiến lược chung; chỉ fallback sang MA nếu thiếu marketState.
    let marketScore = 50;
    let marketDelta = 0;
    let marketDetails = 'Thị trường vận động trung tính';

    const msState = stockData.marketState?.state as 'FAVORABLE' | 'NEUTRAL' | 'UNFAVORABLE' | undefined;
    if (msState === 'FAVORABLE') {
      marketScore = 90;
      marketDelta = +8;
      marketDetails = 'VN-Index ở trạng thái Thuận lợi (Uptrend đồng thuận · giữ tỷ trọng chuẩn)';
    } else if (msState === 'NEUTRAL') {
      marketScore = 60;
      marketDelta = +2;
      marketDetails = 'VN-Index Trung tính (chọn lọc mã dẫn sóng, giữ kỷ luật T+2.5)';
    } else if (msState === 'UNFAVORABLE') {
      marketScore = 22;
      marketDelta = -8;
      marketDetails = 'VN-Index Bất lợi (rủi ro cao · chỉ theo dõi, hạn chế giải ngân mới)';
    } else if (marketData) {
      const vnClose = marketData.price;
      const vnSMA20 = marketData.sma20;
      const vnSMA50 = marketData.sma50;
      const vnSMA200 = marketData.sma200;
      const vnStage = marketData.stage;

      const isAboveSMA20 = vnSMA20 > 0 && vnClose >= vnSMA20;
      const isAboveSMA50 = vnSMA50 > 0 && vnClose >= vnSMA50;
      const isAboveSMA200 = vnSMA200 > 0 && vnClose >= vnSMA200;

      if (vnStage === 2 || (isAboveSMA50 && isAboveSMA200)) {
        marketScore = 85;
        marketDelta = +8;
        marketDetails = 'VN-Index nằm trên MA50 & MA200 (Thị trường Uptrend mạnh mẽ)';
      } else if (isAboveSMA20 && !isAboveSMA50) {
        marketScore = 55;
        marketDelta = +2;
        marketDetails = 'VN-Index phục hồi ngắn hạn trên MA20 nhưng dưới MA50';
      } else if (!isAboveSMA20 && isAboveSMA50) {
        marketScore = 48;
        marketDelta = -2;
        marketDetails = 'VN-Index điều chỉnh kiểm định đường MA50 ngày';
      } else {
        marketScore = 25;
        marketDelta = -8;
        marketDetails = 'VN-Index dưới MA20 & MA50 (Thị trường rủi ro cao / Downtrend)';
      }
    }

    factors.push({
      name: 'Môi Trường Thị Trường (VN-Index)',
      category: 'market',
      score: marketScore,
      weight: 25,
      deltaPct: marketDelta,
      details: marketDetails,
    });

    // ── 2. CẤU TRÚC TÍCH LŨY WYCKOFF & VSA (25% Weight) ──
    const wyckoff = stockData.wyckoff;
    let wyckoffScore = 50;
    let wyckoffDelta = 0;
    let wyckoffDetails = 'Đang phân tích cấu trúc nền giá Wyckoff';

    if (wyckoff) {
      const phase = wyckoff.phase; // Phase A, B, C, D, E
      const wyckoffPassed = wyckoff.passedCount || 0; // 0 to 8
      // Tín hiệu bị chặn bởi Trend Template thì không được gọi là "điểm mua"
      const wyckoffBlocked = Boolean(wyckoff.buyBlocked);
      const buyPoint = wyckoffBlocked
        ? 'Tín hiệu theo dõi — chưa đủ Trend Template'
        : (wyckoff.buyPointLabel || '').replace(/^[^\p{L}\p{N}]+/u, '');

      const hasActiveBuyTrigger =
        !wyckoffBlocked &&
        (wyckoff.buyPointCode === 'BUY_2_LPS' || wyckoff.buyPointCode === 'BUY_3_BREAKOUT_BU');

      if (phase === 'Phase D' || phase === 'Phase E') {
        if (hasActiveBuyTrigger) {
          wyckoffScore = 95;
          wyckoffDelta = +8;
          wyckoffDetails = `${wyckoff.phaseName} • Đạt ${wyckoffPassed}/8 tiêu chí Wyckoff & VSA (${buyPoint})`;
        } else {
          wyckoffScore = 78;
          wyckoffDelta = +4;
          wyckoffDetails =
            wyckoff.buyPointCode === 'HOLD_MARKUP'
              ? `${wyckoff.phaseName} • Đang chạy xa nền — giữ vị thế, không mua đuổi`
              : `${wyckoff.phaseName} • Đạt ${wyckoffPassed}/8 tiêu chí (Chờ nhịp test cung T+2 / BU cạn cung)`;
        }
      } else if (phase === 'Phase C') {
        wyckoffScore = 80;
        wyckoffDelta = +5;
        wyckoffDetails = `${wyckoff.phaseName} • Đạt ${wyckoffPassed}/8 tiêu chí (Nhịp Spring / Test cạn cung)`;
      } else if (phase === 'Phase B') {
        wyckoffScore = 50;
        wyckoffDelta = 0;
        wyckoffDetails = `${wyckoff.phaseName} • Đạt ${wyckoffPassed}/8 tiêu chí (Gom hàng xây dựng nguyên nhân)`;
      } else {
        wyckoffScore = 25;
        wyckoffDelta = -8;
        wyckoffDetails = `${wyckoff.phaseName} • Chỉ đạt ${wyckoffPassed}/8 tiêu chí (Hãm đà giảm SC/AR / Downtrend)`;
      }

      // Bonus/Penalty based on Wyckoff criteria checklist
      if (wyckoffPassed >= 7) wyckoffDelta += 2;
      else if (wyckoffPassed <= 2 && phase === 'Phase A') wyckoffDelta -= 2;

      // Cấu trúc tích lũy chưa được xu hướng xác nhận (Trend Template < 8/8): chỉ tính một nửa điểm cộng
      if (wyckoffBlocked && wyckoffDelta > 0) wyckoffDelta = Math.round(wyckoffDelta / 2);

      // Máy Wyckoff chỉ biết pha tích lũy: ở Stage 3/4 cách đọc đó KHÔNG áp dụng (xem wyckoffContext.ts) → không được cộng điểm
      const ctx = stockData.cycle;
      if (ctx && !ctx.coherent) {
        wyckoffScore = ctx.cycle === 'MARKDOWN' || ctx.cycle === 'DISTRIBUTION' ? 25 : 40;
        wyckoffDelta = ctx.bias === 'BEARISH' ? -5 : -2;
        wyckoffDetails = `Chu kỳ: ${ctx.cycle === 'MARKDOWN' ? 'Markdown (Stage 4)' : ctx.cycle === 'DISTRIBUTION' ? 'Phân phối (Stage 3)' : ctx.phase} • cách đọc tích lũy "${phase}" không áp dụng trong bối cảnh này`;
      }
    }

    factors.push({
      name: 'Cấu Trúc Nền Giá Wyckoff & VSA',
      category: 'wyckoff',
      score: wyckoffScore,
      weight: 25,
      deltaPct: wyckoffDelta,
      details: wyckoffDetails,
    });

    // ── 3. MINERVINI TREND TEMPLATE & STAGE 2 (20% Weight) ──
    const passedCount = stockData.passedCount || 0; // 0 to 8
    const isStage2 = stockData.isStage2Eligible || stockData.stage === 2;
    let trendScore = 30;
    let trendDelta = -6;
    let trendDetails = `Đạt ${passedCount}/8 tiêu chí Trend Template`;

    if (isStage2 && passedCount >= 7) {
      trendScore = 95;
      trendDelta = +8;
      trendDetails = `Chuẩn Giai đoạn 2 (Stage 2 Uptrend) • Đạt ${passedCount}/8 tiêu chí vàng`;
    } else if (passedCount >= 6) {
      trendScore = 75;
      trendDelta = +4;
      trendDetails = `Xu hướng tăng tích cực • Đạt ${passedCount}/8 tiêu chí Trend Template`;
    } else if (passedCount >= 4) {
      trendScore = 50;
      trendDelta = 0;
      trendDetails = `Tích lũy đi ngang / Chớm hồi • Đạt ${passedCount}/8 tiêu chí`;
    } else {
      trendScore = 25;
      trendDelta = -7;
      trendDetails = `Giai đoạn 4 hoặc Mẫu hình suy yếu • Chỉ đạt ${passedCount}/8 tiêu chí`;
    }

    factors.push({
      name: 'Mẫu Hình Xu Hướng (Trend Template)',
      category: 'trend',
      score: trendScore,
      weight: 20,
      deltaPct: trendDelta,
      details: trendDetails,
    });

    // ── 4. RELATIVE STRENGTH (RS RATING) (15% Weight) ──
    const rs = stockData.rsRating || 50;
    let rsScore = 50;
    let rsDelta = 0;
    let rsDetails = `RS Rating đạt ${rs}/99`;

    if (rs >= 85) {
      rsScore = 95;
      rsDelta = +6;
      rsDetails = `RS ${rs}/99: Top 15% cổ phiếu mạnh nhất toàn thị trường (Siêu Cổ Phiếu)`;
    } else if (rs >= 70) {
      rsScore = 78;
      rsDelta = +3;
      rsDetails = `RS ${rs}/99: Sức mạnh giá vượt trội hơn 70% cổ phiếu khác`;
    } else if (rs >= 50) {
      rsScore = 50;
      rsDelta = 0;
      rsDetails = `RS ${rs}/99: Sức mạnh giá trung bình toàn sàn`;
    } else {
      rsScore = 25;
      rsDelta = -4;
      rsDetails = `RS ${rs}/99: Cổ phiếu tụt hậu (Lagging), dòng tiền yếu`;
    }

    factors.push({
      name: 'Sức Mạnh Giá Tương Đối (RS Rating)',
      category: 'rs',
      score: rsScore,
      weight: 15,
      deltaPct: rsDelta,
      details: rsDetails,
    });

    // ── 5. VOLUME SURGE & MOMENTUM (15% Weight) ──
    let volScore = 50;
    let volDelta = 0;
    let volDetails = 'Khối lượng giao dịch ở mức bình thường';

    try {
      const paceRes = await fetch(`${origin}/api/market/volume-pace?symbol=${encodeURIComponent(symbol)}&days=20`, {
        cache: 'no-store',
      }).then((r) => r.json()).catch(() => null);

      if (paceRes?.success && paceRes.metrics) {
        // During a live session the raw rVol is partial; use the projected full-day rVol instead.
        const rawRVol = paceRes.metrics.rVol || 1.0;
        const projRVol = paceRes.metrics.projectedRVol || 0;
        const rVol = paceRes.isTodayLive && projRVol > 0 ? projRVol : rawRVol;
        const changePct = stockData.changePct || 0;

        if (rVol >= 1.5 && changePct > 0) {
          volScore = 90;
          volDelta = +6;
          volDetails = `Nổ Vol ${rVol}x SMA20 kèm giá tăng (+${changePct}%): Dòng tiền tổ chức tham gia quyết liệt`;
        } else if (rVol >= 1.2 && changePct >= 0) {
          volScore = 70;
          volDelta = +3;
          volDetails = `Thanh khoản tăng ${rVol}x so với trung bình 20 phiên`;
        } else if (rVol < 0.7) {
          volScore = 35;
          volDelta = -3;
          volDetails = `Thanh khoản cạn kiệt (${rVol}x SMA20), dòng tiền chưa xác nhận`;
        } else {
          volScore = 50;
          volDelta = 0;
          volDetails = `Khối lượng đạt ${rVol}x trung bình 20 phiên`;
        }
      }
    } catch {
      // Fallback
    }

    factors.push({
      name: 'Xung Lực Dòng Tiền & Nổ Vol',
      category: 'volume',
      score: volScore,
      weight: 15,
      deltaPct: volDelta,
      details: volDetails,
    });

    // Rule-based win-rate estimate (NOT a backtested probability): base rate + sum of factor deltas
    const totalDelta = marketDelta + wyckoffDelta + trendDelta + rsDelta + volDelta;
    let calculatedWinRate = Math.round(baseWinRate + totalDelta);

    // Minervini constraint: Win rates in real trading realistically range from 28% to 68%
    calculatedWinRate = Math.max(28, Math.min(68, calculatedWinRate));

    // ── 6. CONFIDENCE LEVEL BASED ON CONVERGENCE OF EVIDENCE ──
    const positiveFactors = factors.filter((f) => f.deltaPct > 0);
    const negativeFactors = factors.filter((f) => f.deltaPct < 0);
    const positiveCount = positiveFactors.length;
    const negativeCount = negativeFactors.length;

    let confidence: 'CAO' | 'TRUNG BÌNH' | 'THẤP' = 'TRUNG BÌNH';
    let confidenceReason = '';
    let recommendedRiskNav = '1.0% NAV';

    if (positiveCount >= 4 && marketDelta >= 0) {
      confidence = 'CAO';
      confidenceReason = `Hội tụ cao: ${positiveCount}/5 trụ cột đồng thuận tăng. Thiên thời - địa lợi cùng pha.`;
      recommendedRiskNav = '1.5% - 2.0% NAV (Quy mô chuẩn)';
    } else if (negativeCount >= 3 || (marketDelta < 0 && trendDelta < 0)) {
      confidence = 'THẤP';
      confidenceReason = `Rủi ro cao: ${negativeCount}/5 trụ cột suy thoái (Stage 4 / Downtrend).`;
      recommendedRiskNav = '0% - 0.5% NAV (Đứng ngoài cầm tiền)';
    } else {
      confidence = 'TRUNG BÌNH';
      confidenceReason = `Phân hóa tín hiệu: ${positiveCount} trụ cột tăng / ${negativeCount} trụ cột cản trở.`;
      recommendedRiskNav = '0.75% - 1.0% NAV (Mua thăm dò)';
    }

    // ── 7. OPTIMAL SETUP PARAMETERS (WYCKOFF & MINERVINI CRITERIA) ──
    // Analysis API reports stock prices in thousand VND (e.g. 20.9); normalize everything to full VND
    const rawPrice = stockData.price || 0;
    const priceUnit = rawPrice > 0 && rawPrice < 1000 ? 1000 : 1;
    const currentPrice = Math.round(rawPrice * priceUnit);
    let optimalStopLossPct = 6.0;
    let optimalStopPrice = currentPrice > 0 ? Math.round(currentPrice * 0.94) : 0;
    let optimalStopLossReason = 'Cắt lỗ chuẩn Minervini (tối đa 6-7%)';
    let setupQuality: 'OK' | 'STOP_TOO_WIDE' | 'STRUCTURE_BROKEN' = 'OK';
    let setupWarning: string | null = null;

    // Parse first numeric token (handles "28.5", "28,5", "28.5 (-3% ...)", "28,500")
    const parseStopValue = (raw: unknown): number => {
      if (typeof raw === 'number') return raw;
      if (typeof raw !== 'string') return 0;
      const m = raw.match(/\d[\d.,]*/);
      if (!m) return 0;
      let tok = m[0].replace(/[.,]+$/, '');
      // Thousands separators like "28,500" or "28.500" (3 digits after the separator, no other separator)
      if (/^\d{1,3}([.,]\d{3})+$/.test(tok)) tok = tok.replace(/[.,]/g, '');
      else tok = tok.replace(',', '.');
      const v = parseFloat(tok);
      return Number.isFinite(v) ? v : 0;
    };

    const stopVal = parseStopValue(stockData.wyckoff?.stopLossPrice);
    if (stopVal > 0 && currentPrice > 0) {
      const normStop = stopVal < 1000 ? Math.round(stopVal * 1000) : Math.round(stopVal);
      if (currentPrice <= normStop) {
        setupQuality = 'STRUCTURE_BROKEN';
        setupWarning = `Giá hiện tại đã nằm dưới/ngang mốc cắt lỗ cấu trúc (${normStop.toLocaleString('vi-VN')} đ): cấu trúc nền đã gãy, KHÔNG nên mua mới.`;
        optimalStopLossReason = 'Cấu trúc đã gãy — dùng mốc tham chiếu -6%, không khuyến nghị vào lệnh';
      } else {
        const rawStopPct = Number((((currentPrice - normStop) / currentPrice) * 100).toFixed(1));
        if (rawStopPct >= 2.5 && rawStopPct <= 8.0) {
          optimalStopLossPct = rawStopPct;
          optimalStopPrice = normStop;
          optimalStopLossReason = `Cắt lỗ -${rawStopPct}% (${normStop.toLocaleString('vi-VN')} đ) dưới đáy nhịp Spring / LPS chuẩn Wyckoff`;
        } else if (rawStopPct > 8.0) {
          setupQuality = 'STOP_TOO_WIDE';
          setupWarning = `Đáy cấu trúc Wyckoff cách giá -${rawStopPct}% (> 8%). Điểm vào hiện tại quá xa nền: giảm khối lượng mua hoặc chờ nhịp thu hẹp.`;
          optimalStopLossPct = 7.0;
          optimalStopPrice = Math.round(currentPrice * 0.93);
          optimalStopLossReason = `Đáy nền cách -${rawStopPct}%; dùng trần Minervini -7% (cấu trúc KHÔNG được bảo vệ)`;
        } else {
          optimalStopLossPct = 3.5;
          optimalStopPrice = Math.round(currentPrice * 0.965);
          optimalStopLossReason = `Cắt lỗ chặt chẽ -3.5% theo điểm pivot`;
        }
      }
    }

    // Mức cắt lỗ đề xuất theo quy tắc bán đã kiểm chứng (utils/exitPlan.ts). Phần cấu trúc ở trên chỉ còn dùng để cảnh báo.
    optimalStopLossPct = EXIT_STOP_PCT;
    optimalStopPrice = currentPrice > 0 ? roundVnTickVnd(exitStopPrice(currentPrice), exchange, 'down') : 0;
    optimalStopLossReason = `Cắt lỗ −${EXIT_STOP_PCT}% theo quy tắc bán của ứng dụng (làm tròn bước giá ${exchange})`;

    // 52-week high: kháng cự phía trên gần nhất
    const high52W = Math.round((stockData.high52W || 0) * priceUnit);
    const distToHigh52WPct =
      high52W > 0 && currentPrice > 0 ? Number((((high52W - currentPrice) / currentPrice) * 100).toFixed(1)) : null;

    // Mục tiêu KHÔNG được suy thẳng từ mức cắt lỗ (như vậy R:R luôn = 2.5 và kỳ vọng gần như luôn dương).
    //  - Trần lý tưởng: 2.5R, tối đa 3R và +25% (lãi trung bình của lệnh thắng, không phải kỳ vọng tối đa)
    //  - Mã CHƯA đạt Stage 2 (8/8) mà giá còn cách đỉnh 52 tuần > 5% có vùng cung phía trên thật:
    //    nếu đỉnh đó thấp hơn trần lý tưởng thì mục tiêu bị chặn ở đỉnh 52 tuần → R:R thấp, kỳ vọng phản ánh đúng
    //  - Mã dẫn dắt đã đạt Stage 2 8/8, hoặc giá sát/vượt đỉnh (<= 5%): kỳ vọng là phá đỉnh mới → dùng trần lý tưởng
    const MAX_TARGET_R = 3;
    const MAX_TARGET_PCT = 25;
    const idealTargetPct = Math.min(optimalStopLossPct * 2.5, optimalStopLossPct * MAX_TARGET_R, MAX_TARGET_PCT);
    const hasOverheadResistance = distToHigh52WPct !== null && distToHigh52WPct > 5 && passedCount < 8;
    const cappedByResistance = hasOverheadResistance && (distToHigh52WPct as number) < idealTargetPct;
    const optimalTargetGainPct = Number(
      (cappedByResistance ? Math.max(1, distToHigh52WPct as number) : idealTargetPct).toFixed(1)
    );
    const optimalTargetPrice = currentPrice > 0 ? roundVnTickVnd(currentPrice * (1 + optimalTargetGainPct / 100), exchange, 'up') : 0;
    const optimalTargetReason = cappedByResistance
      ? `Bị chặn bởi đỉnh 52 tuần (+${optimalTargetGainPct}%) — R:R ${(optimalTargetGainPct / optimalStopLossPct).toFixed(1)}:1, kháng cự gần hơn mục tiêu lý tưởng`
      : `Mục tiêu R:R ${(optimalTargetGainPct / optimalStopLossPct).toFixed(1)}:1 (+${optimalTargetGainPct}%) — giới hạn ≤ 3R. Đây là mục tiêu theo kế hoạch R, không phải dự báo giá`;

    // ── 8. THỰC NGHIỆM: thống kê backtest thật thay cho công thức đoán ──
    // Chế độ thị trường dùng đúng định nghĩa của backtest: VN-Index trên cả MA50 và MA200.
    const marketUp: boolean | null = marketData
      ? marketData.sma50 > 0 && marketData.sma200 > 0 && marketData.price > marketData.sma50 && marketData.price > marketData.sma200
      : null;
    const empirical = lookupEmpirical({
      passedCount,
      marketUp,
      stopPct: optimalStopLossPct,
      targetPct: optimalTargetGainPct,
      // Khi quyết định hợp nhất là MUA, dùng thống kê trên đúng tín hiệu MUA của ứng dụng
      buySignal: stockData.decision?.newBuyer?.action === 'BUY',
    });
    const heuristicWinRate = calculatedWinRate;
    // Có đủ mẫu thì tỷ lệ thắng = thực nghiệm; không thì mới quay về công thức đoán
    const finalWinRate = empirical.available && empirical.net ? Number(empirical.net.winRate.toFixed(1)) : calculatedWinRate;

    // Minervini Practical Action Advice
    let advice = '';
    if (empirical.available && empirical.net) {
      const e = empirical.net.expectancyPct;
      const [lo, hi] = empirical.net.expectancyCI;
      const gate =
        passedCount < 8
          ? `Cổ phiếu mới đạt ${passedCount}/8 Trend Template (${stockData.stageName}) nên chưa được phép giải ngân theo kỷ luật Minervini. `
          : '';
      if (empirical.significance === 'NEGATIVE') {
        advice = `${gate}Backtest ${empirical.n} lệnh cho kỳ vọng sau chi phí ${e}%/lệnh (95%: ${lo}% → ${hi}%): ÂM rõ rệt (đã hiệu chỉnh vì thử nhiều tổ hợp) với bộ quy tắc này. Cần chọn lọc chặt hơn hoặc đứng ngoài.`;
      } else if (empirical.significance === 'POSITIVE') {
        advice = `${gate}Backtest ${empirical.n} lệnh cho kỳ vọng sau chi phí ${e}%/lệnh (95%: ${lo}% → ${hi}%): DƯƠNG rõ rệt trong mẫu lịch sử (đã hiệu chỉnh vì thử nhiều tổ hợp; chưa kiểm chứng ngoài mẫu, có thiên lệch sống sót).`;
      } else {
        advice = `${gate}Backtest ${empirical.n} lệnh cho kỳ vọng sau chi phí ${e}%/lệnh (95%: ${lo}% → ${hi}%): chưa đủ bằng chứng thống kê về lợi thế (khoảng tin cậy chứa 0, hoặc chưa vượt ngưỡng sau khi hiệu chỉnh vì thử nhiều tổ hợp). Lợi thế phải đến từ chọn lọc thêm (mẫu hình chặt, thị trường thuận lợi) và kỷ luật cắt lỗ.`;
      }
    } else if (calculatedWinRate >= 55) {
      advice = `Hội tụ đủ 3 yếu tố 'Thiên thời - Địa lợi - Nhân hòa': Thị trường ủng hộ, cổ phiếu ở ${wyckoff?.phaseName || 'Stage 2'}, RS cao (${rs}). Bạn có thể giải ngân với mức rủi ro tối đa 1.5% - 2.0% NAV.`;
    } else if (calculatedWinRate >= 45) {
      advice = `Xác suất thắng ở mức cân bằng (${calculatedWinRate}%). ${wyckoff?.actionAdvice || 'Chờ tín hiệu cạn cung'}. Minervini khuyên giữ R:R tối thiểu 2.5:1.`;
    } else {
      advice = `Xác suất thắng thấp (${calculatedWinRate}%) do thị trường hoặc cổ phiếu đang ở ${stockData.stageName} (${wyckoff?.phaseName || ''}). Minervini & Wyckoff khuyên: Đứng ngoài quan sát, ưu tiên giữ tiền mặt!`;
    }

    // ── Giá vào lệnh: khi đang CHỜ điểm vào thì mua ở pivot (không phải giá hiện tại) ──
    // Cắt lỗ, mục tiêu và khối lượng phải tính từ giá thực sự sẽ vào lệnh.
    const decisionInfo = stockData.decision as
      | { newBuyer: { action: string; size: string }; headline: string; alignment: string; triggersUp?: Array<{ code: string; value?: number }> }
      | undefined;
    const pivotTrigger = decisionInfo?.triggersUp?.find((t) => t.code === 'BREAK_PIVOT_WITH_VOLUME');
    const pivotPrice = pivotTrigger?.value ? roundVnTickVnd(pivotTrigger.value * priceUnit, exchange, 'up') : 0;
    const entryAtPivot = decisionInfo?.newBuyer?.action === 'WAIT' && pivotPrice > currentPrice && currentPrice > 0;
    const entryPrice = entryAtPivot ? pivotPrice : currentPrice;
    const stopPriceFromEntry = entryAtPivot ? roundVnTickVnd(entryPrice * (1 - optimalStopLossPct / 100), exchange, 'down') : optimalStopPrice;
    const targetPriceFromEntry = entryAtPivot ? roundVnTickVnd(entryPrice * (1 + optimalTargetGainPct / 100), exchange, 'up') : optimalTargetPrice;
    // Chưa phải điểm mua (TRÁNH): mức cắt lỗ chỉ để tham khảo, không phải kế hoạch giao dịch
    const stopReasonFinal =
      decisionInfo?.newBuyer?.action === 'AVOID'
        ? `Mốc tham khảo −${optimalStopLossPct}% — hiện chưa phải điểm mua`
        : entryAtPivot
          ? `${optimalStopLossReason} · tính từ giá vào theo pivot`
          : optimalStopLossReason;

    return NextResponse.json({
      success: true,
      symbol,
      autoWinRate: finalWinRate,
      winRateSource: empirical.available ? 'BACKTEST' : 'HEURISTIC',
      heuristicWinRate,
      baseWinRate,
      totalDelta,
      winRateNote: empirical.available
        ? `Thực nghiệm từ backtest ${empirical.n} lệnh lịch sử (không phải dự báo)`
        : 'Ước lượng theo quy tắc (điểm các trụ cột), không phải xác suất đã backtest — chưa đủ mẫu backtest',
      empirical,
      confidence,
      confidenceReason,
      recommendedRiskNav,
      advice,
      summary: {
        marketStatus: marketData ? marketData.stageName : 'N/A',
        stockStage: stockData.stageName,
        wyckoffPhase: wyckoff?.phaseName || 'N/A',
        wyckoffBuyPoint: wyckoff?.buyBlocked
          ? 'Tín hiệu theo dõi — chưa đủ Trend Template'
          : wyckoff?.buyPointLabel || 'Chưa có điểm mua',
        stage: stockData.stage,
        decision: decisionInfo ? { action: decisionInfo.newBuyer.action, size: decisionInfo.newBuyer.size, headline: decisionInfo.headline, alignment: decisionInfo.alignment } : null,
        exchange: stockData.exchange,
        passedCount,
        passedCriteria: `${passedCount}/8`,
        wyckoffPassedCriteria: `${wyckoff?.passedCount || 0}/8`,
        rsRating: rs,
      },
      optimalSetup: {
        stopLossPct: optimalStopLossPct,
        stopLossPrice: stopPriceFromEntry,
        stopLossReason: stopReasonFinal,
        entryPrice,
        entryBasis: entryAtPivot ? 'PIVOT' : 'MARKET',
        pivotPrice: pivotPrice || null,
        targetGainPct: optimalTargetGainPct,
        targetPrice: targetPriceFromEntry,
        targetReason: optimalTargetReason,
        rrRatio: Number((optimalTargetGainPct / optimalStopLossPct).toFixed(2)),
        setupQuality,
        setupWarning,
        high52W,
        distToHigh52WPct,
      },
      factors,
    });
  } catch (err: unknown) {
    console.error('Error computing auto win rate:', err);
    return NextResponse.json({
      success: false,
      error: err instanceof Error ? err.message : 'Lỗi tính toán tỷ lệ thắng tự động',
    });
  }
}
