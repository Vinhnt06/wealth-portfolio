/**
 * Một luồng giá DNSE dùng chung cho cả trang (qua /api/market/stream).
 * Mỗi nơi cần giá đăng ký danh sách mã của mình; luồng chỉ mở trong giờ giao dịch và khi tab đang hiển thị,
 * để không tốn thời gian chạy của máy chủ.
 */
import { useMarketStore } from '../store/marketStore';
import { isMarketTradingSession } from '../utils/marketHours';
import { DnseMessage, mapDnseIndex, mapDnseQuote, mapDnseTick, mapDnseTrade } from '../utils/dnseStreamMap';

const MAX_SYMBOLS = 90;
const RECONNECT_DEBOUNCE_MS = 500;
const CHECK_MS = 20_000;
/** Quá khoảng này không nhận bản tin nào thì không còn coi là đang nhận trực tiếp */
const LIVE_WINDOW_MS = 30_000;
const TRADE_FRESH_MS = 15_000;
/** Lỗi liên tiếp quá số này thì ngừng để trình duyệt khỏi nối dồn dập; lượt kiểm tra định kỳ sẽ thử lại */
const MAX_FAILURES = 3;

const registrations = new Map<number, string[]>();
let nextId = 0;
let focusSymbol = '';
let source: EventSource | null = null;
let currentUrl = '';
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let checkTimer: ReturnType<typeof setInterval> | null = null;
let lastDataAt = 0;
let heartbeatAt = 0;
const tradeAt = new Map<string, number>();
const quoteAt = new Map<string, number>();

/** true nếu vừa nhận sổ lệnh của mã này từ DNSE (bảng giá định kỳ chỉ cần đối soát thưa hơn) */
export const isDnseQuoteFresh = (symbol: string) => Date.now() - (quoteAt.get(symbol) ?? 0) < TRADE_FRESH_MS;

/** true nếu vừa nhận khớp lệnh của mã này từ DNSE (nguồn dự phòng không cần phát lại) */
export const isDnseTradeFresh = (symbol: string) => Date.now() - (tradeAt.get(symbol) ?? 0) < TRADE_FRESH_MS;

export function markDnseData() {
  lastDataAt = Date.now();
  const state = useMarketStore.getState();
  if (!state.dnseLive) state.setDnseLive(true);
  // Bản tin có thể đến hàng chục lần mỗi giây: chỉ ghi nhịp tim mỗi giây một lần
  if (lastDataAt - heartbeatAt >= 1000) {
    heartbeatAt = lastDataAt;
    state.setLastHeartbeat(lastDataAt);
  }
}

function apply(message: DnseMessage) {
  const state = useMarketStore.getState();
  markDnseData();
  if (message.T === 'q') {
    const quote = mapDnseQuote(message);
    if (quote) {
      quoteAt.set(quote.symbol, Date.now());
      state.updateQuotes(quote, 'mqtt');
    }
  } else if (message.T === 't' || message.T === 'te') {
    const tick = mapDnseTick(message, state.ticks[message.symbol || '']);
    if (tick) state.updateTick(tick, 'mqtt');
    const trade = mapDnseTrade(message);
    if (trade && trade.symbol === state.selectedSymbol && trade.side && trade.volume > 0) {
      tradeAt.set(trade.symbol, trade.now);
      state.setLastTradeTick({
        id: trade.seq ? `dnse-${trade.symbol}-${trade.seq}` : `dnse-${trade.symbol}-${trade.eventTime ?? trade.now}-${trade.volume}`,
        seq: trade.seq,
        symbol: trade.symbol,
        price: trade.price,
        volume: trade.volume,
        matchType: trade.side,
        timestamp: trade.eventTime ?? trade.now,
      });
    }
  } else if (message.T === 'mi') {
    const index = mapDnseIndex(message, (s) => useMarketStore.getState().indexes[s]);
    if (index) state.updateIndex(index, 'mqtt');
  }
}

/** Mã đang xem đứng đầu, rồi đến các danh sách đăng ký sau cùng (đang hiển thị), theo thứ tự ưu tiên của danh sách.
 *  Địa chỉ luôn sắp xếp mã, để chỉ đổi thứ tự thì không nối lại */
function wantedUrl(): string {
  if (registrations.size === 0 || document.hidden || !isMarketTradingSession()) return '';
  const picked = new Set<string>(focusSymbol ? [focusSymbol] : []);
  for (const list of Array.from(registrations.values()).reverse()) {
    for (const symbol of list) {
      if (picked.size >= MAX_SYMBOLS) break;
      picked.add(symbol);
    }
  }
  const query = new URLSearchParams({ symbols: Array.from(picked).sort().join(',') });
  if (focusSymbol) query.set('focus', focusSymbol);
  return `/api/market/stream?${query}`;
}

function disconnect() {
  source?.close();
  source = null;
  currentUrl = '';
}

function sync() {
  const state = useMarketStore.getState();
  if (state.dnseLive && Date.now() - lastDataAt > LIVE_WINDOW_MS) state.setDnseLive(false);
  const url = wantedUrl();
  if (url === currentUrl && (source ? source.readyState !== EventSource.CLOSED : !url)) return;
  disconnect();
  if (!url) return;
  currentUrl = url;
  const opened = new EventSource(url);
  source = opened;
  let failures = 0;
  opened.onopen = () => {
    failures = 0;
  };
  opened.onerror = () => {
    if (++failures >= MAX_FAILURES) opened.close();
  };
  opened.onmessage = (event) => {
    try {
      apply(JSON.parse(event.data));
    } catch {
      // bỏ qua khung tin không hợp lệ
    }
  };
}

function scheduleSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, RECONNECT_DEBOUNCE_MS);
}

export function setDnseFocus(symbol: string) {
  focusSymbol = /^[A-Z0-9]{3}$/.test(symbol) ? symbol : '';
  scheduleSync();
}

/** Đăng ký danh sách mã; trả về hàm huỷ đăng ký */
export function registerDnseSymbols(symbols: string[]): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return () => {};
  const id = ++nextId;
  registrations.set(id, symbols.filter((s) => /^[A-Z0-9]{3}$/.test(s)));
  if (!checkTimer) {
    checkTimer = setInterval(sync, CHECK_MS);
    document.addEventListener('visibilitychange', scheduleSync);
  }
  scheduleSync();
  return () => {
    registrations.delete(id);
    scheduleSync();
  };
}
