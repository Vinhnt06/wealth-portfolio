import { NextResponse } from 'next/server';
import { EXIT_RULE_TEXT, exitStopPrice, isSellSignal, roundVnTickK } from '../../../../../features/market/utils/exitPlan';
import { analyzeWyckoff } from '../../../../../features/market/utils/wyckoffEngine';
import { classifyStage, STAGE_NAME_VI, STAGE_NAME_CONFIRMED_VI } from '../../../../../features/market/utils/stageEngine';
import { detectDistribution, buildCycleContext } from '../../../../../features/market/utils/wyckoffContext';
import { buildDecision } from '../../../../../features/market/utils/decisionEngine';
import { lookupEvidence } from '../../../../../features/market/utils/decisionEvidence';
import { assessFundamentals, type QuarterRec, type FundamentalsResult } from '../../../../../features/market/utils/fundamentalsEngine';
import { MARKET_STATE_EVIDENCE, MarketStateKey } from '../../../../../features/market/utils/marketState';
import { getSectorStrengthTable } from '../../../../../features/market/utils/sectorStrengthServer';
import { SECTOR_MAPPING } from '../../../../../features/market/data/sectorMapping';
import { readFinancialsDatabase, fetchStockValuationLive } from '../../../../../features/market/services/financialsSyncService';
import stockDatabase from '../../../../../features/market/data/stockDatabase.json';
import {
  MinerviniAnalysisResult,
  MinerviniCriterion,
  MinerviniStrategySignal,
  AIRecommendation,
  HeatAnalysis,
  CapitalAllocationPlan,
  CapitalTranche,
  HeatCriterion,
} from '../../../../../features/market/types/minervini.types';

import { isMarketIndex, getMarketIndexMeta, VN_MARKET_INDEXES } from '../../../../../features/market/constants/marketIndexes';
import {
  calcRawIbdRs,
  calcStrictSMA,
  computePercentileRsAgainstUniverse,
} from '../../../../../features/market/utils/minerviniEvaluator';
import { fetchOhlc } from '../../../../../features/market/utils/ohlcSource';
import { fetchEntradeSnapshot } from '../../../../../features/market/utils/entradeSnapshot';
import { rsiFromAverages } from '../../../../../features/market/utils/generalEvaluationIndicators';
import { loadLatestScan } from '../../../../../features/market/utils/marketScan';
import { expectedVolumeShare, projectDayVolume, vnClock } from '../../../../../features/market/utils/sessionVolume';
import { SECTOR_TONE_TEXT } from '../../../../../features/market/i18n/decision';

export const runtime = 'nodejs';
export const preferredRegion = 'sin1';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const STOCK_MAP = new Map<string, { name: string; exchange: string; sector: string }>();
(stockDatabase as Array<{ symbol: string; name: string; exchange: string; sector?: string }>).forEach((item) => {
  STOCK_MAP.set(item.symbol.toUpperCase(), {
    name: item.name,
    exchange: item.exchange,
    sector: item.sector || 'Chung',
  });
});
VN_MARKET_INDEXES.forEach((idx) => {
  STOCK_MAP.set(idx.symbol.toUpperCase(), {
    name: idx.name,
    exchange: idx.exchange,
    sector: idx.sector,
  });
});

/**
 * GET /api/market/minervini/analysis?symbol=PVP
 * Computes Mark Minervini Trend Template (8/8 Criteria) & RS Rating
 * Primary data sourced from DNSE Entrade API.
 */
