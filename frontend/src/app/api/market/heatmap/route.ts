import { NextResponse } from 'next/server';
import stockDatabase from '../../../../features/market/data/stockDatabase.json';
import { SECTOR_MAPPING } from '../../../../features/market/data/sectorMapping';
import { loadLatestScan } from '../../../../features/market/utils/marketScan';
import { getMarketSymbols } from '../../../../features/market/utils/marketSymbols';
import { normalizeExchange } from '../../../../features/market/utils/exchange';
import { isMarketTradingSession } from '../../../../features/market/utils/marketHours';
import { createSnapshotMemory, parseEventTime } from '../../../../features/market/utils/tickGuard';
import { calcMarketCapT } from '../../../../features/market/utils/minerviniEvaluator';
import { getSharesOutstandingM } from '../../../../features/market/utils/sharesOutstanding';

/**
 * % thay đổi phiên gần nhất theo bản quét mới nhất, để giữ số chốt phiên sau khi bảng giá đã sang ngày mới.
 * Bỏ qua mã không giao dịch trong phiên đó: % của mã này thuộc một phiên cũ hơn.
 */
function closingChanges(): Map<string, number> {
  const scan = loadLatestScan();
  const out = new Map<string, number>();
  for (const it of scan?.data ?? []) {
    if (it.lastBarDate && scan?.dataDate && it.lastBarDate !== scan.dataDate) continue;
    if (it.changePct) out.set(it.symbol.toUpperCase(), it.changePct);
  }
  return out;
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const preferredRegion = 'sin1';

// Không bao giờ để CDN/trình duyệt cache phản hồi giá realtime
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
};

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

interface StockMeta {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
}

const STOCK_LOOKUP = new Map<string, StockMeta>();
(stockDatabase as StockMeta[]).forEach((item) => {
  STOCK_LOOKUP.set(item.symbol.toUpperCase(), item);
});

// Danh sách mã gửi lên Vietcap: HOSE, gồm cả các mã HNX cũ; lấy từ danh sách niêm yết để có mã mới lên sàn
const boardSymbols = async () => (await getMarketSymbols()).filter((s) => normalizeExchange(s.exchange) === 'HOSE').map((s) => s.symbol);

/** Vốn hoá theo nghìn tỷ đồng, một chữ số lẻ. `price` tính bằng đồng. */
function marketCapThousandBillion(symbol: string, price: number, shares: Map<string, number>): number {
  return Math.round(calcMarketCapT(symbol, price / 1000, shares.get(symbol)) / 100) / 10;
}

interface HeatmapStock {
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  price: number;
  refPrice: number;
  ceiling: number;
  floor: number;
  change: number;
  changePercent: number;
  volume: number;
  totalValue: number;
  high: number;
  low: number;
  mktCapT: number;
  rsRating?: number;
  /** Giá trị mua / bán của khối ngoại trong phiên (VND) — chỉ có khi nguồn Vietcap trả */
  foreignBuyValue?: number;
  foreignSellValue?: number;
}

type UpstreamSource = 'vietcap' | 'ssi_iboard';
type DataSource = UpstreamSource | 'stale' | 'snapshot';

// In-memory cache TTL: 3 seconds để realtime mà không spam nguồn upstream
let cachedData: { timestamp: number; source: DataSource; data: HeatmapStock[] } | null = null;
const CACHE_TTL_MS = 3000;

// Circuit breaker: nguồn nào lỗi thì nghỉ 60s rồi thử lại (tránh mỗi request đều chờ timeout)
const COOLDOWN_MS = 60_000;
const cooldownUntil: Record<UpstreamSource, number> = { vietcap: 0, ssi_iboard: 0 };
let lastErrorLogAt = 0;

