/**
 * Danh sách cổ phiếu đang niêm yết trên HOSE, HNX, UPCoM, lấy trực tiếp từ Vietcap để mã mới niêm yết
 * tự vào bộ lọc. Nguồn lỗi hoặc trả thiếu → dùng stockDatabase.json + danh sách dẫn dắt (dự phòng).
 * Chỉ dùng phía server.
 */
import stockDatabase from '../data/stockDatabase.json';
import { normalizeExchange } from './exchange';
import { SECTOR_LEADER_UNIVERSE } from '../data/sectorMapping';

export interface MarketSymbol {
  symbol: string;
  /** Rỗng nếu nguồn không ghi */
  name: string;
  exchange: string;
  sector?: string;
}

const MIN_LIVE_SYMBOLS = 1000;
const TTL_MS = 6 * 3600_000;
/** Nguồn lỗi thì dùng tạm danh sách dự phòng trong 5 phút, không để mỗi yêu cầu phải chờ nguồn hết giờ */
const RETRY_MS = 5 * 60_000;
let cache: { until: number; list: MarketSymbol[] } | null = null;

const DB = new Map(
  (stockDatabase as { symbol: string; name: string; exchange: string; sector?: string }[]).map((s) => [s.symbol.toUpperCase(), s])
);

function fallbackList(): MarketSymbol[] {
  const all = new Set([...SECTOR_LEADER_UNIVERSE, ...DB.keys()]);
  return [...all]
    .filter((s) => /^[A-Z0-9]{3}$/.test(s))
    .map((s) => ({ symbol: s, name: DB.get(s)?.name || s, exchange: DB.get(s)?.exchange || 'HOSE', sector: DB.get(s)?.sector }));
}

export async function getMarketSymbols(): Promise<MarketSymbol[]> {
  if (cache && Date.now() < cache.until) return cache.list;
  try {
    const res = await fetch('https://trading.vietcap.com.vn/api/price/symbols/getAll', {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Origin: 'https://trading.vietcap.com.vn',
        Referer: 'https://trading.vietcap.com.vn/',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const rows = (await res.json()) as { symbol?: string; type?: string; board?: string; organName?: string }[];
      const list = rows
        .filter((r) => r.type === 'STOCK' && ['HSX', 'HNX', 'UPCOM'].includes(r.board || '') && /^[A-Z0-9]{3}$/.test(r.symbol || ''))
        .map((r) => {
          const symbol = r.symbol as string;
          const db = DB.get(symbol);
          return {
            symbol,
            name: db?.name || r.organName || symbol,
            exchange: normalizeExchange(r.board),
            sector: db?.sector,
          };
        });
      if (list.length >= MIN_LIVE_SYMBOLS) {
        cache = { until: Date.now() + TTL_MS, list };
        return list;
      }
    }
  } catch {
    // dùng danh sách dự phòng
  }
  cache = { until: Date.now() + RETRY_MS, list: cache?.list ?? fallbackList() };
  return cache.list;
}
