import { NextResponse, after } from 'next/server';
import { MinerviniScreenerItem } from '../../../../../features/market/types/minervini.types';
import { SECTOR_MAPPING, getSymbolsBySector } from '../../../../../features/market/data/sectorMapping';
import financialsData from '../../../../../features/market/data/financialsDatabase.json';
import {
  analyzeRawStockCandles,
  assignCrossSectionalRsAndEvaluate,
  calcMarketCapT,
  computePercentileRsAgainstUniverse,
  evaluateMinerviniCriteria,
  isLastBarInProgress,
  passesVnInvestableUniverse,
} from '../../../../../features/market/utils/minerviniEvaluator';
import { recomputeLiveVolMetrics } from '../../../../../features/market/utils/screenerActionPlanner';
import { createSnapshotMemory, parseEventTime } from '../../../../../features/market/utils/tickGuard';
import { getMarketSymbols } from '../../../../../features/market/utils/marketSymbols';
import {
  canAutoRefresh,
  isScanRunning,
  isScanStale,
  loadLatestScan,
  publishScan,
  refreshScan,
  ScanPayload,
} from '../../../../../features/market/utils/marketScan';

export const runtime = 'nodejs';
export const preferredRegion = 'sin1';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

// In-memory cache for screener results (60 seconds TTL)
let cachedUniverseData: { timestamp: number; items: MinerviniScreenerItem[]; scan: ScanPayload } | null = null;
const CACHE_TTL_MS = 60 * 1000;

interface LiveTick {
  price: number;
  changePct: number;
  volume: number;
}
let ssiCache: { timestamp: number; map: Map<string, LiveTick> } | null = null;
const SSI_CACHE_TTL_MS = 3000; // 3 seconds TTL

// Giá sống có thể là snapshot của phiên trước (Vietcap thỉnh thoảng trả về) → giữ bản tốt gần nhất theo mã
const liveTickMemory = createSnapshotMemory<LiveTick>();
// Số CP niêm yết thật (triệu CP) theo mã, lấy từ Vietcap; dùng tính vốn hoá thay cho bảng ghi cứng
const listedSharesM = new Map<string, number>();

/** Gắn số CP niêm yết thật (nếu đã biết) vào bản ghi để mọi phép tính vốn hoá dùng cùng một số */
function withListedShares<T extends { symbol: string; listedSharesM?: number }>(item: T): T {
  const shares = listedSharesM.get(item.symbol.toUpperCase());
  return shares ? { ...item, listedSharesM: shares } : item;
}