function errText(err: unknown): string {
  if (err instanceof Error) {
    return err.name === 'AbortError' ? 'timeout' : err.message;
  }
  return String(err);
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

// ─── Nguồn 1: Vietcap Live (trading.vietcap.com.vn) ─────────────────────────
// Ưu tiên vì chạy ổn định từ datacenter (Vercel) và phản hồi ~0.5s.
const VIETCAP_LIST_URL = 'https://trading.vietcap.com.vn/api/price/symbols/getList';

const vietcapMemory = createSnapshotMemory<HeatmapStock>();

async function fetchFromVietcap(sharesJob: Promise<Map<string, number>>): Promise<HeatmapStock[] | null> {
  try {
    const res = await fetchWithTimeout(
      VIETCAP_LIST_URL,
      {
        method: 'POST',
        headers: {
          ...BROWSER_HEADERS,
          'Content-Type': 'application/json',
          Origin: 'https://trading.vietcap.com.vn',
          Referer: 'https://trading.vietcap.com.vn/',
        },
        body: JSON.stringify({ symbols: await boardSymbols() }),
      },
      6000
    );

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) throw new Error('payload rỗng');
    const shares = await sharesJob;

    const closing = isMarketTradingSession() ? null : closingChanges();
    const items: HeatmapStock[] = [];
    for (const raw of list) {
      const li = raw?.listingInfo;
      const mp = raw?.matchPrice || {};
      if (!li || li.isDelisted === 1 || li.stockType === 'WARRANT') continue;

      const symbol = String(li.symbol || mp.symbol || '').toUpperCase();
      if (!symbol) continue;

      const refPrice = Number(li.refPrice || mp.referencePrice || 0);
      const matched = Number(mp.matchPrice || 0);
      const price = matched > 0 ? matched : refPrice;
      if (price <= 0 || refPrice <= 0) continue;

      let change = price - refPrice;
      let changePercent = refPrice > 0 ? Number(((change / refPrice) * 100).toFixed(2)) : 0;

      // Ngoài phiên (15:05 -> 08:30 sáng hôm sau): nếu batch chốt sổ cuối ngày đẩy về 0%, giữ nguyên % chốt phiên
      if (closing && (change === 0 || changePercent === 0)) {
        const pct = closing.get(symbol);
        if (pct) {
          changePercent = pct;
          change = Math.round(price - price / (1 + pct / 100));
        }
      }
      const volume = Number(mp.accumulatedVolume || 0);
      // accumulatedValue của Vietcap tính theo triệu VND
      const totalValue = Number(mp.accumulatedValue || 0) * 1_000_000;
      const mktCapT = marketCapThousandBillion(symbol, price, shares);

      const meta = STOCK_LOOKUP.get(symbol);
      const item: HeatmapStock = {
        symbol,
        name: meta?.name || li.organShortName || li.organName || symbol,
        sector: SECTOR_MAPPING[symbol] || meta?.sector || 'Khác',
        exchange: normalizeExchange(li.board || meta?.exchange),
        price,
        refPrice,
        ceiling: Number(li.ceiling || mp.ceilingPrice || Math.round(refPrice * 1.07)),
        floor: Number(li.floor || mp.floorPrice || Math.round(refPrice * 0.93)),
        change,
        changePercent,
        volume,
        totalValue,
        high: Number(mp.highest || price),
        low: Number(mp.lowest || price),
        mktCapT,
        foreignBuyValue: Number.isFinite(Number(mp.foreignBuyValue)) ? Number(mp.foreignBuyValue) : undefined,
        foreignSellValue: Number.isFinite(Number(mp.foreignSellValue)) ? Number(mp.foreignSellValue) : undefined,
      };

      // Vietcap thỉnh thoảng trả snapshot phiên trước cho một vài mã: giữ bản tốt gần nhất thay vì chuyển tiếp dữ liệu cũ
      items.push(
        vietcapMemory.resolve(symbol, item, {
          totalVolume: volume,
          refPrice,
          eventTime: parseEventTime(mp.time),
        }).value
      );
    }

    if (items.length === 0) throw new Error('không có dữ liệu hợp lệ');
    cooldownUntil.vietcap = 0;
    return items;
  } catch (err) {
    cooldownUntil.vietcap = Date.now() + COOLDOWN_MS;
    console.error(`[market/heatmap] Vietcap lỗi: ${errText(err)}`);
    return null;
  }
}

