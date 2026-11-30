// DNSE Market Data WebSocket Types

export type WsStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface TickData {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  totalVolume: number;
  high: number;
  low: number;
  open: number;
  referencePrice: number;
  ceilingPrice: number;
  floorPrice: number;
  timestamp: number;
  /** Thời điểm sự kiện do nguồn cung cấp (ms) — dùng để loại snapshot cũ; thiếu thì không so sánh theo giờ */
  eventTime?: number;
  matchType?: 'B' | 'S' | 'U'; // Buy, Sell, Unknown
  totalValue?: number;
}

export interface BidOffer {
  price: number;
  volume: number;
}

export interface QuotesData {
  symbol: string;
  bids: BidOffer[]; // 3 levels: best bid -> 3rd bid
  asks: BidOffer[]; // 3 levels: best ask -> 3rd ask
  totalBidVol: number;
  totalAskVol: number;
  timestamp: number;
  /** Ngày của phiên mà sổ lệnh thuộc về (chỉ nguồn DNSE lấy định kỳ có) */
  sessionDate?: string;
}

export interface OHLCCandle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketIndexData {
  symbol: string; // VNINDEX, VN30, HNX, UPCOM
  name: string;
  exchange?: string;
  value: number;
  change: number;
  changePercent: number;
  open?: number;
  high?: number;
  low?: number;
  totalVolume: number;
  totalValue: number;
  advances: number;
  declines: number;
  noChanges: number;
  ceilingCount?: number;
  floorCount?: number;
  totalStocks?: number;
  timestamp: number;
  sparkline?: number[];
}

export interface ForeignInvestorData {
  symbol: string;
  buyVolume: number;
  sellVolume: number;
  buyValue: number;
  sellValue: number;
  netValue: number;
  timestamp: number;
}

export interface DnseSubscribeMessage {
  action: 'subscribe' | 'unsubscribe';
  channel: string;
  symbols: string[];
}

export interface DnseHeartbeatMessage {
  action: 'pong' | 'ping';
}
