import { NextRequest, NextResponse } from 'next/server';
import { buildGroupFlow, type GroupStockInput } from '@/features/market/utils/groupFlow';
import { loadLatestScan, type ScanPayload } from '@/features/market/utils/marketScan';
import { calcMarketCapT } from '@/features/market/utils/minerviniEvaluator';
import { expectedVolumeShare, projectDayVolume, vnClock } from '@/features/market/utils/sessionVolume';
import { getSharesOutstandingM } from '@/features/market/utils/sharesOutstanding';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface StockBaseline {
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  avgVol20: number;
  avgVal20B?: number;
  rsRating?: number;
  price?: number;
  perf1W?: number | null;
  perf1M?: number | null;
}

interface RawLiveStock {
  symbol: string;
  livePrice: number;
  refPrice: number;
  liveVol: number;
  changePct: number;
}

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

let baselineCache: { scan: ScanPayload; excludesLiveDay: boolean; map: Map<string, StockBaseline> } | null = null;

/**
 * Mức nền của từng mã trong rổ, lấy từ bản quét mới nhất.
 * Bản quét chạy sau (hoặc trong) phiên đang xem thì TB20 đã gồm chính phiên đó, làm phiên nổ vol trông nhỏ đi:
 * trừ phiên đó ra để so với các phiên TRƯỚC, giống như lúc đang trong giờ giao dịch.
 */
function loadBaselines(): Map<string, StockBaseline> {
  const scan = loadLatestScan();
  if (!scan) return new Map();

  const { minutes, isWeekday } = vnClock();
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const viewingToday = isWeekday && minutes >= 540;
  const excludesLiveDay = Boolean(scan.dataDate) && (!viewingToday || scan.dataDate! >= today);
  if (baselineCache?.scan === scan && baselineCache.excludesLiveDay === excludesLiveDay) return baselineCache.map;

  const map = new Map<string, StockBaseline>();
  for (const item of scan.data) {
    if (!item.symbol) continue;
    const vol = item.volume || 0;
    const without = (avg: number, dayValue: number) => {
      const rest = (avg * 20 - dayValue) / 19;
      return excludesLiveDay && rest > 0 ? rest : avg;
    };
    map.set(item.symbol.toUpperCase(), {
      symbol: item.symbol.toUpperCase(),
      name: item.name || item.symbol,
      sector: item.sector || 'Khác',
      exchange: item.exchange || 'HOSE',
      avgVol20: Math.round(without(item.avgVol20 || 0, vol)),
      avgVal20B: without(item.avgVal20B || 0, (vol * (item.price || 0)) / 1e9),
      rsRating: item.rsRating || 50,
      price: item.price || 0,
      perf1W: typeof item.perf1W === 'number' ? item.perf1W : null,
      perf1M: typeof item.perf1M === 'number' ? item.perf1M : null,
    });
  }
  baselineCache = { scan, excludesLiveDay, map };
  return map;
}

// ─── Nguồn 1: Vietcap Live API (Chạy siêu tốc ~200ms, không chặn IP Vercel/Datacenter) ───
async function fetchLiveFromVietcap(symbols: string[]): Promise<RawLiveStock[] | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    const res = await fetch('https://trading.vietcap.com.vn/api/price/symbols/getList', {
      method: 'POST',
      headers: {
        ...BROWSER_HEADERS,
        'Content-Type': 'application/json',
        Origin: 'https://trading.vietcap.com.vn',
        Referer: 'https://trading.vietcap.com.vn/',
      },
      body: JSON.stringify({ symbols }),
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timeout);

    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) return null;

    const items: RawLiveStock[] = [];
    for (const raw of list) {
      const sym = raw?.listingInfo?.symbol;
      if (!sym) continue;

      const refPrice = Number(raw.listingInfo?.refPrice || 0);
      const matched = Number(raw.matchPrice?.matchPrice || 0);
      const livePrice = matched > 0 ? matched : refPrice;
      const liveVol = Number(raw.matchPrice?.accumulatedVolume || 0);

      const changePct =
        refPrice > 0 ? Number((((livePrice - refPrice) / refPrice) * 100).toFixed(2)) : 0;

      items.push({
        symbol: sym.toUpperCase(),
        livePrice,
        refPrice,
        liveVol,
        changePct,
      });
    }

    return items;
  } catch {
    return null;
  }
}