// ─── Nguồn 2: SSI iBoard (hoạt động tốt từ IP Việt Nam, chặn IP datacenter) ───
async function fetchFromSsi(sharesJob: Promise<Map<string, number>>): Promise<HeatmapStock[] | null> {
  try {
    const load = async (ex: string) => {
      const r = await fetchWithTimeout(`https://iboard-query.ssi.com.vn/stock/exchange/${ex}`, { headers: BROWSER_HEADERS }, 5000);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    };
    // Bảng HNX có thể bị bỏ sau khi các mã chuyển sang HOSE: thiếu bảng này vẫn dùng được bảng HOSE
    const payloads = await Promise.all([load('hose'), load('hnx').catch(() => null)]);
    const rawList = payloads.flatMap((p) => (Array.isArray(p?.data) ? p.data : []));
    if (rawList.length === 0) throw new Error('payload rỗng');
    const shares = await sharesJob;

    const closing = isMarketTradingSession() ? null : closingChanges();
    const items: HeatmapStock[] = [];
    for (const s of rawList) {
      const symRaw = s?.stockSymbol;
      if (!symRaw || String(symRaw).length !== 3) continue;
      if (!(s.stockType === 's' || !s.coveredWarrantType)) continue;
      if (!((s.matchedPrice > 0) || (s.refPrice > 0))) continue;

      const sym = String(symRaw).toUpperCase();
      const meta = STOCK_LOOKUP.get(sym);
      const refPrice = Number(s.refPrice || 0);
      const price = s.matchedPrice > 0 ? s.matchedPrice : refPrice;
      if (price <= 0) continue;

      let change =
        s.priceChange !== undefined && s.priceChange !== null ? s.priceChange : price - refPrice;
      let changePercent =
        s.priceChangePercent !== undefined && s.priceChangePercent !== null
          ? Number(Number(s.priceChangePercent).toFixed(2))
          : refPrice > 0
          ? Number(((change / refPrice) * 100).toFixed(2))
          : 0;

      // Ngoài phiên (15:05 -> 08:30 sáng hôm sau): nếu batch chốt sổ cuối ngày đẩy về 0%, giữ nguyên % chốt phiên
      if (closing && (change === 0 || changePercent === 0)) {
        const pct = closing.get(sym);
        if (pct) {
          changePercent = pct;
          change = Math.round(price - price / (1 + pct / 100));
        }
      }

      items.push({
        symbol: sym,
        name: meta?.name || s.companyNameVi || s.companyNameEn || sym,
        sector: SECTOR_MAPPING[sym] || meta?.sector || 'Khác',
        exchange: normalizeExchange(s.exchange),
        price,
        refPrice,
        ceiling: Number(s.ceiling || Math.round(refPrice * 1.07)),
        floor: Number(s.floor || Math.round(refPrice * 0.93)),
        change,
        changePercent,
        volume: Number(s.nmTotalTradedQty || s.stockVol || 0),
        totalValue: Number(s.nmTotalTradedValue || 0),
        high: Number(s.highest || price),
        low: Number(s.lowest || price),
        mktCapT: marketCapThousandBillion(sym, price, shares),
      });
    }

    if (items.length === 0) throw new Error('không có dữ liệu hợp lệ');
    cooldownUntil.ssi_iboard = 0;
    return items;
  } catch (err) {
    cooldownUntil.ssi_iboard = Date.now() + COOLDOWN_MS;
    console.error(`[market/heatmap] SSI iBoard lỗi: ${errText(err)}`);
    return null;
  }
}

