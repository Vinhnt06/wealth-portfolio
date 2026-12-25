import { NextRequest, NextResponse } from 'next/server';
import { buildGroupFlow, type GroupStockInput } from '@/features/market/utils/groupFlow';
import { fetchLiveFromSsi, fetchLiveFromVietcap, loadBaselines } from '@/features/market/utils/liveBoard';
import { calcMarketCapT } from '@/features/market/utils/minerviniEvaluator';
import { expectedVolumeShare, projectDayVolume } from '@/features/market/utils/sessionVolume';
import { getSharesOutstandingM } from '@/features/market/utils/sharesOutstanding';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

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