// ─── Nguồn 2: SSI iBoard (Dự phòng khi chạy từ IP nội địa) ───
async function fetchLiveFromSsi(): Promise<RawLiveStock[] | null> {
  try {
    const exchanges = ['hose', 'hnx', 'upcom'];
    const results = await Promise.all(
      exchanges.map((ex) =>
        fetch(`https://iboard-query.ssi.com.vn/stock/exchange/${ex}`, {
          headers: BROWSER_HEADERS,
          cache: 'no-store',
          signal: AbortSignal.timeout(4000),
        })
          .then((r) => r.json())
          .catch(() => ({ data: [] }))
      )
    );

    const allStocks = results.flatMap((r) => r?.data || []);
    if (allStocks.length === 0) return null;

    const items: RawLiveStock[] = [];
    for (const item of allStocks) {
      const sym = item.stockSymbol ? item.stockSymbol.toUpperCase() : '';
      if (!sym) continue;

      const matchedPrice = Number(item.matchedPrice || 0);
      const refPrice = Number(item.refPrice || 0);
      const livePrice = matchedPrice > 0 ? matchedPrice : refPrice;
      const liveVol = Number(item.nmTotalTradedQty || item.stockVol || 0);

      const changePct =
        item.priceChangePercent !== undefined && item.priceChangePercent !== null
          ? Number(item.priceChangePercent)
          : refPrice > 0
          ? Number((((livePrice - refPrice) / refPrice) * 100).toFixed(2))
          : 0;

      items.push({
        symbol: sym,
        livePrice,
        refPrice,
        liveVol,
        changePct,
      });
    }

    return items;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const minRVol = parseFloat(searchParams.get('minRVol') || '1.1');
    const filterType = searchParams.get('type') || 'all'; // all, buy, sell, monster
    const sectorFilter = (searchParams.get('sector') || 'all').toLowerCase();
    const limit = parseInt(searchParams.get('limit') || '50', 10);
    // Bảng nhóm khá nặng, chỉ trả khi Radar yêu cầu (ticker và các nơi khác không cần)
    const wantGroups = searchParams.get('groups') === '1';

    const [baselineMap, shares] = await Promise.all([loadBaselines(), getSharesOutstandingM()]);

    // 1. Fetch live market stocks (Vietcap ưu tiên vì không chặn Vercel IP -> fallback SSI)
    let liveStocks = await fetchLiveFromVietcap([...baselineMap.keys()]);
    if (!liveStocks || liveStocks.length === 0) {
      liveStocks = await fetchLiveFromSsi();
    }
    const allLiveStocks = liveStocks || [];

    // 2. Calculate elapsed fraction of the trading session (Vietnam time GMT+7)
    const vnDate = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const hours = vnDate.getHours();
    const minutes = vnDate.getMinutes();
    const currentMins = hours * 60 + minutes;

    const dayOfWeek = vnDate.getDay(); // 0 = Sun, 6 = Sat
    const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
    const isMorning = currentMins >= 540 && currentMins <= 690;
    const isAfternoon = currentMins >= 780 && currentMins <= 900;
    const isTradingSession = isWeekday && (isMorning || isAfternoon);

    // Trading minutes count:
    // Morning: 09:00 - 11:30 (150 mins)
    // Afternoon: 13:00 - 14:45 (105 mins) -> Total: 255 mins
    let elapsedTradingMins = 255; // default full day if after 15:00
    if (currentMins >= 540 && currentMins <= 690) {
      elapsedTradingMins = currentMins - 540; // in morning session
    } else if (currentMins > 690 && currentMins < 780) {
      elapsedTradingMins = 150; // lunch break
    } else if (currentMins >= 780 && currentMins <= 885) {
      elapsedTradingMins = 150 + (currentMins - 780); // in afternoon session
    }
    elapsedTradingMins = Math.max(15, Math.min(255, elapsedTradingMins));
    const sessionProgressRatio = elapsedTradingMins / 255;
    // Phần khối lượng cả phiên thường đã khớp tới lúc này, dùng để dự phóng (không đều theo thời gian)
    const volumeShare = expectedVolumeShare();

    // Dòng tiền theo nhóm: tính trên toàn bộ mã nền có giá trực tuyến, không phụ thuộc ngưỡng rVol, ngành chọn hay giới hạn số dòng
    const liveMap = new Map(allLiveStocks.map((l) => [l.symbol, l]));
    const groupInputs: GroupStockInput[] = [];
    if (wantGroups && liveMap.size > 0) {
      baselineMap.forEach((b, sym) => {
        const l = liveMap.get(sym);
        if (!l) return;
        const price = l.livePrice > 0 ? l.livePrice : b.price || 0;
        const mktCapT = calcMarketCapT(sym, price / 1000, shares.get(sym));
        groupInputs.push({
          symbol: sym, sector: b.sector, mktCapT, price, changePct: l.changePct,
          liveVol: l.liveVol, avgVol20: b.avgVol20, avgVal20B: b.avgVal20B || 0,
          perf1W: b.perf1W ?? null, perf1M: b.perf1M ?? null,
        });
      });
    }
    const groupFlow = buildGroupFlow(groupInputs, volumeShare, isTradingSession);

    const surges: any[] = [];
    const seenSymbols = new Set<string>();

    for (const item of allLiveStocks) {
      const sym = item.symbol;
      if (!sym || seenSymbols.has(sym)) continue;
      seenSymbols.add(sym);

      const base = baselineMap.get(sym);
      if (!base || !base.avgVol20 || base.avgVol20 < 80000) continue;

      const livePrice = item.livePrice > 0 ? item.livePrice : base.price || 0;
      const liveVol = item.liveVol;

      // Require at least 25,000 shares traded TODAY to prevent false breakouts from illiquid early ticks
      if (liveVol < 25000) continue;

      const changePct = item.changePct;
      const rVol = Number((liveVol / base.avgVol20).toFixed(2));
      const projectedTotal = Math.round(projectDayVolume(liveVol, base.avgVol20, volumeShare));
      const projectedRVol = Number((projectedTotal / base.avgVol20).toFixed(2));

      // Trong phiên dùng số dự phóng cả phiên; sau khi có khớp lệnh đóng cửa thì hai số bằng nhau
      const effectiveRVol = projectedRVol;

      if (effectiveRVol < minRVol) continue;

      if (sectorFilter !== 'all' && !base.sector.toLowerCase().includes(sectorFilter)) {
        continue;
      }

      // Classify surge type
      let surgeCategory: 'BUY_BREAKOUT' | 'SELL_SURGE' | 'ACCUMULATION' = 'ACCUMULATION';
      let signalTag = 'DÒNG TIỀN GOM';
      let signalColor = 'text-amber-400 bg-amber-500/10 border-amber-500/20';

      if (changePct >= 1.5) {
        surgeCategory = 'BUY_BREAKOUT';
        signalTag = 'BÙNG NỔ MUA';
        signalColor = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20';
      } else if (changePct <= -1.5) {
        surgeCategory = 'SELL_SURGE';
        signalTag = 'CẢNH BÁO BÁN XẢ';
        signalColor = 'text-rose-400 bg-rose-500/10 border-rose-500/20';
      } else if (changePct <= 0) {
        // Khối lượng cao mà giá không lên thì chưa thể gọi là gom
        signalTag = 'VOL CAO, GIÁ CHƯA TĂNG';
        signalColor = 'text-zinc-300 bg-zinc-500/10 border-zinc-500/20';
      }

      const isMonster = effectiveRVol >= 2.0;

      // Filter by type if requested
      if (filterType === 'buy' && surgeCategory !== 'BUY_BREAKOUT') continue;
      if (filterType === 'sell' && surgeCategory !== 'SELL_SURGE') continue;
      if (filterType === 'monster' && !isMonster) continue;

      const totalValBillion = Number(((liveVol * livePrice) / 1e9).toFixed(1));

      surges.push({
        symbol: sym,
        name: base.name,
        sector: base.sector,
        exchange: base.exchange,
        price: livePrice,
        changePct,
        liveVol,
        avgVol20: base.avgVol20,
        rVol,
        projectedTotal,
        projectedRVol,
        effectiveRVol,
        totalValBillion,
        rsRating: base.rsRating,
        surgeCategory,
        isMonster,
        signalTag,
        signalColor,
      });
    }

    // Sort by highest effective surge ratio first
    surges.sort((a, b) => b.effectiveRVol - a.effectiveRVol || b.totalValBillion - a.totalValBillion);

    const limitedSurges = surges.slice(0, limit);

    const stats = {
      total: surges.length,
      buyBreakouts: surges.filter((s) => s.surgeCategory === 'BUY_BREAKOUT').length,
      sellSurges: surges.filter((s) => s.surgeCategory === 'SELL_SURGE').length,
      accumulations: surges.filter((s) => s.surgeCategory === 'ACCUMULATION').length,
      monsterSurges: surges.filter((s) => s.isMonster).length,
    };

    const vnTimeText = new Date().toLocaleTimeString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    return NextResponse.json({
      success: true,
      updatedAt: vnTimeText,
      isTradingSession,
      sessionProgressPct: Number((sessionProgressRatio * 100).toFixed(0)),
      stats,
      ...(wantGroups ? { groups: groupFlow.groups, groupUniverse: groupFlow.universe } : {}),
      data: limitedSurges,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to scan volume surge radar' },
      { status: 500 }
    );
  }
}