// ─── Ảnh chụp cuối phiên (chỉ dùng khi mọi nguồn realtime đều chết) ───────────
function getSnapshotData(shares: Map<string, number>): HeatmapStock[] {
  try {
    const list = loadLatestScan()?.data ?? [];
    if (list.length === 0) return [];

    return list.map((item) => {
      const sym = String(item.symbol || '').toUpperCase();
      const price = item.price || 0;
      const changePercent =
        item.changePct !== undefined && item.changePct !== null ? Number(item.changePct) : 0;
      const refPrice = price > 0 ? Math.round(price / (1 + changePercent / 100)) : 0;
      const change = price - refPrice;
      const meta = STOCK_LOOKUP.get(sym);

      return {
        symbol: sym,
        name: item.name || meta?.name || sym,
        sector: item.sector || SECTOR_MAPPING[sym] || meta?.sector || 'Khác',
        exchange: normalizeExchange(item.exchange || meta?.exchange),
        price,
        refPrice,
        ceiling: Math.round(refPrice * 1.07),
        floor: Math.round(refPrice * 0.93),
        change,
        changePercent,
        volume: item.volume || 0,
        totalValue: (item.volume || 0) * price,
        high: price,
        low: price,
        mktCapT: marketCapThousandBillion(sym, price, shares),
        rsRating: typeof item.rsRating === 'number' ? item.rsRating : undefined,
      } as HeatmapStock;
    });
  } catch (e) {
    console.error('[market/heatmap] Lỗi tạo ảnh chụp dự phòng:', e);
    return [];
  }
}

function respond(data: HeatmapStock[], source: DataSource, cached: boolean, timestamp: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json(
    {
      success: true,
      timestamp,
      total: data.length,
      source,
      cached,
      stale: source === 'stale' || source === 'snapshot',
      ...extra,
      data,
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function GET() {
  const now = Date.now();

  // Cache 3s trong cùng instance để mọi client dùng chung 1 lần gọi upstream
  if (cachedData && now - cachedData.timestamp < CACHE_TTL_MS) {
    return respond(cachedData.data, cachedData.source, true, cachedData.timestamp);
  }

  const sharesJob = getSharesOutstandingM();
  const upstreams: Array<{ source: UpstreamSource; fetch: (sharesJob: Promise<Map<string, number>>) => Promise<HeatmapStock[] | null> }> = [
    { source: 'vietcap', fetch: fetchFromVietcap },
    { source: 'ssi_iboard', fetch: fetchFromSsi },
  ];

  for (const upstream of upstreams) {
    if (now < cooldownUntil[upstream.source]) continue;
    const data = await upstream.fetch(sharesJob);
    if (data && data.length > 0) {
      cachedData = { timestamp: now, source: upstream.source, data };
      return respond(data, upstream.source, false, now);
    }
  }

  // Mọi nguồn realtime đều lỗi: trả dữ liệu cũ (vẫn mới hơn ảnh chụp) và thử lại ở request sau
  if (cachedData) {
    if (Date.now() - lastErrorLogAt > 30_000) {
      lastErrorLogAt = Date.now();
      console.error('[market/heatmap] Cả 2 nguồn realtime đều lỗi, trả dữ liệu cache cũ.');
    }
    return respond(cachedData.data, 'stale', true, cachedData.timestamp, {
      retriedAt: now,
    });
  }

  const snapshot = getSnapshotData(await sharesJob);
  if (snapshot.length > 0) {
    cachedData = { timestamp: now, source: 'snapshot', data: snapshot };
    console.error('[market/heatmap] Không có nguồn realtime, dùng ảnh chụp cuối phiên.');
    return respond(snapshot, 'snapshot', false, now);
  }

  return NextResponse.json(
    { success: false, message: 'Dữ liệu chưa sẵn sàng' },
    { status: 503, headers: NO_STORE_HEADERS }
  );
}
