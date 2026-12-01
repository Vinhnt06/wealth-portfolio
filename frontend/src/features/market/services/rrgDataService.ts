import {
  RRG_SECTOR_CONFIGS,
  RRG_GROUP_OPTIONS,
  calculateRRGSeries,
  getQuadrant,
  getQuadrantInfo,
  RRGSectorData,
  RRGDataset,
  RRGQuadrant,
} from '@/features/market/utils/rrgCalculator';
import { fetchOhlc, type OhlcResolution } from '@/features/market/utils/ohlcSource';

interface CandlePoint {
  date: string;
  close: number;
}

interface RRGCacheItem {
  timestamp: number;
  data: RRGDataset;
}

const cacheStore: Record<string, RRGCacheItem> = {};
const CACHE_TTL_MS = 60 * 1000; // 60 seconds cache

/** Gộp giá đóng cửa ngày thành tuần, ghi ngày thứ Hai (nến tuần của Entrade chỉ có từ 2021 và thiếu phiên) */
function toWeekly(points: CandlePoint[]): CandlePoint[] {
  const weeks = new Map<string, number>();
  for (const p of points) {
    const d = new Date(`${p.date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    weeks.set(d.toISOString().slice(0, 10), p.close);
  }
  return Array.from(weeks, ([date, close]) => ({ date, close }));
}

/** Tải nến; thử lại 1 lần nếu lỗi/hết giờ — thiếu một mã sẽ làm lệch chỉ số ngành */
async function fetchEntradeCandles(symbol: string, isIndex: boolean, resolution: string = '1D'): Promise<CandlePoint[]> {
  const first = await fetchEntradeCandlesOnce(symbol, isIndex, resolution);
  if (first.length > 0) return first;
  await new Promise((r) => setTimeout(r, 300));
  return fetchEntradeCandlesOnce(symbol, isIndex, resolution);
}

async function fetchEntradeCandlesOnce(symbol: string, isIndex: boolean, resolution: string = '1D'): Promise<CandlePoint[]> {
  const type = isIndex ? 'index' : 'stock';
  const now = Math.floor(Date.now() / 1000);
  const daysBack = resolution === '1W' ? 730 : 180;
  const from = now - daysBack * 24 * 3600;

  const json = await fetchOhlc({ kind: type, symbol, from, to: now, resolution: resolution === '1W' ? '1D' : (resolution as OhlcResolution), timeoutMs: 8000 });
  if (!json) return [];
  const points = json.t.map((t, i) => ({ date: new Date(t * 1000).toISOString().split('T')[0], close: json.c[i] }));
  return resolution === '1W' ? toWeekly(points) : points;
}

/**
 * Chỉ số ngành CÂN BẰNG TỶ TRỌNG, nối chuỗi theo lợi suất từng phiên (chain-linked):
 * level(t) = level(t-1) × (1 + trung bình lợi suất phiên t của các mã có giá cả 2 phiên).
 * Không chuẩn hoá theo giá phiên đầu tiên của từng mã — cách cũ làm chỉ số ngành nhảy bậc khi một mã
 * bắt đầu/ngừng có dữ liệu (mới niêm yết, tạm ngừng giao dịch).
 */
function buildEqualWeightIndex(members: CandlePoint[][], dateList: string[]): CandlePoint[] {
  const maps = members.map((candles) => {
    const m = new Map<string, number>();
    candles.forEach((c) => {
      if (c.close > 0) m.set(c.date, c.close);
    });
    return m;
  });
  const out: CandlePoint[] = [];
  let level = 100;
  let prevDate: string | null = null;
  for (const d of dateList) {
    const hasAny = maps.some((m) => m.has(d));
    if (!hasAny) continue;
    if (prevDate !== null) {
      const rets: number[] = [];
      for (const m of maps) {
        const p0 = m.get(prevDate);
        const p1 = m.get(d);
        if (p0 && p1) rets.push(p1 / p0 - 1);
      }
      if (rets.length > 0) level *= 1 + rets.reduce((a, b) => a + b, 0) / rets.length;
    }
    out.push({ date: d, close: level });
    prevDate = d;
  }
  return out;
}

/**
 * Lấy bộ dữ liệu RRG tính toán trực tiếp từ dữ liệu thực tế DNSE Entrade (có cache 60s)
 * Hỗ trợ group = 'all' (16 nhóm ngành tổng thể) hoặc group = mã ngành (ví dụ: 'banking', 'securities', 'vn30'...)
 */
export async function getLiveRRGDataset(
  timeframe: '1D' | '1W' = '1D',
  tailLength: number = 4,
  benchmark: string = 'VNINDEX',
  group: string = 'all'
): Promise<RRGDataset | null> {
  const cacheKey = `${group}_${timeframe}_${tailLength}_${benchmark}`;
  const now = Date.now();

  if (cacheStore[cacheKey] && now - cacheStore[cacheKey].timestamp < CACHE_TTL_MS) {
    return cacheStore[cacheKey].data;
  }

  try {
    // 1. Fetch Benchmark (VNINDEX) candles — lỗi tạm thời thì trả bản gần nhất (đánh dấu stale) thay vì báo lỗi
    const benchCandles = await fetchEntradeCandles(benchmark, true, timeframe);
    if (!benchCandles.length) {
      const last = cacheStore[cacheKey]?.data;
      return last ? { ...last, stale: true } : null;
    }

    // A. XỬ LÝ THEO TỪNG NHÓM NGÀNH / RỔ CỔ PHIẾU CỤ THỂ
    const selectedGroupOption = RRG_GROUP_OPTIONS.find((g) => g.id === group);
    if (selectedGroupOption && selectedGroupOption.symbols && selectedGroupOption.symbols.length > 0) {
      const symbols = selectedGroupOption.symbols;
      const symbolCandleMap = new Map<string, CandlePoint[]>();
      const batchSize = 10;
      for (let i = 0; i < symbols.length; i += batchSize) {
        const batch = symbols.slice(i, i + batchSize);
        const batchPromises = batch.map(async (sym) => {
          const candles = await fetchEntradeCandles(sym, false, timeframe);
          return { sym, candles };
        });
        const batchRes = await Promise.all(batchPromises);
        batchRes.forEach(({ sym, candles }) => {
          if (candles.length) {
            symbolCandleMap.set(sym, candles);
          }
        });
      }

      const sectorsData: RRGSectorData[] = [];
      let leadingCount = 0;
      let weakeningCount = 0;
      let laggingCount = 0;
      let improvingCount = 0;

      for (const sym of symbols) {
        const stockCandles = symbolCandleMap.get(sym);
        if (!stockCandles || stockCandles.length < 28) continue;

        const points = calculateRRGSeries(stockCandles, benchCandles, 14, 1.8, tailLength);
        if (!points.length) continue;

        const currentPoint = points[points.length - 1];
        const prevPoint = points.length >= 2 ? points[points.length - 2] : currentPoint;

        const quadrant = getQuadrant(currentPoint.rsRatio, currentPoint.rsMomentum);
        if (quadrant === 'leading') leadingCount++;
        else if (quadrant === 'weakening') weakeningCount++;
        else if (quadrant === 'lagging') laggingCount++;
        else if (quadrant === 'improving') improvingCount++;

        const dx = currentPoint.rsRatio - 100;
        const dy = currentPoint.rsMomentum - 100;
        const distanceFromCenter = Number(Math.sqrt(dx * dx + dy * dy).toFixed(2));
        const rawAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
        const angle = Number(((rawAngle + 360) % 360).toFixed(1));

        const vdx = currentPoint.rsRatio - prevPoint.rsRatio;
        const vdy = currentPoint.rsMomentum - prevPoint.rsMomentum;
        const velocity = Number(Math.sqrt(vdx * vdx + vdy * vdy).toFixed(2));

        const lastClose = stockCandles[stockCandles.length - 1]?.close || 1;
        const prevClose = stockCandles[stockCandles.length - 2]?.close || lastClose;
        const changePercent = Number((((lastClose - prevClose) / prevClose) * 100).toFixed(2));

        const lookbackPeriods = timeframe === '1W' ? 13 : 63;
        let relativePerf3M = 0;
        if (stockCandles.length > lookbackPeriods && benchCandles.length > lookbackPeriods) {
          const sLast = stockCandles[stockCandles.length - 1].close;
          const sPast = stockCandles[stockCandles.length - 1 - lookbackPeriods].close;
          const bLast = benchCandles[benchCandles.length - 1].close;
          const bPast = benchCandles[benchCandles.length - 1 - lookbackPeriods].close;
          if (sPast > 0 && bPast > 0) {
            const sReturn = ((sLast - sPast) / sPast) * 100;
            const bReturn = ((bLast - bPast) / bPast) * 100;
            relativePerf3M = Number((sReturn - bReturn).toFixed(2));
          }
        }

        sectorsData.push({
          id: sym,
          name: sym,
          shortName: sym,
          color: getQuadrantInfo(quadrant).color,
          symbols: [sym],
          points,
          currentPoint,
          quadrant,
          distanceFromCenter,
          angle,
          velocity,
          changePercent,
          relativePerf3M,
        });
      }

      sectorsData.sort((a, b) => b.distanceFromCenter - a.distanceFromCenter);
      const dateList = benchCandles.map((c) => c.date);

      const dataset: RRGDataset = {
        sectors: sectorsData,
        benchmark,
        dateRange: {
          start: dateList[0] || '',
          end: dateList[dateList.length - 1] || '',
        },
        summary: {
          leading: leadingCount,
          weakening: weakeningCount,
          lagging: laggingCount,
          improving: improvingCount,
          total: sectorsData.length,
        },
      };

      cacheStore[cacheKey] = {
        timestamp: now,
        data: dataset,
      };

      return dataset;
    }

    // B. XỬ LÝ TOÀN BỘ 16 NHÓM NGÀNH (MẶC ĐỊNH) — dùng MỌI mã đại diện của nhóm (trước chỉ lấy 5 mã đầu
    //    trong khi bảng và phần ghép mã → nhóm lại dùng cả danh sách)
    const symbolsToFetch = new Set<string>();
    RRG_SECTOR_CONFIGS.forEach((sector) => {
      sector.symbols.forEach((s) => symbolsToFetch.add(s));
    });

    const symbolArray = Array.from(symbolsToFetch);
    const symbolCandleMap = new Map<string, CandlePoint[]>();
    const batchSize = 15;
    for (let i = 0; i < symbolArray.length; i += batchSize) {
      const batch = symbolArray.slice(i, i + batchSize);
      const batchPromises = batch.map(async (sym) => {
        const candles = await fetchEntradeCandles(sym, false, timeframe);
        return { sym, candles };
      });
      const batchRes = await Promise.all(batchPromises);
      batchRes.forEach(({ sym, candles }) => {
        if (candles.length) {
          symbolCandleMap.set(sym, candles);
        }
      });
    }

    // 3. Xây dựng chuỗi giá tổ hợp ngành (Composite Sector Price)
    const dateList = benchCandles.map((c) => c.date);
    const sectorsData: RRGSectorData[] = [];
    let leadingCount = 0;
    let weakeningCount = 0;
    let laggingCount = 0;
    let improvingCount = 0;

    for (const config of RRG_SECTOR_CONFIGS) {
      const validStockCandles = config.symbols
        .map((s) => symbolCandleMap.get(s))
        .filter((c): c is CandlePoint[] => !!c && c.length >= 20);

      if (!validStockCandles.length) continue;

      const sectorPrices = buildEqualWeightIndex(validStockCandles, dateList);

      if (sectorPrices.length < 28) continue;

      const points = calculateRRGSeries(sectorPrices, benchCandles, 14, 1.8, tailLength);
      if (!points.length) continue;

      const currentPoint = points[points.length - 1];
      const prevPoint = points.length >= 2 ? points[points.length - 2] : currentPoint;

      const quadrant = getQuadrant(currentPoint.rsRatio, currentPoint.rsMomentum);
      if (quadrant === 'leading') leadingCount++;
      else if (quadrant === 'weakening') weakeningCount++;
      else if (quadrant === 'lagging') laggingCount++;
      else if (quadrant === 'improving') improvingCount++;

      const dx = currentPoint.rsRatio - 100;
      const dy = currentPoint.rsMomentum - 100;
      const distanceFromCenter = Number(Math.sqrt(dx * dx + dy * dy).toFixed(2));
      const rawAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const angle = Number(((rawAngle + 360) % 360).toFixed(1));

      const vdx = currentPoint.rsRatio - prevPoint.rsRatio;
      const vdy = currentPoint.rsMomentum - prevPoint.rsMomentum;
      const velocity = Number(Math.sqrt(vdx * vdx + vdy * vdy).toFixed(2));

      const lastClose = sectorPrices[sectorPrices.length - 1]?.close || 1;
      const prevClose = sectorPrices[sectorPrices.length - 2]?.close || lastClose;
      const changePercent = Number((((lastClose - prevClose) / prevClose) * 100).toFixed(2));

      // Hiệu suất tương đối 3 tháng (13 tuần / 63 phiên) so với VNINDEX
      const lookbackPeriods = timeframe === '1W' ? 13 : 63;
      let relativePerf3M = 0;
      if (sectorPrices.length > lookbackPeriods && benchCandles.length > lookbackPeriods) {
        const sLast = sectorPrices[sectorPrices.length - 1].close;
        const sPast = sectorPrices[sectorPrices.length - 1 - lookbackPeriods].close;
        const bLast = benchCandles[benchCandles.length - 1].close;
        const bPast = benchCandles[benchCandles.length - 1 - lookbackPeriods].close;
        if (sPast > 0 && bPast > 0) {
          const sReturn = ((sLast - sPast) / sPast) * 100;
          const bReturn = ((bLast - bPast) / bPast) * 100;
          relativePerf3M = Number((sReturn - bReturn).toFixed(2));
        }
      }

      sectorsData.push({
        id: config.id,
        name: config.name,
        shortName: config.shortName,
        color: config.color,
        symbols: config.symbols,
        memberCount: validStockCandles.length,
        points,
        currentPoint,
        quadrant,
        distanceFromCenter,
        angle,
        velocity,
        changePercent,
        relativePerf3M,
      });
    }

    sectorsData.sort((a, b) => b.distanceFromCenter - a.distanceFromCenter);

    const dataset: RRGDataset = {
      sectors: sectorsData,
      benchmark,
      dateRange: {
        start: dateList[0] || '',
        end: dateList[dateList.length - 1] || '',
      },
      summary: {
        leading: leadingCount,
        weakening: weakeningCount,
        lagging: laggingCount,
        improving: improvingCount,
        total: sectorsData.length,
      },
    };

    cacheStore[cacheKey] = {
      timestamp: now,
      data: dataset,
    };

    return dataset;
  } catch (error) {
    console.error('getLiveRRGDataset error:', error);
    const last = cacheStore[cacheKey]?.data;
    return last ? { ...last, stale: true } : null;
  }
}

export interface SectorRRGInfo {
  sectorId: string;
  sectorName: string;
  sectorRank: string;
  sectorRS: number;
  sectorStatus: 'Dẫn dắt (Leading)' | 'Cải thiện (Improving)' | 'Suy yếu (Weakening)' | 'Tụt hậu (Lagging)';
  quadrant: RRGQuadrant;
  rsRatio: number;
  rsMomentum: number;
  relativePerf3M: number;
}

/**
 * Khớp mã cổ phiếu và nhóm ngành với kết quả RRG thực tế để trả về trạng thái chuẩn hóa, 
 * tách bạch rõ ràng giữa Sức mạnh ngành (IBD Industry Group Rank 3 Tháng) và Pha luân chuyển RRG.
 */
export function findMatchingRRGSector(
  symbol: string,
  sectorName: string,
  rrgDataset: RRGDataset | null
): SectorRRGInfo | null {
  if (!rrgDataset || !rrgDataset.sectors.length) return null;

  const symbolUpper = symbol.toUpperCase().trim();
  const sectorLower = (sectorName || '').toLowerCase().trim();

  // 1. Tìm theo mã cổ phiếu trong danh sách đại diện ngành
  let matched = rrgDataset.sectors.find((s) => s.symbols.map((x) => x.toUpperCase()).includes(symbolUpper));

  // 2. Nếu không có trong danh sách đại diện, map theo tên nhóm ngành
  if (!matched && sectorLower) {
    matched = rrgDataset.sectors.find((s) => {
      const sName = s.name.toLowerCase();
      const sShort = s.shortName.toLowerCase();
      if (sName.includes(sectorLower) || sectorLower.includes(sName)) return true;
      if (sShort.includes(sectorLower) || sectorLower.includes(sShort)) return true;

      if (sectorLower.includes('bất động sản') && s.id === 'real_estate') return true;
      if (sectorLower.includes('khu công nghiệp') && s.id === 'industrial_park') return true;
      if (sectorLower.includes('ngân hàng') && s.id === 'banking') return true;
      if (sectorLower.includes('chứng khoán') && s.id === 'securities') return true;
      if ((sectorLower.includes('thép') || sectorLower.includes('kim loại')) && s.id === 'steel') return true;
      if (sectorLower.includes('dầu khí') && s.id === 'oil_gas') return true;
      if (sectorLower.includes('bán lẻ') && s.id === 'retail') return true;
      if ((sectorLower.includes('thực phẩm') || sectorLower.includes('đồ uống') || sectorLower.includes('tiêu dùng')) && s.id === 'food_beverage') return true;
      if ((sectorLower.includes('công nghệ') || sectorLower.includes('viễn thông')) && s.id === 'tech') return true;
      if ((sectorLower.includes('xây dựng') || sectorLower.includes('hạ tầng')) && s.id === 'construction') return true;
      if (sectorLower.includes('thủy sản') && s.id === 'seafood') return true;
      if ((sectorLower.includes('nông nghiệp') || sectorLower.includes('chăn nuôi')) && s.id === 'agriculture') return true;
      if ((sectorLower.includes('năng lượng') || sectorLower.includes('điện')) && s.id === 'energy') return true;
      if ((sectorLower.includes('hóa chất') || sectorLower.includes('phân bón')) && s.id === 'chemicals') return true;
      if ((sectorLower.includes('cảng') || sectorLower.includes('logistics') || sectorLower.includes('vận tải')) && s.id === 'logistics') return true;
      if ((sectorLower.includes('cao su') || sectorLower.includes('nhựa')) && s.id === 'rubber_plastic') return true;
      return false;
    });
  }

  if (!matched) return null;

  // 1. Xếp hạng 16 nhóm ngành theo Sức mạnh tương đối 3 tháng so với VNINDEX (Chuẩn Industry Group của O'Neil & Minervini)
  const sortedByPerf = [...rrgDataset.sectors].sort((a, b) => (b.relativePerf3M ?? 0) - (a.relativePerf3M ?? 0));
  const rankIndex = sortedByPerf.findIndex((s) => s.id === matched!.id);
  const rank = rankIndex >= 0 ? rankIndex + 1 : 1;
  const total = sortedByPerf.length;

  // 2. Điểm sức mạnh ngành RS Rating (thang điểm 1 - 99 theo thứ hạng 3 tháng)
  const sectorRS = Math.round(Math.min(99, Math.max(1, 99 - ((rank - 1) / Math.max(1, total - 1)) * 65)));

  // 3. Chu kỳ luân chuyển RRG (Theo góc phần tư Julius de Kempenaer trên đồ thị tuần)
  let sectorStatus: 'Dẫn dắt (Leading)' | 'Cải thiện (Improving)' | 'Suy yếu (Weakening)' | 'Tụt hậu (Lagging)';
  switch (matched.quadrant) {
    case 'leading':
      sectorStatus = 'Dẫn dắt (Leading)';
      break;
    case 'improving':
      sectorStatus = 'Cải thiện (Improving)';
      break;
    case 'weakening':
      sectorStatus = 'Suy yếu (Weakening)';
      break;
    case 'lagging':
    default:
      sectorStatus = 'Tụt hậu (Lagging)';
      break;
  }

  return {
    sectorId: matched.id,
    sectorName: matched.name,
    sectorRank: `Top ${rank} / ${total} ngành`,
    sectorRS,
    sectorStatus,
    quadrant: matched.quadrant,
    rsRatio: matched.currentPoint.rsRatio,
    rsMomentum: matched.currentPoint.rsMomentum,
    relativePerf3M: matched.relativePerf3M ?? 0,
  };
}
