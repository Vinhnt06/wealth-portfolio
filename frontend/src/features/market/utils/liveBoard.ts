/**
 * Bảng giá trực tiếp của cả rổ và mức khối lượng nền 20 phiên: dùng chung cho Radar nổ vol và bộ báo Telegram.
 */
import { loadLatestScan, type ScanPayload } from './marketScan';
import { vnClock } from './sessionVolume';
import { parseEventTime } from './tickGuard';

export interface StockBaseline {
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

export interface RawLiveStock {
  symbol: string;
  livePrice: number;
  refPrice: number;
  liveVol: number;
  changePct: number;
  /** Chỉ có với nguồn Vietcap; giá bằng đồng. eventAt: thời điểm khớp gần nhất (ms) */
  open?: number;
  high?: number;
  low?: number;
  eventAt?: number;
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
export function loadBaselines(): Map<string, StockBaseline> {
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
export async function fetchLiveFromVietcap(symbols: string[]): Promise<RawLiveStock[] | null> {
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
        open: Number(raw.matchPrice?.openPrice || 0),
        high: Number(raw.matchPrice?.highest || 0),
        low: Number(raw.matchPrice?.lowest || 0),
        eventAt: parseEventTime(raw.matchPrice?.time),
      });
    }

    return items;
  } catch {
    return null;
  }
}

// ─── Nguồn 2: SSI iBoard (Dự phòng khi chạy từ IP nội địa) ───
export async function fetchLiveFromSsi(): Promise<RawLiveStock[] | null> {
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