async function getLiveSsiTicks(): Promise<Map<string, LiveTick>> {
  if (ssiCache && Date.now() - ssiCache.timestamp < SSI_CACHE_TTL_MS) {
    return ssiCache.map;
  }
  const map = new Map<string, LiveTick>();

  // 1. Try Vietcap Live API first (Runs in ~200ms, zero IP blocks on Vercel Singapore Datacenter)
  try {
    const symbols = (await getMarketSymbols()).map((x) => x.symbol);
    const vRes = await fetch('https://trading.vietcap.com.vn/api/price/symbols/getList', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Content-Type': 'application/json',
        Origin: 'https://trading.vietcap.com.vn',
        Referer: 'https://trading.vietcap.com.vn/',
      },
      body: JSON.stringify({ symbols }),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    if (vRes.ok) {
      const list = await vRes.json();
      if (Array.isArray(list) && list.length > 0) {
        for (const it of list) {
          const sym = it?.listingInfo?.symbol;
          if (!sym) continue;
          const key = sym.toUpperCase();
          const ref = Number(it.listingInfo?.refPrice || 0);
          const matched = Number(it.matchPrice?.matchPrice || 0);
          const price = matched > 0 ? matched : ref;
          const changePct = ref > 0 ? Number((((price - ref) / ref) * 100).toFixed(2)) : 0;
          const volume = Number(it.matchPrice?.accumulatedVolume || 0);
          const listed = Number(it.listingInfo?.listedShare || 0);
          if (listed > 0) listedSharesM.set(key, listed / 1_000_000);
          const { value } = liveTickMemory.resolve(
            key,
            { price, changePct, volume },
            { totalVolume: volume, refPrice: ref, eventTime: parseEventTime(it.matchPrice?.time) }
          );
          map.set(key, value);
        }
        if (map.size > 0) {
          ssiCache = { timestamp: Date.now(), map };
          return map;
        }
      }
    }
  } catch {}

  // 2. Fallback to SSI iBoard
  const exchanges = ['hose', 'hnx', 'upcom'];
  try {
    const results = await Promise.all(
      exchanges.map((ex) =>
        fetch(`https://iboard-query.ssi.com.vn/stock/exchange/${ex}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          cache: 'no-store',
          signal: AbortSignal.timeout(2500),
        })
          .then((r) => r.json())
          .catch(() => ({ data: [] }))
      )
    );
    for (const res of results) {
      for (const it of res?.data || []) {
        if (!it.stockSymbol) continue;
        const matched = Number(it.matchedPrice || 0);
        const expected = Number(it.expectedMatchedPrice || 0);
        const ref = Number(it.refPrice || 0);
        const price = matched > 0 ? matched : expected > 0 ? expected : ref;
        const changePct =
          it.priceChangePercent !== undefined && it.priceChangePercent !== null
            ? Number(it.priceChangePercent)
            : 0;
        const volume = Number(it.nmTotalTradedQty || it.stockVol || 0);
        const key = it.stockSymbol.toUpperCase();
        const { value } = liveTickMemory.resolve(key, { price, changePct, volume }, { totalVolume: volume, refPrice: ref });
        map.set(key, value);
      }
    }
    if (map.size > 0) {
      ssiCache = { timestamp: Date.now(), map };
    }
  } catch (e) {
    console.error('Error fetching live SSI ticks:', e);
  }
  return ssiCache?.map || map;
}

/**
 * Cập nhật giá khớp lệnh realtime từ SSI iBoard và tính toán lại chính xác 8/8 tiêu chí Trend Template
 */
function enrichWithLiveTicks(
  items: MinerviniScreenerItem[],
  liveMap: Map<string, LiveTick>,
  finMap: Record<string, any>
): MinerviniScreenerItem[] {
  return items.map((item) => {
    const sym = item.symbol.toUpperCase();
    const live = liveMap.get(sym);
    const fin = finMap[sym];

    const effectivePriceVnd = live && live.price > 0 ? Math.round(live.price) : Math.round(item.price || 0);
    const priceK = effectivePriceVnd / 1000;
    const changePct =
      live && live.price > 0 && live.changePct !== undefined && live.changePct !== null
        ? live.changePct
        : item.changePct;
    const volume = live && live.volume > 0 ? live.volume : item.volume;
    const shares = listedSharesM.get(sym) ?? item.listedSharesM;
    const mktCapT = calcMarketCapT(sym, priceK, shares);
    const { relVol, volSignal } = recomputeLiveVolMetrics({
      priceK,
      changePct,
      volume,
      avgVol20: item.avgVol20,
      maxDownVol10: item.maxDownVol10,
      sma50: item.sma50,
      fallbackRelVol: item.relVol,
      fallbackSignal: item.volSignal,
    });

    // Đánh giá lại cả 8 tiêu chí hoàn toàn xác định (deterministic) dựa trên giá thực tế hiện tại
    const evalResult = evaluateMinerviniCriteria({
      priceK,
      sma50: item.sma50,
      sma150: item.sma150,
      sma200: item.sma200,
      sma200SlopeUp:
        item.sma200SlopeUp !== undefined
          ? item.sma200SlopeUp
          : Boolean(item.sma200 && item.sma200Past && item.sma200 > item.sma200Past),
      high52W: item.high52W,
      low52W: item.low52W,
      distHigh: item.distHigh,
      distLow: item.distLow,
      rsRating: item.rsRating,
    });

    return {
      ...item,
      sector: SECTOR_MAPPING[sym] || item.sector || 'Khác',
      price: effectivePriceVnd,
      changePct,
      volume,
      relVol,
      volSignal,
      mktCapT,
      listedSharesM: shares,
      pe: item.pe ?? fin?.pe ?? null,
      epsGrowthYoY: item.epsGrowthYoY ?? fin?.earningsGrowthYoY ?? null,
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

/**
 * Ghép các mã vừa quét lẻ vào bản quét mới nhất và xếp lại RS.
 * Giữ nguyên thời điểm quét: quét vài mã không làm cả danh sách thành "mới".
 */
function upsertScan(itemsToUpsert: MinerviniScreenerItem[]): { payload: ScanPayload; mergedItems: MinerviniScreenerItem[] } | null {
  const base = loadLatestScan();
  if (!base || itemsToUpsert.length === 0) return null;
  const itemMap = new Map<string, MinerviniScreenerItem>();
  const put = (it: MinerviniScreenerItem) => {
    const sym = it.symbol.toUpperCase();
    itemMap.set(sym, { ...it, mktCapT: calcMarketCapT(sym, (it.price || 0) / 1000, it.listedSharesM) });
  };
  base.data.map(withListedShares).filter(passesVnInvestableUniverse).forEach(put);
  itemsToUpsert
    .map(withListedShares)
    .filter((it) => it.isVnLiquidStandard)
    .forEach(put);

  const mergedItems = assignCrossSectionalRsAndEvaluate(Array.from(itemMap.values()));
  const payload: ScanPayload = {
    ...base,
    data: mergedItems,
    totalScanned: mergedItems.length,
    stage2Count: mergedItems.filter((s) => s.isStage2).length,
    nearStage2Count: mergedItems.filter((s) => s.score === 7).length,
    leadersCount: mergedItems.filter((s) => s.rsRating >= 90).length,
  };
  publishScan(payload);
  cachedUniverseData = null;
  return { payload, mergedItems };
}

function applyScreenerFilters(
  items: MinerviniScreenerItem[],
  params: {
    sectorFilter: string;
    onlyStage2: boolean;
    minScore: number;
    minRS: number;
    minVol: number;
    minMktCapT: number;
  }
): MinerviniScreenerItem[] {
  const { sectorFilter, onlyStage2, minScore, minRS, minVol, minMktCapT } = params;
  return items.filter((item) => {
    if (sectorFilter !== 'all' && !(item.sector || '').toLowerCase().includes(sectorFilter)) {
      return false;
    }
    if (onlyStage2 && !item.isStage2) return false;
    if (minScore > 0 && (item.criteriaPassed ?? item.score ?? 0) < minScore) return false;
    if (item.rsRating < minRS) return false;
    if (minVol > 0 && item.volume < minVol) return false;
    if (minMktCapT > 0 && item.mktCapT < minMktCapT) return false;
    return true;
  });
}

/**
 * GET /api/market/minervini/screener?minMktCap=0&minVol=0&minRS=1&sector=all&stage2=false&minScore=0
 * Returns stocks dynamically filtered by Mark Minervini Trend Template & IBD RS Percentile
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const minMktCapT = parseFloat(searchParams.get('minMktCap') || '0');
  const minVol = parseInt(searchParams.get('minVol') || '0', 10);
  const minRS = parseInt(searchParams.get('minRS') || '1', 10);
  const minScore = parseInt(searchParams.get('minScore') || '0', 10);
  const sectorFilter = (searchParams.get('sector') || 'all').toLowerCase().trim();
  const onlyStage2 = searchParams.get('stage2') === 'true';
  const customSymbolsParam = searchParams.get('symbols');
  const forceRefresh = searchParams.get('refresh') === 'true';

  const finMap = (financialsData as any)?.data || {};

  const filters = { sectorFilter, onlyStage2, minScore, minRS, minVol, minMktCapT };

  /** Trả danh sách từ một bản quét: áp luật rổ hiện hành, xếp lại RS, ghép giá sống */
  const respondFromScan = (scan: ScanPayload, liveMap: Map<string, LiveTick>, extra: Record<string, unknown>) => {
    let items: MinerviniScreenerItem[];
    if (cachedUniverseData && cachedUniverseData.scan === scan && Date.now() - cachedUniverseData.timestamp < CACHE_TTL_MS) {
      items = cachedUniverseData.items;
    } else {
      const eligible = scan.data.map(withListedShares).filter(passesVnInvestableUniverse);
      const hasRawScores = eligible.some((x) => typeof x.rawRsScore === 'number');
      items = hasRawScores ? assignCrossSectionalRsAndEvaluate(eligible) : eligible;
      cachedUniverseData = { timestamp: Date.now(), items, scan };
    }
    const enrichedAll = enrichWithLiveTicks(items, liveMap, finMap);
    const filtered = applyScreenerFilters(enrichedAll, filters).sort((a, b) => b.rsRating - a.rsRating || b.score - a.score);
    return NextResponse.json({
      success: true,
      total: filtered.length,
      data: filtered,
      scanMeta: {
        scannedAt: scan.scannedAt,
        scannedAtText: scan.scannedAtText,
        session: scan.session,
        sessionLabel: scan.sessionLabel,
        dataDate: scan.dataDate,
        totalScanned: enrichedAll.length,
        stage2Count: enrichedAll.filter((s) => s.isStage2).length,
        nearStage2Count: enrichedAll.filter((s) => s.score === 7).length,
        leadersCount: enrichedAll.filter((s) => s.rsRating >= 90).length,
        source: scan.source,
        isLiveRealtime: true,
        ...extra,
      },
    });
  };

  try {
    const fullRefresh = forceRefresh && !customSymbolsParam && sectorFilter === 'all';

    if (!customSymbolsParam && (!forceRefresh || fullRefresh)) {
      // Lấy giá sống trước: đồng thời nạp số CP niêm yết thật để tính vốn hoá
      const liveMap = await getLiveSsiTicks();
      let scan = loadLatestScan();
      let refreshFailed = false;

      if (fullRefresh || !scan) {
        // Người dùng bấm "Quét lại" (hoặc chưa có bản quét nào): chờ quét xong
        const fresh = await refreshScan();
        if (fresh) scan = fresh;
        else refreshFailed = true;
      } else if (isScanStale(scan) && canAutoRefresh()) {
        // Bản đang có đã cũ: trả ngay bản này, quét bản mới ở nền
        const job = refreshScan();
        after(() => job);
      }

      if (!scan) {
        return NextResponse.json({ success: false, error: 'Chưa quét được thị trường, thử lại sau ít phút' }, { status: 502 });
      }
      return respondFromScan(scan, liveMap, { isRefreshing: isScanRunning(), refreshFailed });
    }

    // Active Live Scan Path (forceRefresh === true OR customSymbolsParam OR empty cache)
    const symbolsToScan = customSymbolsParam
      ? Array.from(
          new Set(
            customSymbolsParam
              .split(',')
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean)
          )
        )
      : getSymbolsBySector(sectorFilter).slice(0, 80);

    const dbMap = new Map((await getMarketSymbols()).map((x) => [x.symbol, x]));

    // Nạp số CP niêm yết thật trước khi quét (vốn hoá là một điều kiện của rổ)
    await getLiveSsiTicks();

    const nowSec = Math.floor(Date.now() / 1000);
    // Bắt buộc lấy đủ 730 ngày (2 năm = ~500 phiên giao dịch) để tính chính xác MA200 + độ dốc MA200 + 52W High/Low
    const fromSec = nowSec - 730 * 24 * 3600;
    const activeCutoffSec = nowSec - 45 * 24 * 3600;
    const rawScannedItems: MinerviniScreenerItem[] = [];

    // Quét lẻ vài mã (hoặc một ngành), 60 mã song song mỗi đợt
    const batchSize = 60;
    for (let i = 0; i < symbolsToScan.length; i += batchSize) {
      const batch = symbolsToScan.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (sym) => {
          try {
            const info = dbMap.get(sym) || { name: `Công ty CP ${sym}`, exchange: 'HOSE', sector: undefined };
            const sector = SECTOR_MAPPING[sym] || info.sector || 'Khác';
            const fin = finMap[sym];

            const url = `https://services.entrade.com.vn/chart-api/v2/ohlcs/stock?from=${fromSec}&to=${nowSec}&symbol=${encodeURIComponent(
              sym
            )}&resolution=1D`;

            const res = await fetch(url, {
              headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
              cache: 'no-store',
              signal: AbortSignal.timeout(6000),
            });

            if (!res.ok) return;
            const d = await res.json();
            if (!d.c || d.c.length < 50) return;
            if (!customSymbolsParam && Array.isArray(d.t) && d.t[d.c.length - 1] && d.t[d.c.length - 1] < activeCutoffSec) {
              return;
            }

            const item = analyzeRawStockCandles({
              symbol: sym,
              name: info.name,
              sector,
              exchange: info.exchange || 'HOSE',
              closes: d.c,
              highs: d.h,
              lows: d.l,
              volumes: d.v,
              pe: fin?.pe ?? null,
              epsGrowthYoY: fin?.earningsGrowthYoY ?? null,
              listedSharesM: listedSharesM.get(sym) ?? null,
              lastBarInProgress: Array.isArray(d.t) ? isLastBarInProgress(d.t[d.t.length - 1]) : false,
            });

            if (item) {
              // Khi quét toàn thị trường chỉ giữ mã thuộc rổ đủ chuẩn (GTGD đều nhiều phiên & vốn hoá thật ≥ ngưỡng),
              // loại mã thanh khoản kém / vốn hoá nhỏ dễ bị thao túng dù RS có 99
              if (customSymbolsParam || item.isVnLiquidStandard) {
                rawScannedItems.push(item);
              }
            }
          } catch {}
        })
      );
    }

    // Lưu & tái xếp hạng RS Percentile 1-99 cùng với rổ của bản quét mới nhất
    let scanMeta: Record<string, unknown> | null = null;
    let finalItems: MinerviniScreenerItem[] = [];

    if (rawScannedItems.length > 0) {
      const upserted = upsertScan(rawScannedItems);
      const merged = upserted?.mergedItems ?? [];
      if (upserted) {
        const p = upserted.payload;
        scanMeta = {
          scannedAt: p.scannedAt,
          scannedAtText: p.scannedAtText,
          session: p.session,
          sessionLabel: p.sessionLabel,
          totalScanned: p.totalScanned,
          stage2Count: p.stage2Count,
          nearStage2Count: p.nearStage2Count,
          leadersCount: p.leadersCount,
          source: p.source,
        };
      }
      const requested = new Set(symbolsToScan);
      const inMerged = merged.filter((it) => requested.has(it.symbol.toUpperCase()));
      const universeScores = merged.map((x) => x.rawRsScore).filter((v): v is number => typeof v === 'number');
      // Mã không đủ chuẩn rổ: vẫn trả kết quả, chấm RS so với rổ
      const outside = rawScannedItems.filter((it) => !inMerged.some((m) => m.symbol.toUpperCase() === it.symbol.toUpperCase()));
      const rated =
        universeScores.length > 0
          ? outside.map((it) => {
              const { rsRating, rank, total } = computePercentileRsAgainstUniverse(it.rawRsScore ?? 0, universeScores);
              const evalRes = evaluateMinerviniCriteria({
                priceK: it.price / 1000,
                sma50: it.sma50,
                sma150: it.sma150,
                sma200: it.sma200,
                sma200SlopeUp: it.sma200SlopeUp,
                high52W: it.high52W,
                low52W: it.low52W,
                distHigh: it.distHigh,
                distLow: it.distLow,
                rsRating,
              });
              return {
                ...it,
                rsRating,
                rsRank: rank,
                rsUniverseTotal: total,
                score: evalRes.score,
                criteriaPassed: evalRes.criteriaPassed,
                isStage2: evalRes.isStage2,
                isStage2Eligible: evalRes.isStage2Eligible,
                failedCriteria: evalRes.failedCriteria,
              };
            })
          : assignCrossSectionalRsAndEvaluate(outside);
      finalItems = [...inMerged, ...rated];
    }

    const liveMap = await getLiveSsiTicks();
    const enrichedResults = enrichWithLiveTicks(finalItems, liveMap, finMap);

    const filteredResults = customSymbolsParam
      ? enrichedResults
      : applyScreenerFilters(enrichedResults, {
          sectorFilter,
          onlyStage2,
          minScore,
          minRS,
          minVol,
          minMktCapT,
        });

    filteredResults.sort((a, b) => b.rsRating - a.rsRating || b.score - a.score);

    return NextResponse.json({
      success: true,
      total: filteredResults.length,
      data: filteredResults,
      scanMeta: scanMeta ? { ...scanMeta, isLiveRealtime: true } : { isLiveRealtime: true },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
