'use client';

import { useEffect } from 'react';
import { useMarketStore } from '../store/marketStore';
import { isDnseQuoteFresh, isDnseTradeFresh, registerDnseSymbols, setDnseFocus } from '../services/dnseStream';
import { vnDateOf } from '../utils/tradeSession';
import { hasOrderBook } from '../constants/marketIndexes';

const DEFAULT_SYMBOLS = [
  // Ngân hàng & Tài chính
  'VCB', 'BID', 'CTG', 'TCB', 'MBB', 'ACB', 'VPB', 'HDB', 'STB', 'LPB', 'SHB', 'TPB', 'VIB', 'MSB', 'OCB', 'EIB',
  // Chứng khoán
  'SSI', 'VND', 'VCI', 'HCM', 'SHS', 'MBS', 'FTS', 'BSI', 'CTS', 'VIX',
  // Thép & Vật liệu
  'HPG', 'HSG', 'NKG', 'VGS',
  // Bất động sản
  'VHM', 'VIC', 'VRE', 'KDH', 'NLG', 'PDR', 'DIG', 'DXG', 'CEO', 'NVL', 'KBC', 'IDC', 'VGC', 'SZC', 'BCM', 'TCH',
  // Công nghệ
  'FPT', 'CMG', 'ELC',
  // Bán lẻ & Tiêu dùng
  'MWG', 'FRT', 'DGW', 'PNJ', 'MSN', 'VNM', 'SAB', 'DBC', 'HAG', 'BAF', 'VHC', 'ANV',
  // Năng lượng & Dầu khí
  'GAS', 'PLX', 'BSR', 'PVD', 'PVS', 'PVT', 'PVP', 'POW', 'REE', 'PC1',
  // Hóa chất & Phân bón
  'DGC', 'DCM', 'DPM', 'CSV', 'GVR',
  // Công nghiệp & Xây dựng, Vận tải
  'GEX', 'VSC', 'GMD', 'HAH', 'VCG', 'HHV', 'CII', 'VJC'
];


// Global Singleton Streaming Manager across all hook instances
let activeHookCount = 0;
let liveStreamInterval: NodeJS.Timeout | null = null;
let currentTrackedSymbol = '';
let seenTradeFingerprints = new Set<string>();
// Chỉ cho 1 chu kỳ chạy tại một thời điểm: nếu mạng chậm > 2s, chu kỳ cũ trả về muộn sẽ không còn ghi đè chu kỳ mới
let streamCycleRunning = false;

async function executeStreamCycle() {
  if (streamCycleRunning) return;
  const state = useMarketStore.getState();
  const symbol = state.selectedSymbol;
  if (!hasOrderBook(symbol)) return;

  // Giảm tải khi người dùng đang chuyển sang tab khác
  if (typeof document !== 'undefined' && document.hidden) {
    return;
  }

  streamCycleRunning = true;
  try {
    await runStreamCycle(state, symbol);
  } finally {
    streamCycleRunning = false;
  }
}

/** Khi sổ lệnh đang về trực tiếp từ DNSE, bảng giá định kỳ chỉ đối soát (tham chiếu, cao/thấp) thưa hơn */
const LIVE_RECONCILE_MS = 10_000;
let lastBoardAt = { symbol: '', at: 0 };

