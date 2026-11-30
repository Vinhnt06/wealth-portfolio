/**
 * Đổi bản tin WebSocket của DNSE sang kiểu dữ liệu của app (thuần hàm).
 *
 * Đơn vị (đối chiếu API DNSE với bảng giá Vietcap ngày 30/11/2026, 7 mã trên cả 3 sàn):
 *  - Giá tính bằng NGHÌN đồng.
 *  - Khối lượng cổ phiếu tính theo đơn vị 10 cổ phiếu.
 * Tên trường theo SDK chính thức dnse-tech/openapi-sdk.
 */
import type { MarketIndexData, QuotesData, TickData } from '../types/dnse.types';

export const DNSE_VOLUME_UNIT = 10;

export interface DnseMessage {
  /** t = khớp lệnh, te = khớp lệnh mở rộng, q = chào mua/bán, mi = chỉ số */
  T?: string;
  symbol?: string;
  matchPrice?: number;
  matchQtty?: number;
  side?: string | number;
  totalVolumeTraded?: number;
  highestPrice?: number;
  lowestPrice?: number;
  openPrice?: number;
  bid?: DnseLevel[];
  offer?: DnseLevel[];
  indexName?: string;
  valueIndexes?: number;
  changedValue?: number;
  fluctuationUpIssueCount?: number;
  fluctuationDownIssueCount?: number;
  fluctuationSteadinessIssueCount?: number;
  time?: unknown;
  transactTime?: unknown;
}
interface DnseLevel {
  price?: number;
  qtty?: number;
  quantity?: number;
}

const vnd = (thousand: number | undefined) => Math.round(Number(thousand || 0) * 1000);
const shares = (units: number | undefined) => Math.round(Number(units || 0) * DNSE_VOLUME_UNIT);