// Sức khỏe doanh nghiệp: ưu tiên bản chụp trong cơ sở dữ liệu, thiếu thì gọi trực tiếp Vietcap IQ (có giới hạn thời gian); cache để không gọi lặp
const fundamentalsCache = new Map<string, { ts: number; value: FundamentalsResult }>();
async function getFundamentals(symbol: string): Promise<FundamentalsResult> {
  const hit = fundamentalsCache.get(symbol);
  const ttl = hit?.value.state === 'NO_DATA' ? 30 * 60 * 1000 : 6 * 3600 * 1000;
  if (hit && Date.now() - hit.ts < ttl) return hit.value;
  let quarters: QuarterRec[] | undefined;
  try {
    quarters = readFinancialsDatabase()?.data?.[symbol]?.quarterlyHistory;
    if (!quarters || quarters.length < 5) {
      const live = await Promise.race([
        fetchStockValuationLive(symbol),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      quarters = live?.quarterlyHistory;
    }
  } catch {
    quarters = undefined;
  }
  const value = assessFundamentals(quarters);
  fundamentalsCache.set(symbol, { ts: Date.now(), value });
  return value;
}

// Chế độ thị trường (VN-Index trên cả MA50 & MA200) — cache 5 phút để không gọi DNSE cho mỗi mã
let marketRegimeCache: { ts: number; up: boolean | null } | null = null;
async function getMarketUp(): Promise<boolean | null> {
  const now = Date.now();
  if (marketRegimeCache && now - marketRegimeCache.ts < 5 * 60 * 1000) return marketRegimeCache.up;
  try {
    const to = Math.floor(now / 1000);
    const from = to - 500 * 24 * 3600;
    const j = await fetchOhlc({ kind: 'index', symbol: 'VNINDEX', from, to, resolution: '1D' });
    const c: number[] = j?.c || [];
    if (c.length < 200) throw new Error('not enough index candles');
    const avg = (n: number) => c.slice(-n).reduce((a, b) => a + b, 0) / n;
    const up = c[c.length - 1] > avg(50) && c[c.length - 1] > avg(200);
    marketRegimeCache = { ts: now, up };
    return up;
  } catch {
    marketRegimeCache = { ts: now, up: null };
    return null;
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get('symbol') || 'PVP').toUpperCase().trim();
  const livePriceParam = parseFloat(searchParams.get('livePrice') || '0');
  const liveVolParam = parseInt(searchParams.get('liveVol') || '0', 10);

  const isIndex = isMarketIndex(symbol);
  const indexMeta = getMarketIndexMeta(symbol);
  const stockInfo = indexMeta || STOCK_MAP.get(symbol) || {
    name: isIndex ? `Chỉ số ${symbol}` : `Công ty CP ${symbol}`,
    exchange: isIndex ? (symbol.includes('HNX') ? 'HNX' : symbol === 'UPCOM' ? 'UPCOM' : 'HOSE') : 'HOSE',
    sector: isIndex ? 'Chỉ số thị trường' : 'Chung',
  };

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    // Fetch 2 years of daily OHLC candles from DNSE (no-store for realtime accuracy)
    const fromSec = nowSec - 730 * 24 * 3600;
    const endpointType = isIndex ? 'index' : 'stock';
    const data = await fetchOhlc({ kind: endpointType, symbol, from: fromSec, to: nowSec, resolution: '1D' });
    if (!data) throw new Error('Không lấy được nến từ cả DNSE và Vietcap');

    if (!data.t || !Array.isArray(data.t) || data.t.length < 50) {
      return NextResponse.json({
        success: false,
        symbol,
        message: 'Dữ liệu nến không đủ để phân tích Minervini (yêu cầu tối thiểu 50 phiên)',
      });
    }

    const closes: number[] = [...data.c];
    const highs: number[] = [...data.h];
    const lows: number[] = [...data.l];
    const volumes: number[] = [...data.v];
    const opens: number[] = Array.isArray(data.o) && data.o.length === data.c.length ? [...data.o] : [...data.c];

    // Trong phiên, nến ngày của nguồn chưa có hôm nay: ghép nến hôm nay từ nến phút. Nếu không, giá sống sẽ đè lên
    // nến hôm qua làm sai % thay đổi, MA và mọi chỉ báo phía sau.
    const vnDay = (sec: number) => new Date((sec + 7 * 3600) * 1000).toISOString().slice(0, 10);
    const clock = vnClock();
    const inSession = clock.isWeekday && clock.minutes >= 9 * 60 && clock.minutes < 15 * 60;
    let lastBarIsToday = vnDay(data.t[data.t.length - 1]) === vnDay(nowSec);
    if (inSession && !lastBarIsToday) {
      const today = await fetchEntradeSnapshot(symbol, endpointType, true);
      if (today && today.date === vnDay(nowSec)) {
        opens.push(today.open);
        highs.push(today.high);
        lows.push(today.low);
        closes.push(today.price);
        volumes.push(today.volume);
        lastBarIsToday = true;
      }
    }
    const count = closes.length;

    // Đồng bộ giá & khối lượng khớp lệnh Realtime (nếu truyền từ WebSocket tick trên Frontend)
    if (livePriceParam > 0 && (lastBarIsToday || !inSession)) {
      const normalizedLivePrice =
        !isIndex && closes[count - 1] < 500 && livePriceParam >= 1000
          ? Math.round((livePriceParam / 1000) * 100) / 100
          : livePriceParam;
      closes[count - 1] = normalizedLivePrice;
      if (normalizedLivePrice > highs[count - 1]) highs[count - 1] = normalizedLivePrice;
      if (normalizedLivePrice < lows[count - 1]) lows[count - 1] = normalizedLivePrice;
    }
    if (lastBarIsToday && liveVolParam > (volumes[count - 1] || 0)) {
      volumes[count - 1] = liveVolParam;
    }

    const currentPrice = closes[count - 1];
    const prevPrice = count > 1 ? closes[count - 2] : currentPrice;
    const currentChange = currentPrice - prevPrice;
    const currentChangePct = prevPrice > 0 ? (currentChange / prevPrice) * 100 : 0;
    const currentVol = volumes[count - 1] || 0;
    // Khối lượng dở dang so với các phiên đủ sẽ luôn trông như "cạn cung": quy về cả phiên trước khi đánh giá
    if (inSession && lastBarIsToday && count > 21) {
      const normalDay = volumes.slice(count - 21, count - 1).reduce((a, b) => a + b, 0) / 20;
      volumes[count - 1] = Math.round(projectDayVolume(currentVol, normalDay, expectedVolumeShare()));
    }

    // Moving Averages: SMA50, SMA150, SMA200 (Strict period requirement)
    const rawSma20 = count >= 20 ? calcStrictSMA(closes, 20, count - 1) : 0;
    const rawSma50 = count >= 50 ? calcStrictSMA(closes, 50, count - 1) : 0;
    const rawSma150 = count >= 150 ? calcStrictSMA(closes, 150, count - 1) : 0;
    const rawSma200 = count >= 200 ? calcStrictSMA(closes, 200, count - 1) : 0;

    const sma20 = Math.round(rawSma20 * 100) / 100;
    const sma50 = Math.round(rawSma50 * 100) / 100;
    const sma150 = Math.round(rawSma150 * 100) / 100;
    const sma200 = Math.round(rawSma200 * 100) / 100;

    const distFromSMA20Pct = sma20 > 0 ? Math.round(((currentPrice - sma20) / sma20) * 1000) / 10 : 0;
    const distFromSMA50Pct = sma50 > 0 ? Math.round(((currentPrice - sma50) / sma50) * 1000) / 10 : 0;

    // SMA200 22-sessions ago (1 month slope check) & 11-sessions ago (2 weeks check)
    const hasEnoughDataForSMA200Slope = count >= 222 && rawSma200 > 0;
    const rawSma200Past = hasEnoughDataForSMA200Slope ? calcStrictSMA(closes, 200, count - 1 - 22) : 0;
    const rawSma200Mid = count >= 211 && rawSma200 > 0 ? calcStrictSMA(closes, 200, count - 1 - 11) : 0;
    const sma200Past = Math.round(rawSma200Past * 100) / 100;
    const sma200SlopeUp =
      hasEnoughDataForSMA200Slope &&
      rawSma200Past > 0 &&
      rawSma200 > rawSma200Past &&
      (rawSma200Mid === 0 || rawSma200 >= rawSma200Mid * 0.999);

    // 52-week High and Low (last 252 trading sessions)
    const lookback52W = Math.min(252, count);
    const high52W = Math.round(Math.max(...highs.slice(count - lookback52W)) * 100) / 100;
    const low52W = Math.round(Math.min(...lows.slice(count - lookback52W)) * 100) / 100;

    const distFrom52WHighPct = high52W > 0 ? Math.round(((currentPrice - high52W) / high52W) * 1000) / 10 : 0;
    const distFrom52WLowPct = low52W > 0 ? Math.round(((currentPrice - low52W) / low52W) * 1000) / 10 : 0;

    // RS Rating Calculation (IBD / Minervini formula: 40% Q1 + 20% Q2 + 20% Q3 + 20% Q4)
    const { rawRsScore } = calcRawIbdRs(closes);

    let rsRating = Math.min(99, Math.max(1, Math.round(55 + rawRsScore * 90)));
    let rsRank: number | undefined;
    let rsUniverseTotal: number | undefined;

    // 1. Xếp hạng theo bản quét toàn thị trường mới nhất, cùng nguồn với Bộ lọc Minervini
    let resolvedFromScan = false;
    const scanRows = loadLatestScan()?.data ?? [];
    const matched = scanRows.find((it) => it.symbol?.toUpperCase() === symbol);
    if (matched && typeof matched.rsRating === 'number' && typeof matched.rsRank === 'number') {
      rsRating = matched.rsRating;
      rsRank = matched.rsRank;
      rsUniverseTotal = matched.rsUniverseTotal || scanRows.length;
      resolvedFromScan = true;
    } else {
      const universeScores = scanRows.map((it) => it.rawRsScore).filter((v): v is number => typeof v === 'number');
      if (universeScores.length > 0) {
        const pctRes = computePercentileRsAgainstUniverse(rawRsScore, universeScores);
        rsRating = pctRes.rsRating;
        rsRank = pctRes.rank;
        rsUniverseTotal = pctRes.total;
        resolvedFromScan = true;
      }
    }

    // 2. Fallback: Fetch True Percentile RS Rating from Spring Boot Backend Service
    if (!resolvedFromScan) {
      try {
        const backendRsRes = await fetch(`http://localhost:8080/api/market/rs-rating/${symbol}`, {
          signal: AbortSignal.timeout(1500),
          next: { revalidate: 300 },
        });
        if (backendRsRes.ok) {
          const rsJson = await backendRsRes.json();
          if (rsJson.success && rsJson.data?.rsRating) {
            rsRating = rsJson.data.rsRating;
            rsRank = rsJson.data.rank;
            rsUniverseTotal = rsJson.data.totalStocks;
          }
        }
      } catch {
        // Backend offline -> use formula-based fallback
      }
    }

    // Evaluate 8 Minervini Trend Template Criteria matching exact VN TERMINAL Pro format
    // Giá tính theo nghìn đồng. Luôn cố định số lẻ để cột số trong panel thẳng hàng (9.80 / 10.70 / 11.00)
    const formatK = (val: number) => {
      const k = val > 1000 ? val / 1000 : val;
      return k >= 100 ? k.toFixed(1) : k.toFixed(2);
    };

    const criteria: MinerviniCriterion[] = [
      {
        id: 1,
        label: 'Giá > MA150 và > MA200',
        description: 'Giá cổ phiếu phải nằm trên cả đường MA 150 ngày và MA 200 ngày',
        passed: sma150 > 0 && sma200 > 0 && currentPrice > sma150 && currentPrice > sma200,
        value: sma150 > 0 && sma200 > 0
          ? `${currentPrice} > MA150(${sma150}) & MA200(${sma200})`
          : 'Chưa đủ dữ liệu nến (cần ≥ 200 phiên)',
        comparisonValue: sma150 > 0 && sma200 > 0 ? `${formatK(currentPrice)} / ${formatK(sma150)} / ${formatK(sma200)}` : 'N/A',
      },
      {
        id: 2,
        label: 'MA150 > MA200',
        description: 'Đường MA 150 ngày phải nằm trên đường MA 200 ngày',
        passed: sma150 > 0 && sma200 > 0 && sma150 > sma200,
        value: sma150 > 0 && sma200 > 0
          ? `MA150(${sma150}) ${sma150 > sma200 ? '>' : '<='} MA200(${sma200})`
          : 'Chưa đủ dữ liệu nến (cần ≥ 200 phiên)',
        comparisonValue: sma150 > 0 && sma200 > 0 ? `${formatK(sma150)} > ${formatK(sma200)}` : 'N/A',
      },
      {
        id: 3,
        label: 'MA200 dốc lên (≥1 tháng)',
        description: 'Đường MA 200 ngày đang trong xu hướng dốc lên tối thiểu 22 phiên',
        passed: sma200SlopeUp,
        value: !hasEnoughDataForSMA200Slope
          ? 'Chưa đủ dữ liệu (cần ≥ 222 phiên)'
          : sma200SlopeUp
          ? 'Đang dốc lên (+)'
          : 'Đi ngang hoặc dốc xuống (-)',
        comparisonValue: hasEnoughDataForSMA200Slope ? `${formatK(sma200)} vs ${formatK(sma200Past)}` : 'N/A',
      },
      {
        id: 4,
        label: 'MA50 > MA150 & MA200',
        description: 'Đường MA 50 ngày phải nằm trên cả đường MA 150 ngày và MA 200 ngày',
        passed: sma50 > 0 && sma150 > 0 && sma200 > 0 && sma50 > sma150 && sma50 > sma200,
        value: sma50 > 0 && sma150 > 0 && sma200 > 0
          ? `MA50(${sma50}) vs MA150(${sma150}) & MA200(${sma200})`
          : 'Chưa đủ dữ liệu nến (cần ≥ 200 phiên)',
        comparisonValue: sma50 > 0 && sma150 > 0 && sma200 > 0 ? `${formatK(sma50)} / ${formatK(sma150)} / ${formatK(sma200)}` : 'N/A',
      },
      {
        id: 5,
        label: 'Giá > MA50',
        description: 'Giá cổ phiếu hiện tại nằm trên đường trung bình MA 50 ngày',
        passed: sma50 > 0 && currentPrice > sma50,
        value: `${currentPrice} ${sma50 > 0 && currentPrice > sma50 ? '>' : '<='} MA50(${sma50})`,
        comparisonValue: sma50 > 0 ? `${formatK(currentPrice)} / ${formatK(sma50)}` : 'N/A',
      },
      {
        id: 6,
        label: 'Giá ≥ 30% trên đáy 52 tuần',
        description: 'Giá hiện tại cao hơn tối thiểu 30% so với mức đáy 52 tuần',
        passed: distFrom52WLowPct >= 30,
        value: `+${distFrom52WLowPct}% so với đáy 52T (${low52W})`,
        comparisonValue: `${distFrom52WLowPct > 0 ? '+' : ''}${distFrom52WLowPct}%`,
      },
      {
        id: 7,
        label: 'Giá trong 25% dưới đỉnh 52 tuần',
        description: 'Giá hiện tại không được cách xa quá 25% so với mức đỉnh 52 tuần',
        passed: distFrom52WHighPct >= -25,
        value: `${distFrom52WHighPct}% so với đỉnh 52T (${high52W})`,
        comparisonValue: `${distFrom52WHighPct}%`,
      },
      {
        id: 8,
        label: 'Sức mạnh giá RS Rating (≥ 70)',
        description: 'Điểm sức mạnh giá tương đối theo trọng số IBD Minervini đạt tối thiểu 70 điểm',
        passed: rsRating >= 70,
        value: rsRank && rsUniverseTotal
          ? `RS Rating: ${rsRating}/99 điểm (Top ${rsRank}/${rsUniverseTotal} thị trường)`
          : `RS Rating: ${rsRating}/99 điểm`,
        comparisonValue: `${rsRating}`,
      },
    ];

    const passedCount = criteria.filter((c) => c.passed).length;
    const isStage2Eligible = passedCount === 8;

    // Stage 1→4 theo thứ tự chu kỳ (Weinstein / Minervini) — logic trong utils/stageEngine.ts, đã kiểm chứng trên lịch sử.
    // Stage KHÔNG còn suy từ số tiêu chí đạt: nó dựa vào MA150 (độ dốc + xu hướng trước đó) và vị trí của giá.
    const stageResult = classifyStage({ closes, highs, lows, passedCount });
    const stage: 1 | 2 | 3 | 4 = stageResult.stage;
    const stageName = stage === 2 && passedCount === 8 ? STAGE_NAME_CONFIRMED_VI : STAGE_NAME_VI[stage];

    // Zero Mock Data: Không bịa đặt số liệu thống kê winRate hay profitPct giả
    const signals: MinerviniStrategySignal[] = [];

    // Sức mạnh ngành: xếp hạng 20 ngành ICB theo trung vị lợi suất 3 tháng của MỌI mã đủ thanh khoản trong ngành
    // (utils/sectorStrength.ts). Nhãn ngành = thuận/ngược gió theo xếp hạng này.
    // KHÔNG dùng góc phần tư RRG: kiểm chứng 16 nhóm ngành × 8 năm (tháng sau so với VN-Index) cho thấy từ 7/2022
    // góc "Dẫn dắt" khung tuần còn kém nhất (−0,32 điểm %), "Cải thiện" khung ngày −0,46; RS-Ratio chỉ so với
    // 14 kỳ gần nhất nên đổi góc ở 64–75% số lần quan sát. Xếp hạng 3 tháng: 4 ngành mạnh − 4 yếu
    // = +2,85 điểm %/quý (19/28 quý dương; từ 7/2022 +1,19, 10/16). 6 tháng không tốt hơn trên cùng mẫu.
    const icbSector = SECTOR_MAPPING[symbol] || stockInfo.sector || '';
    const sectorStrength = isIndex ? undefined : getSectorStrengthTable().find((s) => s.sector === icbSector);
    const matchedSectorName = sectorStrength?.sector || stockInfo.sector || 'Chung';
    const sectorRank = sectorStrength?.rank ? `Top ${sectorStrength.rank} / ${sectorStrength.total} ngành` : undefined;
    const sectorRS =
      sectorStrength?.rank && sectorStrength.total > 1
        ? Math.round(99 - ((sectorStrength.rank - 1) / (sectorStrength.total - 1)) * 98)
        : undefined;
    const sectorStatus =
      sectorStrength?.rank && sectorStrength.tone !== 'UNKNOWN' ? SECTOR_TONE_TEXT[sectorStrength.tone].vi : undefined;

    // Wyckoff & VSA (Volume Spread Analysis) — logic nằm trong utils/wyckoffEngine.ts (module thuần, kiểm thử được)
    const wy = analyzeWyckoff({
      opens,
      highs,
      lows,
      closes,
      volumes,
      isIndex,
      sma20,
      sma50,
      sma150,
      sma200,
      distFrom52WHighPct,
      exchange: stockInfo.exchange,
    });
    const { wyckoffCriteria, wyckoffPassedCount, wyckoffPhase, phaseIndex, wyckoffPhaseName, buyPointCode, buyPointLabel, buyPointDetail, wyckoffBuyZone, wyckoffStopLoss, completedPhases, nextMilestone, phaseProgressPct } = wy;
    let { actionAdvice, isBuyPhase } = wy;

    // ── BỐI CẢNH & QUYẾT ĐỊNH HỢP NHẤT (Stage × Wyckoff) ──
    // Máy Wyckoff chỉ biết các pha tích lũy trong 40 phiên gần nhất; ở đây đặt nó vào bối cảnh Stage (và nhận diện phân phối)
    // rồi hợp nhất với Trend Template thành MỘT quyết định, xem utils/decisionEngine.ts để biết quy tắc ưu tiên khi hai khung lệch nhau.
    const dist = detectDistribution({ opens, highs, lows, closes, volumes });
    const cycleContext = buildCycleContext({ stage: stageResult, wy, dist });
    // ── Trạng thái thị trường (MA200 · độ rộng · biến động) — cổng tỷ trọng mua, đã kiểm chứng (utils/marketState.ts) ──
    // Một cổng duy nhất: Bất lợi → không mở vị thế mới; Thuận lợi/Trung tính → mua theo điểm mua.
    let marketState: { state: MarketStateKey; date: string; provisional: boolean; buySize: number } | null = null;
    try {
      const ms = await fetch(`${new URL(request.url).origin}/api/market/state`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) }).then((r) => r.json());
      const cur = ms?.data?.current;
      if (ms?.success && cur?.state) {
        marketState = { state: cur.state, date: cur.date, provisional: Boolean(cur.provisional), buySize: MARKET_STATE_EVIDENCE[cur.state as MarketStateKey].buySize };
      }
    } catch {
      // không có trạng thái thì không gắn cờ
    }
    // Nguồn trạng thái lỗi thì dùng tạm quy tắc đơn giản: VN-Index dưới MA50/MA200 coi như bất lợi
    const marketUp = isIndex ? null : marketState ? marketState.state !== 'UNFAVORABLE' : await getMarketUp();
    const decision = buildDecision({
      stage: stageResult,
      ttPassed: passedCount,
      ttFailedIds: criteria.filter((c) => !c.passed).map((c) => c.id),
      ctx: cycleContext,
      rsRating,
      price: currentPrice,
      ma20: sma20,
      ma50: sma50,
      ma150: sma150,
      ma200: sma200,
      pivot: wy.diagnostics.pivotPrice,
      baseLow: wy.diagnostics.priorBaseLow,
      distFromSMA20Pct: wy.diagnostics.posInBasePct,
      marketUp,
    });

    // Điểm mua của Wyckoff chỉ được coi là LỆNH MUA khi quyết định hợp nhất cho phép mua (Stage 2 đủ 8/8 + Wyckoff đúng thời điểm).
    // Giữ nguyên chẩn đoán pha & nhãn tín hiệu để người dùng vẫn thấy, nhưng không để hai nơi nói hai điều khác nhau.
    const buyBlocked = isBuyPhase && decision.newBuyer.action !== 'BUY';
    const buyBlockedReason = buyBlocked
      ? decision.headline === 'WAIT_MARKET'
        ? 'Cổ phiếu đạt chuẩn nhưng thị trường đang Bất lợi. Chưa mở vị thế mới.'
        : decision.drivers.stage !== 'OK'
        ? `Chưa đạt Trend Template (${passedCount}/8 · Stage ${stage}). Chỉ theo dõi, chưa giải ngân.`
        : 'Stage 2 đủ chuẩn nhưng Wyckoff chưa tới điểm vào hoặc đang có dấu hiệu phân phối. Chỉ theo dõi, chưa giải ngân.'
      : undefined;
    if (buyBlocked) {
      isBuyPhase = false;
      actionAdvice =
        decision.headline === 'WAIT_MARKET'
          ? 'Chỉ theo dõi — chờ thị trường thoát trạng thái Bất lợi'
          : decision.drivers.stage !== 'OK'
          ? 'Chỉ theo dõi — chờ đủ 8/8 Trend Template (Stage 2) trước khi giải ngân'
          : 'Chỉ theo dõi — chờ Wyckoff xác nhận điểm vào (Phase D/E) và hết dấu hiệu phân phối';
    }
    const decisionEvidence = lookupEvidence(decision.headline, decision.holder.action);

    // ── Yếu tố bổ sung (THÔNG TIN, không đổi quyết định): sức khỏe doanh nghiệp & vị thế ngành ──
    // Kiểm chứng lịch sử CHƯA kết luận được tác động của hai yếu tố này (xem scripts/validate_quality_factors.mjs),
    // nên chỉ hiển thị và cảnh báo, không dùng làm điều kiện mua/bán.
    const fundamentals = isIndex ? null : await getFundamentals(symbol);
    const sectorInfo = {
      name: matchedSectorName,
      rank: sectorStrength?.rank ?? null,
      total: sectorStrength?.rank ? sectorStrength.total : null,
      tone: sectorStrength?.tone ?? ('UNKNOWN' as const),
      status: sectorStatus ?? null,
    };
    const qualityFlags: string[] = [];
    if (decision.newBuyer.action === 'BUY' || decision.drivers.stage === 'OK') {
      if (fundamentals?.state === 'WEAK') qualityFlags.push(fundamentals.lossMaking ? 'FUND_LOSS_MAKING' : 'FUND_PROFIT_FALLING');
      if (sectorInfo.tone === 'HEADWIND') qualityFlags.push('SECTOR_HEADWIND');
    }

    if (marketState?.state === 'UNFAVORABLE' && decision.drivers.stage === 'OK') qualityFlags.unshift('MARKET_UNFAVORABLE');

    // ── Indicators for Heat & Extended Analysis (RSI, MACD) ──
    // 1. RSI(14) - Wilder smoothing (khớp với RSI trên chart)
    const rsiPeriod = 14;
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 1; i <= rsiPeriod && i < count; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) avgGain += diff;
      else avgLoss += Math.abs(diff);
    }
    avgGain /= rsiPeriod;
    avgLoss /= rsiPeriod;
    for (let i = rsiPeriod + 1; i < count; i++) {
      const diff = closes[i] - closes[i - 1];
      avgGain = (avgGain * (rsiPeriod - 1) + (diff > 0 ? diff : 0)) / rsiPeriod;
      avgLoss = (avgLoss * (rsiPeriod - 1) + (diff < 0 ? -diff : 0)) / rsiPeriod;
    }
    const rsi14 = Number(rsiFromAverages(avgGain, avgLoss).toFixed(1));

    // 2. MACD (12, 26, 9)
    let ema12 = closes[0];
    let ema26 = closes[0];
    const k12 = 2 / (12 + 1);
    const k26 = 2 / (26 + 1);
    const k9 = 2 / (9 + 1);
    const macdLineSeries: number[] = [];
    for (let i = 0; i < count; i++) {
      ema12 = i === 0 ? closes[0] : closes[i] * k12 + ema12 * (1 - k12);
      ema26 = i === 0 ? closes[0] : closes[i] * k26 + ema26 * (1 - k26);
      macdLineSeries.push(ema12 - ema26);
    }
    let signalEMA = macdLineSeries[0];
    for (let i = 0; i < count; i++) {
      signalEMA = i === 0 ? macdLineSeries[0] : macdLineSeries[i] * k9 + signalEMA * (1 - k9);
    }
    const macdValue = Number(macdLineSeries[count - 1].toFixed(2));
    const macdSignalValue = Number(signalEMA.toFixed(2));
    const rawMacdHist = macdLineSeries[count - 1] - signalEMA;
    const macdHist = Number(rawMacdHist.toFixed(2));
    // Theo dấu của histogram: ngưỡng cố định 0,05 nghìn đồng là quá rộng với cổ phiếu giá thấp
    const macdStatus: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = rawMacdHist > 0 ? 'BULLISH' : rawMacdHist < 0 ? 'BEARISH' : 'NEUTRAL';

    // 3. ATR(14) - Average True Range (Đo lường biến động giá chuẩn Mark Minervini)
    let sumTR = 0;
    const atrPeriod = 14;
    for (let i = Math.max(1, count - atrPeriod); i < count; i++) {
      const high = highs[i];
      const low = lows[i];
      const prevClose = closes[i - 1];
      const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
      sumTR += tr;
    }
    const atr14 = Number((sumTR / atrPeriod).toFixed(2));
    const atrPct = Number(((atr14 / (currentPrice || 1)) * 100).toFixed(1));

    // 4. Swing High Resistance Pivot & Swing Low Support (30 phiên gần nhất)
    const swingLookback = Math.min(30, count);
    const recentHighs = highs.slice(count - swingLookback);
    const recentLows = lows.slice(count - swingLookback);
    const swingHigh = Number(Math.max(...recentHighs).toFixed(1));
    const swingLow = Number(Math.min(...recentLows).toFixed(1));

    // Khối lượng trung bình 20 phiên & Ngưỡng Volume Bùng nổ (Vol Breakout)
    const sma20Vol = Math.round(
      volumes.slice(Math.max(0, count - 20)).reduce((a, b) => a + b, 0) / Math.min(20, count)
    );
    const breakoutVolTrigger = Math.round(sma20Vol * 1.3);

    // ── 3. Heat & Extended Analysis Checklist (co giãn theo ATR% của từng mã VN) ──
    let heatScore = 15;
    let isOverextended = false;
    let climaxWarning = false;

    const atrScale = atrPct > 0 ? Math.max(0.85, Math.min(1.6, atrPct / 2.5)) : 1;
    const ma20SafeLimit = Number((5.0 * atrScale).toFixed(1));
    const ma20HotLimit = Number((8.0 * atrScale).toFixed(1));
    const ma20ClimaxLimit = Number((10.0 * atrScale).toFixed(1));
    const ma50SafeLimit = Number((14.0 * atrScale).toFixed(1));
    const ma50HotLimit = Number((20.0 * atrScale).toFixed(1));

    // Check 1: Khoảng cách MA20 (Ngưỡng chuẩn Minervini nới theo độ biến động ATR)
    let ma20Status: 'SAFE' | 'WARNING' | 'DANGER' = 'SAFE';
    if (distFromSMA20Pct > ma20HotLimit) {
      ma20Status = 'DANGER';
      heatScore += 35;
      isOverextended = true;
    } else if (distFromSMA20Pct > ma20SafeLimit) {
      ma20Status = 'WARNING';
      heatScore += 18;
    } else if (distFromSMA20Pct < -ma20SafeLimit) {
      // Đang rơi sâu dưới MA20
      ma20Status = 'WARNING';
    }

    // Check 2: Khoảng cách MA50
    let ma50Status: 'SAFE' | 'WARNING' | 'DANGER' = 'SAFE';
    if (distFromSMA50Pct > ma50HotLimit) {
      ma50Status = 'DANGER';
      heatScore += 30;
      isOverextended = true;
    } else if (distFromSMA50Pct > ma50SafeLimit) {
      ma50Status = 'WARNING';
      heatScore += 12;
    }

    // Check 3: RSI 14
    let rsiStatus: 'SAFE' | 'WARNING' | 'DANGER' = 'SAFE';
    if (rsi14 >= 72) {
      rsiStatus = 'DANGER';
      heatScore += 25;
      isOverextended = true;
    } else if (rsi14 >= 62) {
      rsiStatus = 'WARNING';
      heatScore += 10;
    }

    // Check 4: MACD Momentum
    let macdCheckStatus: 'SAFE' | 'WARNING' | 'DANGER' = 'SAFE';
    if (macdStatus === 'BEARISH') {
      macdCheckStatus = 'WARNING';
      heatScore += 10;
    }

    // Check 5: Tăng từ đáy 52 tuần
    let baseRunStatus: 'SAFE' | 'WARNING' | 'DANGER' = 'SAFE';
    if (distFrom52WLowPct >= 120) {
      baseRunStatus = 'WARNING';
      heatScore += 10;
    }

    if (distFromSMA20Pct > ma20ClimaxLimit && rsi14 > 70 && distFrom52WHighPct >= -5) {
      climaxWarning = true;
      isOverextended = true;
      heatScore = Math.max(85, heatScore);
    }

    heatScore = Math.min(100, Math.max(10, heatScore));
    let heatLevel: 'COOL' | 'WARM' | 'HOT' | 'OVERHEATED' = 'COOL';
    let heatLabel = 'Hạ nhiệt an toàn (Cool)';

    if (isOverextended || heatScore >= 75) {
      heatLevel = heatScore >= 80 ? 'OVERHEATED' : 'HOT';
      heatLabel = heatScore >= 80 ? 'Cực kỳ quá nóng (Overheated) 🚨' : 'Tăng nóng / Extended ⚠️';
    } else if (heatScore >= 40 || Math.abs(distFromSMA20Pct) > ma20SafeLimit * 0.8) {
      heatLevel = 'WARM';
      heatLabel = 'Ấm vừa phải (Đang hạ nhiệt)';
    }

    const heatCriteria: HeatCriterion[] = [
      {
        id: 'ma20_dist',
        label: 'Khoảng cách tới MA20',
        currentValue: `${distFromSMA20Pct > 0 ? '+' : ''}${distFromSMA20Pct}%`,
        threshold: `An toàn: ≤ +${ma20SafeLimit}% | Nóng: > +${ma20HotLimit}% (theo ATR ${atrPct}%)`,
        status: ma20Status,
        note:
          ma20Status === 'DANGER'
            ? 'Dãn quá xa MA20, rủi ro điều chỉnh cao'
            : ma20Status === 'WARNING'
            ? 'Đang mở rộng biên độ hoặc rướn'
            : 'Sát đường hỗ trợ MA20 (An toàn)',
      },
      {
        id: 'ma50_dist',
        label: 'Khoảng cách tới MA50',
        currentValue: `${distFromSMA50Pct > 0 ? '+' : ''}${distFromSMA50Pct}%`,
        threshold: `An toàn: ≤ +${ma50SafeLimit}% | Nóng: > +${ma50HotLimit}% (theo ATR ${atrPct}%)`,
        status: ma50Status,
        note:
          ma50Status === 'DANGER'
            ? 'Tăng dốc đứng so với xu hướng trung hạn'
            : ma50Status === 'WARNING'
            ? 'Tăng tốt trên MA50'
            : 'Gần nền hỗ trợ MA50',
      },
      {
        id: 'rsi14',
        label: 'Chỉ báo Quá Mua RSI(14)',
        currentValue: `${rsi14}`,
        threshold: 'Lý tưởng: 45 - 65 | Quá mua: > 70',
        status: rsiStatus,
        note:
          rsiStatus === 'DANGER'
            ? 'Vùng quá mua cực đại (RSI > 72)'
            : rsiStatus === 'WARNING'
            ? 'Động lượng mua mạnh'
            : 'Vùng động lượng cân bằng',
      },
      {
        id: 'macd_momentum',
        label: 'Xung lượng MACD (12,26,9)',
        currentValue: `${macdValue} vs ${macdSignalValue} (Hist: ${macdHist})`,
        threshold: 'Tích cực: Hist ≥ 0 | Tiêu cực: Hist < 0',
        status: macdCheckStatus,
        note:
          macdStatus === 'BEARISH'
            ? 'MACD cắt dưới Signal — Đang suy yếu/điều chỉnh ngắn hạn'
            : 'MACD trên Signal — Xung lượng tăng duy trì',
      },
      {
        id: 'low52w_run',
        label: 'Biên độ tăng từ đáy 52T',
        currentValue: `+${distFrom52WLowPct}%`,
        threshold: 'Đầu sóng: < 60% | Cuối sóng: > 120%',
        status: baseRunStatus,
        note:
          distFrom52WLowPct >= 120
            ? 'Sóng tăng đã kéo dài (Late Stage Base)'
            : 'Biên độ tăng trong tầm kiểm soát',
      },
    ];

    const heatAnalysis: HeatAnalysis = {
      isOverextended,
      heatLevel,
      heatScore,
      heatLabel,
      distFromSMA20Pct,
      distFromSMA50Pct,
      rsi14,
      macdStatus,
      macdHist,
      climaxWarning,
      criteria: heatCriteria,
    };

    // ── 4. AI Recommendation & Action Classification ──
    // QUY TẮC BẮT BUỘC SỐ 1: BỘ LỌC XU HƯỚNG MARK MINERVINI (TREND TEMPLATE GATEKEEPER)
    const failedCriteria = criteria.filter((c) => !c.passed).map((c) => c.label);
    const onlyMissingC6 = passedCount === 7 && criteria.some((c) => c.id === 6 && !c.passed) && stage === 2;
    const trendGatePassed = passedCount === 8 && currentPrice > sma200 && stage === 2;

    let action: AIRecommendation['action'] = 'CHỜ TÍN HIỆU WYCKOFF';
    let actionType: AIRecommendation['actionType'] = 'WAIT_PULLBACK';
    let actionColor: AIRecommendation['actionColor'] = 'amber';
    let shouldBuyNow = false;
    let headline = '';
    let summary = '';
    let buySuitabilityScore = 50;
    let decisionVerdict: AIRecommendation['decisionVerdict'] = 'WAIT';
    let decisionVerdictText = 'KHUYẾN NGHỊ: CHƯA NÊN MUA NGAY';
    let trendGateMessage = '';

    // Loại bỏ hoàn toàn gợi ý bắt đáy ("bắt dao rơi") trên cổ phiếu gãy trend để thống nhất kỷ luật Trend Template
    const bottomFishing = undefined;

    if (decision.newBuyer.action === 'BUY') {
      const isFullSize = decision.newBuyer.size === 'FULL';
      trendGateMessage = '✓ ĐỒNG THUẬN TREND TEMPLATE 8/8 + WYCKOFF + THỊ TRƯỜNG CHUNG';
      action = isFullSize ? 'MUA GIA TĂNG (LẦN 2)' : 'MUA THĂM DÒ (LẦN 1)';
      actionType = isFullSize ? 'BUY_ADD' : 'BUY_PILOT';
      actionColor = 'emerald';
      shouldBuyNow = true;
      buySuitabilityScore = isFullSize ? 90 : 82;
      decisionVerdict = 'BUY_NOW';
      decisionVerdictText = isFullSize
        ? 'KHUYẾN NGHỊ: ĐỦ ĐIỀU KIỆN MUA CHUẨN (MINERVINI + WYCKOFF)'
        : 'KHUYẾN NGHỊ: MUA THĂM DÒ NỬA VỊ THẾ (KIỂM SOÁT RỦI RO T+2.5)';
      headline = isFullSize
        ? `Đủ chuẩn Stage 2 (8/8) & Wyckoff ${wyckoffPhaseName} — Kích hoạt giải ngân`
        : `Đủ chuẩn Stage 2 (8/8) & Wyckoff ${wyckoffPhaseName} — Thăm dò tỷ trọng vừa phải`;
      summary = isOverextended
        ? `Tín hiệu tổng hợp cho phép giải ngân vị thế thăm dò, tuy nhiên giá đang hơi dãn khỏi MA20 (${distFromSMA20Pct}%). Chỉ mua đúng kỷ luật với lệnh cắt lỗ -7% sau T+2.5.`
        : `Cổ phiếu thỏa mãn 8/8 Trend Template, dòng tiền Wyckoff thuận chiều và bối cảnh VN-Index ủng hộ. Có thể giải ngân theo kế hoạch kim tự tháp T+2.5 bên dưới.`;
    } else if (decision.headline === 'WAIT_MARKET') {
      trendGateMessage = '✓ CỔ PHIẾU ĐẠT CHUẨN 8/8 — ĐANG CHỜ VN-INDEX THOÁT BẤT LỢI';
      action = 'CHỜ THỊ TRƯỜNG CHUNG (VN-INDEX)';
      actionType = 'WAIT_PULLBACK';
      actionColor = 'amber';
      shouldBuyNow = false;
      buySuitabilityScore = 45;
      decisionVerdict = 'WAIT';
      decisionVerdictText = 'KHUYẾN NGHỊ: CHỜ VN-INDEX XÁC NHẬN AN TOÀN';
      headline = `Đạt 8/8 Trend Template nhưng thị trường chung đang Bất lợi`;
      summary = `Cổ phiếu rất khỏe (RS ${rsRating}/99) nhưng quy tắc Minervini cho thấy phần lớn mã sẽ chịu áp lực khi VN-Index dưới MA50/MA200. Đưa vào watchlist, chưa giải ngân mới.`;
    } else if (onlyMissingC6) {
      trendGateMessage = `THEO DÕI ĐẦU SÓNG (7/8 TIÊU CHÍ — CHỈ THIẾU C6 +30% ĐÁY 52T)`;
      action = 'THEO DÕI (ĐẠT 7/8 - THIẾU C6)';
      actionType = 'WATCH';
      actionColor = 'amber';
      shouldBuyNow = false;
      buySuitabilityScore = 52;
      decisionVerdict = 'WAIT';
      decisionVerdictText = 'THEO DÕI SỚM: ĐẠT 7/8 — CHỜ VƯỢT +30% TỪ ĐÁY 52 TUẦN';
      headline = `Watchlist đầu sóng: Đạt 7/8 tiêu chí, mới cách đáy 52T +${distFrom52WLowPct}%`;
      summary = `Cổ phiếu đã vào cấu trúc Stage 2 (RS ${rsRating}/99) nhưng biên độ hồi từ đáy 52 tuần chưa đạt mốc +30% (thường gặp ở cổ phiếu vốn hóa lớn giai đoạn đầu sóng). Theo dõi cho tới khi đạt đủ 8/8.`;
    } else if (decision.newBuyer.action === 'WAIT') {
      trendGateMessage = isOverextended
        ? '⚠ ĐẠT STAGE 2 NHƯNG GIÁ QUÁ NÓNG — KHÔNG MUA ĐUỔI'
        : '✓ ĐẠT CHUẨN XU HƯỚNG — CHỜ WYCKOFF XÁC NHẬN ĐIỂM VÀO';
      action = isOverextended ? 'CẤM MUA ĐUỔI (QUÁ NÓNG)' : 'CHỜ TÍN HIỆU WYCKOFF';
      actionType = isOverextended ? 'NO_BUY_EXTENDED' : 'WAIT_PULLBACK';
      actionColor = isOverextended ? 'rose' : 'amber';
      shouldBuyNow = false;
      buySuitabilityScore = isOverextended ? 35 : 62;
      decisionVerdict = 'WAIT';
      decisionVerdictText = isOverextended
        ? 'CẢNH BÁO: KHÔNG MUA ĐUỔI — CHỜ KÉO NGƯỢC CẠN CUNG'
        : 'KHUYẾN NGHỊ: CHỜ WYCKOFF XÁC NHẬN ĐIỂM VÀO HOẶC KÉO NGƯỢC';
      headline = isOverextended
        ? `Đạt Stage 2 nhưng đang rướn nóng (Cách MA20 ${distFromSMA20Pct}% · MA50 ${distFromSMA50Pct}%)`
        : `Stage 2 Tăng trưởng — Chờ điểm vào Wyckoff & kiểm định MA20 (${sma20})`;
      summary = isOverextended
        ? `Cổ phiếu đang cách xa vùng hỗ trợ động, dễ gặp rung lắc ngắn hạn khiến hàng T+2.5 chưa về đã chạm dừng lỗ. Kiên nhẫn chờ giá tích lũy lại hoặc kéo ngược về MA20.`
        : `Cổ phiếu đạt Trend Template (RS ${rsRating}/99) nhưng pha Wyckoff (${wyckoffPhaseName}) chưa xác nhận điểm bứt phá an toàn. Theo dõi chặt hỗ trợ MA20 (${sma20}).`;
    } else if (isSellSignal(decision.holder.action)) {
      trendGateMessage = `VI PHẠM CẤU TRÚC XU HƯỚNG (${passedCount}/8 · ${wyckoffPhaseName})`;
      action = 'BÁN / CẮT LỖ (-7%)';
      actionType = 'SELL_TRIM';
      actionColor = 'rose';
      shouldBuyNow = false;
      buySuitabilityScore = 15;
      decisionVerdict = 'DO_NOT_BUY';
      decisionVerdictText = 'KHÔNG MUA MỚI — ƯU TIÊN QUẢN TRỊ RỦI RO / THOÁT VỊ THẾ';
      headline = `Gãy xu hướng hoặc xuất hiện dấu hiệu suy yếu (${passedCount}/8 tiêu chí)`;
      summary = `Cấu trúc giá và xu hướng không còn bảo toàn (Stage ${stage}). Kỷ luật trên thị trường VN: tuyệt đối không mua mới, không bắt đáy và tuân thủ nguyên tắc dừng lỗ -7%.`;
    } else {
      const marketWeak = marketState?.state === 'UNFAVORABLE';
      trendGateMessage = `VI PHẠM BỘ LỌC XU HƯỚNG (${passedCount}/8 tiêu chí đạt)`;
      action = marketWeak ? 'ĐỨNG NGOÀI (THỊ TRƯỜNG YẾU)' : 'VI PHẠM TREND TEMPLATE (CẤM MUA)';
      actionType = 'NO_BUY_TREND_FAIL';
      actionColor = 'rose';
      shouldBuyNow = false;
      buySuitabilityScore = Math.min(25, Math.round((passedCount / 8) * 28));
      decisionVerdict = 'DO_NOT_BUY';
      decisionVerdictText = 'KHÔNG KHUYẾN NGHỊ MUA (CHƯA ĐẠT MARK MINERVINI)';
      headline = `Không đạt chuẩn Mark Minervini (${passedCount}/8 Tiêu chí) — Đứng ngoài`;
      summary = `Cổ phiếu chưa đạt cấu trúc tăng trưởng Stage 2 hoàn chỉnh (${passedCount}/8). Theo kỷ luật Mark Minervini: chỉ giải ngân khi xu hướng và nền giá xác nhận đồng thuận, không mua đoán đáy.`;
    }

    // ── 5. Capital Allocation Plan (Scale-in Tranches & Dynamic Stoploss chuẩn T+2.5 & bước giá VN) ──
    const exchange = stockInfo.exchange;
    const stopLossPrice = roundVnTickK(exitStopPrice(currentPrice), exchange, 'down');
    const stopLossPct = Number((((stopLossPrice - currentPrice) / (currentPrice || 1)) * 100).toFixed(1));

    const pivotTriggerPrice = roundVnTickK(
      swingHigh > currentPrice ? swingHigh : currentPrice * 1.03,
      exchange,
      'up',
    );
    const targetPrice1 = roundVnTickK(
      Math.max(currentPrice * 1.12, swingHigh > currentPrice ? swingHigh * 1.03 : currentPrice * 1.15),
      exchange,
      'up',
    );
    const targetPrice2 = roundVnTickK(currentPrice * 1.25, exchange, 'up');
    const riskRewardRatio = Number(
      ((targetPrice1 - currentPrice) / Math.max(0.05, currentPrice - stopLossPrice)).toFixed(1),
    );

    const t1Low = roundVnTickK(Math.min(currentPrice, sma20) * 0.995, exchange, 'down');
    const t1High = roundVnTickK(Math.max(currentPrice, sma20) * 1.005, exchange, 'up');
    const t1RangeStr = trendGatePassed ? `Vùng ${t1Low} – ${t1High} (Quanh MA20)` : 'KHÔNG CÓ ĐIỂM MUA';
    const volMilStr = (breakoutVolTrigger / 1_000_000).toFixed(1);

    const tranches: CapitalTranche[] = [
      {
        step: 1,
        name: 'Lần 1: Vị thế Thăm dò (Pilot Position)',
        pct: 30,
        targetPrice: t1RangeStr,
        priceRange: trendGatePassed ? `${t1Low} - ${t1High}` : undefined,
        condition: trendGatePassed
          ? `Giải ngân 30% theo lô 100 cp khi giá kéo ngược chạm hỗ trợ MA20 (${sma20}) hoặc nền giá cạn cung (lưu ý T+2.5 cổ phiếu mới về tài khoản).`
          : `Lệnh bị khóa: Cổ phiếu chưa đạt chuẩn xu hướng Stage 2 (${passedCount}/8 tiêu chí). Kỷ luật Minervini cấm mua khi trend chưa xác nhận.`,
        status: !trendGatePassed
          ? 'BLOCKED'
          : shouldBuyNow
          ? 'ACTIVE'
          : actionType === 'NO_BUY_EXTENDED'
          ? 'BLOCKED'
          : 'PENDING',
        statusLabel: !trendGatePassed
          ? 'KHÓA BỞI TREND TEMPLATE'
          : shouldBuyNow
          ? 'KÍCH HOẠT VÙNG MUA'
          : actionType === 'NO_BUY_EXTENDED'
          ? 'TẠM KHÓA (QUÁ NÓNG)'
          : 'CHỜ ĐIỂM VÀO ĐỒNG THUẬN',
      },
      {
        step: 2,
        name: 'Lần 2: Gia tăng Bứt phá (Add on Strength)',
        pct: 40,
        targetPrice: trendGatePassed ? `Vượt ${formatK(pivotTriggerPrice)} kèm Vol ≥ ${volMilStr}M cp` : 'KHÓA - CHƯA ĐẠT CHUẨN',
        condition: trendGatePassed
          ? `Chỉ gia tăng 40% KHI Lần 1 đã về tài khoản (sau T+2.5) và ĐANG CÓ LÃI (+2% ~ +4%), giá vượt kháng cự ${formatK(pivotTriggerPrice)} với Volume bùng nổ.`
          : 'Lệnh bị khóa: Chỉ mở khi Lần 1 được kích hoạt và đạt chuẩn Stage 2 (8/8).',
        status: !trendGatePassed ? 'BLOCKED' : 'LOCKED',
        statusLabel: !trendGatePassed ? 'KHÓA BỞI TREND TEMPLATE' : 'CHỜ HÀNG LẦN 1 VỀ T+2.5',
      },
      {
        step: 3,
        name: 'Lần 3: Hoàn tất Kim tự tháp (Full Position)',
        pct: 30,
        targetPrice: trendGatePassed
          ? `Retest trần nền ${formatK(roundVnTickK(pivotTriggerPrice * 0.995, exchange, 'down'))} – ${formatK(roundVnTickK(pivotTriggerPrice * 1.01, exchange, 'up'))}`
          : 'KHÓA - CHƯA ĐẠT CHUẨN',
        condition: trendGatePassed
          ? `Giải ngân 30% cuối cùng sau khi các lô trước đã qua T+2.5 có lãi và giá kiểm định lại mốc ${formatK(pivotTriggerPrice)} giữ nền thành công.`
          : 'Lệnh bị khóa: Chỉ mở khi Lần 1 & 2 đã qua T+2.5 có lãi và xác nhận VCP.',
        status: !trendGatePassed ? 'BLOCKED' : 'LOCKED',
        statusLabel: !trendGatePassed ? 'KHÓA BỞI TREND TEMPLATE' : 'KHÓA (CHỜ RETEST T+2.5)',
      },
    ];

    const capitalAllocation: CapitalAllocationPlan = {
      totalBudgetPct: 100,
      tranches,
      maxLossBudgetPct: 1.5,
      stopLossPrice,
      stopLossPct,
      targetPrice1,
      targetPrice2,
      riskRewardRatio,
      atr14,
      atrPct,
      pivotResistance: pivotTriggerPrice,
      swingLowSupport: swingLow,
      goldenRules: [
        'NGUYÊN TẮC SỐ 1: CHỈ GIẢI NGÂN KHI ĐỒNG THUẬN 8/8 TREND TEMPLATE + WYCKOFF + VN-INDEX AN TOÀN.',
        'Sàn VN thanh toán T+2.5 (chiều T+2 mới bán được): Không mua đuổi quá xa hỗ trợ và chỉ đi lệnh bội số 100 cp.',
        `Đặt mốc Dừng lỗ kỷ luật ${stopLossPct}% (${stopLossPrice}, làm tròn bước giá ${exchange}); tuyệt đối không bình quân giá xuống.`,
        'Chỉ gia tăng tỷ trọng (Lần 2, 3) khi lô trước ĐÃ VỀ TÀI KHOẢN và đang có lãi.',
        EXIT_RULE_TEXT.takeProfit.vi,
      ],
    };

    const aiRecommendation: AIRecommendation = {
      action,
      actionType,
      actionColor,
      headline,
      summary,
      shouldBuyNow,
      buySuitabilityScore,
      trendGatePassed,
      trendGateMessage,
      failedCriteria,
      decisionVerdict,
      decisionVerdictText,
      heat: heatAnalysis,
      allocation: capitalAllocation,
      bottomFishing,
    };

    const result: MinerviniAnalysisResult = {
      symbol,
      name: stockInfo.name,
      exchange: stockInfo.exchange,
      sector: matchedSectorName,
      sectorRank,
      sectorRS,
      sectorStatus,
      price: currentPrice,
      change: currentChange,
      changePct: Math.round(currentChangePct * 100) / 100,
      volume: currentVol,
      sma20,
      sma50,
      sma150,
      sma200,
      distFromSMA20Pct,
      rsi14,
      sma200SlopeUp,
      high52W,
      low52W,
      distFrom52WHighPct,
      distFrom52WLowPct,
      rsRating,
      rsRank,
      rsUniverseTotal,
      stage,
      stageName,
      stageInfo: {
        sub: stageResult.sub,
        rule: stageResult.rule,
        confirmed: stageResult.confirmed,
        evidence: stageResult.evidence,
      },
      cycle: cycleContext,
      fundamentals,
      sectorInfo,
      marketState,
      qualityFlags,
      decision: { ...decision, evidence: decisionEvidence, marketUp },
      passedCount,
      totalCount: 8,
      isStage2Eligible,
      criteria,
      signals,
      wyckoff: {
        phase: wyckoffPhase,
        phaseIndex,
        phaseName: wyckoffPhaseName,
        passedCount: wyckoffPassedCount,
        totalCount: 8,
        actionAdvice,
        isBuyPhase,
        buyBlocked,
        buyBlockedReason,
        buyPointCode,
        buyPointLabel,
        buyPointDetail,
        buyZonePrice: wyckoffBuyZone,
        stopLossPrice: wyckoffStopLoss,
        completedPhases,
        nextMilestone,
        phaseProgressPct,
        baseWindow: wy.diagnostics.baseWindow,
        atr14Pct: wy.diagnostics.atr14Pct,
        t2SosHeld: wy.diagnostics.t2SosHeld,
        criteria: wyckoffCriteria,
      },
      aiRecommendation,
    };

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      {
        success: false,
        symbol,
        error: message,
      },
      { status: 500 }
    );
  }
}