async function runStreamCycle(state: ReturnType<typeof useMarketStore.getState>, symbol: string) {

  // 1. Sổ lệnh và giá (máy chủ ưu tiên DNSE, dự phòng Vietcap)
  const skipBoard = isDnseQuoteFresh(symbol) && lastBoardAt.symbol === symbol && Date.now() - lastBoardAt.at < LIVE_RECONCILE_MS;
  try {
    const obRes = skipBoard ? null : await fetch(`/api/market/orderbook?symbol=${symbol}`);
    const obJson = obRes ? await obRes.json() : { success: false };
    if (obRes) lastBoardAt = { symbol, at: Date.now() };
    if (obJson.success && obJson.data) {
      const d = obJson.data;
      state.updateQuotes({
        symbol: d.symbol,
        bids: d.bids || [],
        asks: d.asks || [],
        totalBidVol: d.totalBidVol || 0,
        totalAskVol: d.totalAskVol || 0,
        timestamp: d.timestamp || Date.now(),
        sessionDate: d.sessionDate,
      });

      if (d.price) {
        state.updateTick({
          symbol: d.symbol,
          price: d.price,
          change: d.change,
          changePercent: d.changePercent,
          volume: d.totalVolume,
          totalVolume: d.totalVolume,
          high: d.high,
          low: d.low,
          open: d.open,
          referencePrice: d.referencePrice,
          ceilingPrice: d.ceilingPrice,
          floorPrice: d.floorPrice,
          timestamp: d.timestamp || Date.now(),
          eventTime: typeof d.eventTime === 'number' ? d.eventTime : undefined,
          matchType: 'B',
        });
      }

      // Đánh dấu trạng thái kết nối thành công để mọi badge trên UI chuyển màu xanh Realtime
      if (state.wsStatus !== 'connected') {
        state.setWsStatus('connected');
      }
      state.setLastHeartbeat(Date.now());
    }
  } catch {
    // Bỏ qua lỗi mạng tạm thời
  }

  // 2. Cập nhật Khớp Lệnh Real-time & Bắn Tick cho Radar Cá Mập
  // Đang nhận khớp lệnh trực tiếp từ DNSE thì không phát lại từ nguồn định kỳ
  if (isDnseTradeFresh(symbol)) return;
  try {
    const trRes = await fetch(`/api/market/trades?symbol=${symbol}&limit=50`);
    const trJson = await trRes.json();
    // Đầu phiên nguồn còn trả lệnh của phiên trước: không phát lại thành khớp lệnh trực tiếp
    const session: string | undefined = trJson.data?.sessionDate;
    if (trJson.success && trJson.data?.trades && (!session || session === vnDateOf(Date.now()))) {
      const trades = trJson.data.trades;

      // Khi đổi mã cổ phiếu mới: reset danh sách đã xem & emit tick đầu tiên
      if (currentTrackedSymbol !== symbol) {
        currentTrackedSymbol = symbol;
        seenTradeFingerprints = new Set(
          trades.slice(0, 40).map((t: any) => `${t.time}_${t.volume}_${t.price}_${t.type}`)
        );

        if (trades.length > 0 && trades[0].type !== 'U') {
          const latest = trades[0];
          const rawP = latest.price;
          const priceInVnd = rawP < 500 ? Math.round(rawP * 1000) : Math.round(rawP);
          state.setLastTradeTick({
            id: latest.seq ? `dnse-${symbol}-${latest.seq}` : `stream-${symbol}-${latest.time}-${latest.volume}`,
            seq: latest.seq,
            symbol,
            price: priceInVnd,
            volume: latest.volume,
            matchType: latest.type === 'M' ? 'B' : 'S',
            timestamp: Date.now(),
          });
        }
      } else {
        // Phát hiện các lệnh khớp MỚI xuất hiện trên sàn
        const newTrades: any[] = [];
        for (const t of trades) {
          const fp = `${t.time}_${t.volume}_${t.price}_${t.type}`;
          if (!seenTradeFingerprints.has(fp)) {
            newTrades.push(t);
            seenTradeFingerprints.add(fp);
          }
        }

        // Nếu có lệnh mới, emit lệnh mới nhất để kích hoạt badge 'VỪA KHỚP'
        if (newTrades.length > 0 && newTrades[0].type !== 'U') {
          const newest = newTrades[0];
          const rawP = newest.price;
          const priceInVnd = rawP < 500 ? Math.round(rawP * 1000) : Math.round(rawP);
          state.setLastTradeTick({
            id: newest.seq ? `dnse-${symbol}-${newest.seq}` : `stream-${symbol}-${newest.time}-${newest.volume}-${Date.now()}`,
            seq: newest.seq,
            symbol,
            price: priceInVnd,
            volume: newest.volume,
            matchType: newest.type === 'M' ? 'B' : 'S',
            timestamp: Date.now(),
          });
        }
      }
    }
  } catch {
    // Bỏ qua lỗi mạng tạm thời
  }
}

function startGlobalStreaming() {
  if (liveStreamInterval) return;
  // Thực hiện ngay chu kỳ đầu tiên
  executeStreamCycle();
  // Lặp lại mỗi 2 giây (Zero Lag Realtime)
  liveStreamInterval = setInterval(executeStreamCycle, 2000);
}

function stopGlobalStreaming() {
  if (liveStreamInterval) {
    clearInterval(liveStreamInterval);
    liveStreamInterval = null;
  }
}

export function useDnseWebSocket(symbols: string[] = DEFAULT_SYMBOLS) {
  const { selectedSymbol, wsStatus } = useMarketStore();

  // Giá trực tiếp DNSE qua máy chủ (/api/market/stream), một luồng dùng chung cho cả trang
  useEffect(() => registerDnseSymbols(symbols), [symbols]);
  useEffect(() => setDnseFocus(hasOrderBook(selectedSymbol) ? selectedSymbol : ''), [selectedSymbol]);

  // Chu kỳ lấy định kỳ (sổ lệnh, khớp lệnh) làm nền và dự phòng; không nạp sẵn dữ liệu giả vào store
  useEffect(() => {
    if (selectedSymbol) executeStreamCycle();
  }, [selectedSymbol]);

  useEffect(() => {
    activeHookCount++;
    startGlobalStreaming();

    // Quay lại tab thì đồng bộ ngay
    const handleVisibilityChange = () => {
      if (!document.hidden) executeStreamCycle();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      activeHookCount = Math.max(0, activeHookCount - 1);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (activeHookCount === 0) stopGlobalStreaming();
    };
  }, []);

  return { wsStatus, selectedSymbol };
}