/** "2026-11-30 14:45:02.967" (giờ VN), ISO, {Seconds, Nanos} hoặc giây → mili giây */
export function parseDnseTime(value: unknown): number | undefined {
  let ms = NaN;
  if (typeof value === 'string') {
    ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}+07:00`);
  } else if (typeof value === 'number') {
    ms = value < 1e12 ? value * 1000 : value;
  } else if (value && typeof value === 'object') {
    const t = value as { Seconds?: number; Nanos?: number };
    if (t.Seconds) ms = t.Seconds * 1000 + Math.floor((t.Nanos || 0) / 1e6);
  }
  return Number.isFinite(ms) ? ms : undefined;
}

export function mapDnseQuote(m: DnseMessage, now = Date.now()): QuotesData | null {
  const levels = (rows: DnseLevel[] | undefined) =>
    (rows ?? [])
      .map((r) => ({ price: vnd(r.price), volume: shares(r.qtty ?? r.quantity) }))
      .filter((r) => r.price > 0)
      .slice(0, 10); // HOSE 3 mức, HNX và UPCoM 10 mức
  const bids = levels(m.bid);
  const asks = levels(m.offer);
  if (!m.symbol || (bids.length === 0 && asks.length === 0)) return null;
  const sum = (rows: { volume: number }[]) => rows.reduce((a, r) => a + r.volume, 0);
  return { symbol: m.symbol, bids, asks, totalBidVol: sum(bids), totalAskVol: sum(asks), timestamp: now };
}

/** Chiều khớp; giá trị chưa rõ nghĩa → null, không đoán */
export const dnseSide = (side: unknown): 'B' | 'S' | null => (side === 'BUY' ? 'B' : side === 'SELL' ? 'S' : null);

export function mapDnseTrade(m: DnseMessage, now = Date.now()) {
  const price = vnd(m.matchPrice);
  const volume = shares(m.matchQtty);
  if (!m.symbol || price <= 0) return null;
  const seq = m.totalVolumeTraded ? shares(m.totalVolumeTraded) : undefined;
  return { symbol: m.symbol, price, volume, side: dnseSide(m.side), eventTime: parseDnseTime(m.time), seq, now };
}

/**
 * Giá mới nhất. Bản tin khớp lệnh không có giá tham chiếu, nên chỉ cập nhật mã đã có giá tham chiếu
 * (do bảng giá REST nạp trước); chưa có thì bỏ qua, không bịa.
 */
export function mapDnseTick(m: DnseMessage, prev: TickData | undefined, now = Date.now()): TickData | null {
  const trade = mapDnseTrade(m, now);
  if (!trade || !prev || !(prev.referencePrice > 0)) return null;
  const change = trade.price - prev.referencePrice;
  return {
    ...prev,
    price: trade.price,
    change,
    changePercent: Number(((change / prev.referencePrice) * 100).toFixed(2)),
    volume: trade.volume,
    totalVolume: m.totalVolumeTraded ? shares(m.totalVolumeTraded) : prev.totalVolume,
    high: vnd(m.highestPrice) || prev.high,
    low: vnd(m.lowestPrice) || prev.low,
    open: vnd(m.openPrice) || prev.open,
    timestamp: now,
    eventTime: trade.eventTime,
    matchType: trade.side ?? 'U',
  };
}

const INDEX_ALIAS: Record<string, string> = {
  VNINDEX: 'VNINDEX',
  VN30: 'VN30',
  HNX: 'HNX',
  HNXINDEX: 'HNX',
  UPCOM: 'UPCOM',
  UPCOMINDEX: 'UPCOM',
  HNXUPCOMINDEX: 'UPCOM',
};

/**
 * Chỉ số: chỉ lấy điểm, thay đổi và số mã tăng/giảm. Khối lượng và giá trị giữ theo nguồn đang có vì đơn vị
 * của hai trường này trong bản tin chưa được đối chiếu.
 */
export function mapDnseIndex(
  m: DnseMessage,
  lookup: (symbol: string) => MarketIndexData | undefined,
  now = Date.now()
): MarketIndexData | null {
  const symbol = INDEX_ALIAS[String(m.indexName || '').toUpperCase().replace(/[^A-Z0-9]/g, '')];
  const prev = symbol ? lookup(symbol) : undefined;
  const value = Number(m.valueIndexes || 0);
  if (!prev || !(value > 0) || typeof m.changedValue !== 'number') return null;
  const before = value - m.changedValue;
  return {
    ...prev,
    value,
    change: m.changedValue,
    changePercent: before > 0 ? Number(((m.changedValue / before) * 100).toFixed(2)) : prev.changePercent,
    advances: m.fluctuationUpIssueCount ?? prev.advances,
    declines: m.fluctuationDownIssueCount ?? prev.declines,
    noChanges: m.fluctuationSteadinessIssueCount ?? prev.noChanges,
    timestamp: now,
  };
}

/**
 * Ghép sổ lệnh lấy định kỳ (có thể chỉ 3 mức) với sổ trực tiếp sâu hơn của DNSE: các mức đầu lấy bản định kỳ
 * (mới đối soát), các mức sâu hơn giữ của DNSE nếu giá còn nằm ngoài mức cuối của bản định kỳ.
 * Nhờ vậy số mức không nhảy qua lại giữa 10 và 3.
 */
export function mergeDepth(live: QuotesData, polled: QuotesData): QuotesData {
  const side = (deep: QuotesData['bids'], top: QuotesData['bids'], isDeeper: (price: number, last: number) => boolean) => {
    if (top.length === 0 || deep.length <= top.length) return top;
    const last = top[top.length - 1].price;
    return [...top, ...deep.filter((level) => isDeeper(level.price, last))].slice(0, 10);
  };
  const bids = side(live.bids, polled.bids, (price, last) => price < last);
  const asks = side(live.asks, polled.asks, (price, last) => price > last);
  const sum = (rows: QuotesData['bids']) => rows.reduce((a, r) => a + r.volume, 0);
  return { ...polled, bids, asks, totalBidVol: sum(bids), totalAskVol: sum(asks) };
}
