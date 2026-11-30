/**
 * Giá phiên hiện tại của một mã từ bảng giá Vietcap (cùng nguồn với sổ lệnh /api/market/orderbook).
 * Dùng làm nguồn dự phòng cho /api/market/quote khi SSI iBoard không truy cập được (trên Vercel ngày 30/11/2026
 * cả SSI lẫn Entrade đều không trả được giá cổ phiếu). Giá tính bằng đồng.
 */

export interface VietcapBoardQuote {
  price: number;
  matchedPrice: number;
  referencePrice: number;
  ceilingPrice: number;
  floorPrice: number;
  open: number;
  high: number;
  low: number;
  change: number;
  changePercent: number;
  totalVolume: number;
  totalValue: number;
  /** HOSE | HNX | UPCOM; rỗng nếu nguồn không ghi */
  exchange: string;
  bids: { price: number; volume: number }[];
  asks: { price: number; volume: number }[];
}

type Level = { price?: number; volume?: number };

const levels = (rows: Level[] | undefined) =>
  (rows ?? [])
    .map((r) => ({ price: Number(r?.price || 0), volume: Number(r?.volume || 0) }))
    .filter((r) => r.price > 0)
    .slice(0, 3);

/** Đổi một phần tử của getList thành giá; null nếu không có giá tham chiếu */
export function parseVietcapBoard(item: unknown): VietcapBoardQuote | null {
  const it = item as { listingInfo?: Record<string, unknown>; matchPrice?: Record<string, unknown>; bidAsk?: { bidPrices?: Level[]; askPrices?: Level[] } };
  const listing = it?.listingInfo ?? {};
  const match = it?.matchPrice ?? {};
  const ref = Number(listing.refPrice || listing.referencePrice || 0);
  if (!(ref > 0)) return null;
  const matched = Number(match.matchPrice || 0);
  const price = matched > 0 ? matched : ref;
  const volume = Number(match.accumulatedVolume || 0);
  const board = String(listing.board || '').toUpperCase();
  // accumulatedValue tính bằng triệu đồng
  const value = Number(match.accumulatedValue || 0) * 1_000_000;
  const change = price - ref;
  return {
    price,
    matchedPrice: matched,
    referencePrice: ref,
    ceilingPrice: Number(listing.ceiling || listing.ceilingPrice || 0),
    floorPrice: Number(listing.floor || listing.floorPrice || 0),
    open: Number(match.openPrice || 0) || price,
    high: Number(match.highest || 0) || price,
    low: Number(match.lowest || 0) || price,
    change: Number(change.toFixed(2)),
    changePercent: Number(((change / ref) * 100).toFixed(2)),
    totalVolume: volume,
    totalValue: value || price * volume,
    exchange: board === 'HSX' ? 'HOSE' : board,
    bids: levels(it?.bidAsk?.bidPrices),
    asks: levels(it?.bidAsk?.askPrices),
  };
}

export async function fetchVietcapBoardQuote(symbol: string): Promise<VietcapBoardQuote | null> {
  try {
    const res = await fetch('https://trading.vietcap.com.vn/api/price/symbols/getList', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://trading.vietcap.com.vn',
        Referer: 'https://trading.vietcap.com.vn/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({ symbols: [symbol] }),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list)) return null;
    const item = list.find((x) => x?.listingInfo?.symbol === symbol) ?? null;
    return item ? parseVietcapBoard(item) : null;
  } catch {
    return null;
  }
}
