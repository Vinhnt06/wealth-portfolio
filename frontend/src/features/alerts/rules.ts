/**
 * Khi nào thì báo — module thuần, không gọi mạng.
 *
 * Mỗi tin có khoá riêng; khoá đã gửi thì không gửi lại (xem store.ts). Khoá kèm ngày nghĩa là tối đa một lần mỗi phiên.
 *
 * Ngưỡng nổ vol toàn thị trường đo trên 185 mã, nến 5 phút của 64 phiên (28/09–25/12/2026):
 *  - Ngưỡng thông báo trên web (dự phóng gấp 2,2 lần, tăng từ 0,5%): 18 tin mỗi phiên, 80% kết phiên khối lượng thật gấp 1,5 lần.
 *  - Gấp 2 lần, tăng từ 2%, vượt đỉnh 20 phiên, đã khớp ít nhất nửa ngày thường, từ 9:30: 4 tin mỗi phiên, 95%.
 * Cùng một mẫu vừa chọn vừa đo nên thực tế có thể kém hơn. Đây là độ đúng của "nổ vol", không phải xác suất giá còn tăng.
 */
import type { Position } from '../journal/utils/positions';
import { SIGNAL_STOPPED, TREND_BROKEN } from '../journal/utils/signals';
import type { Trade } from '../journal/types';
import type { Plan } from '../market/utils/deployPlan';
import { changeKey, summarizeChanges, type RateChange, type RateEvent } from '../market/utils/depositChanges';
import type { SuperTrendSignal } from '../market/utils/superTrend';
import { expectedVolumeShare, projectDayVolume, vnClock } from '../market/utils/sessionVolume';

export const SURGE = { rVol: 2, changePct: 2, minAvgVol: 300_000, minTradedShare: 0.5, fromMinute: 9 * 60 + 30 };
/** Mã đang giữ: nổ vol báo cả chiều tăng lẫn giảm, và báo khi giá chạy mạnh dù khối lượng bình thường */
const HELD_MOVE_PCT = 4;
const EVENT_HORIZON_DAYS = 30;
const RECENT_MS = 2 * 86400_000;

export interface Live {
  /** Nghìn đồng */
  price: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  changePct: number;
}

export interface AlertItem {
  keys: string[];
  symbol: string;
  icon: string;
  title: string;
  lines: string[];
}

export const vnDate = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

const num = (v: number, digits = 2) => v.toLocaleString('vi-VN', { maximumFractionDigits: digits });
export const price = (v: number) => num(v);
export const pct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), 1)}%`;
export const money = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(Math.round(v)), 0)}đ`;
export const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Khối lượng dự phóng cả phiên gấp mấy lần bình thường; null khi còn quá sớm hoặc khớp quá ít để kết luận */
export function surgeRatio(volume: number, avgVol20: number, nowMs: number): number | null {
  if (avgVol20 <= 0 || vnClock(nowMs).minutes < SURGE.fromMinute || volume < SURGE.minTradedShare * avgVol20) return null;
  return projectDayVolume(volume, avgVol20, expectedVolumeShare(nowMs)) / avgVol20;
}

export const isMarketSurge = (ratio: number | null, changePct: number, avgVol20: number) =>
  ratio !== null && ratio >= SURGE.rVol && changePct >= SURGE.changePct && avgVol20 >= SURGE.minAvgVol;

/** Nhận định kéo dài nhiều ngày, không phải diễn biến mới: để trên web, không nhắn */
const QUIET = new Set(['Dưới MA50', 'Tỷ trọng lớn']);
/** Chỉ cần nhắc một lần cho cả vòng giữ */
const ONCE = new Set(['Đã lãi 1R', 'Đã lãi 2R', SIGNAL_STOPPED]);

/** Từ 15:05 giá đóng cửa mới chắc chắn ở cả ba sàn */
export const CLOSE_MINUTE = 15 * 60 + 5;
/** % giá tự tính lệch bảng giá quá mức này là lịch sử chưa điều chỉnh ngày chia tách/cổ tức, dễ báo bán nhầm */
const MAX_CHANGE_GAP = 3;

/**
 * SuperTrend đảo xuống khi đã đóng cửa. Mỗi tín hiệu nhắn đúng một lần trong một vòng giữ.
 * Kiểm chứng 31/12/2026, 1.288 lệnh MUA ★: bán theo cách này +5,5% mỗi lệnh, bán khi hệ 5 chỉ báo yếu đi chỉ +2,2%.
 */
export function sellItem(p: Position, live: Live, nowMs: number): AlertItem | null {
  const s = p.stSell;
  if (!s) return null;
  if (s.date === vnDate(nowMs)) {
    if (vnClock(nowMs).minutes < CLOSE_MINUTE) return null;
    // Lượt của phiên sau sẽ xét lại bằng lịch sử đã điều chỉnh
    if (p.dayChangePct !== null && Math.abs(p.dayChangePct - live.changePct) > MAX_CHANGE_GAP) return null;
  }
  const whileHeld = s.date >= p.cycle.openDate;
  return {
    keys: [`stsell:${p.symbol}:${p.cycle.openDate}:${s.date}`],
    symbol: p.symbol,
    icon: '🔴',
    title: whileHeld ? 'SuperTrend báo BÁN' : 'SuperTrend đang giảm từ trước khi bạn mua',
    lines: [`Phiên ${dayMonth(s.date)} đóng cửa ${price(s.close)}${s.line === null ? ', đảo sang xu hướng giảm' : `, dưới đường SuperTrend ${price(s.line)}`}`],
  };
}

/** Cắt lỗ, mục tiêu, xu hướng (cùng nhận định với nhật ký), nổ vol và biến động mạnh của một mã đang giữ */
export function heldItems(p: Position, live: Live, avgVol20: number, nowMs: number): AlertItem[] {
  const today = vnDate(nowMs);
  const sell = sellItem(p, live, nowMs);
  const items: AlertItem[] = sell ? [sell] : [];
  // Xu hướng gãy đã có tin báo bán riêng; ở đây chỉ nhắn mốc đang bị nó che
  const hidden = p.signal.headline === TREND_BROKEN;
  const { headline, reasons } = (hidden ? p.signal.behind : p.signal) ?? { headline: '', reasons: [] };
  const level = hidden ? 'WATCH' : p.signal.level;
  if (headline && level !== 'HOLD' && !QUIET.has(headline)) {
    const base = `pos:${p.symbol}:${p.cycle.openDate}:${headline}`;
    items.push({
      keys: [ONCE.has(headline) ? base : `${base}:${today}`],
      symbol: p.symbol,
      icon: level === 'ACT' ? '🔴' : headline.includes('mục tiêu') || ONCE.has(headline) ? '🎯' : '🟠',
      title: headline,
      lines: reasons,
    });
  }

  const ratio = surgeRatio(live.volume, avgVol20, nowMs);
  const dir = live.changePct >= 0 ? 'up' : 'down';
  if (ratio !== null && ratio >= SURGE.rVol) {
    items.push({
      keys: [`vol:${p.symbol}:${today}:${dir}`],
      symbol: p.symbol,
      icon: dir === 'up' ? '🚀' : '⚠️',
      title: dir === 'up' ? 'Nổ vol, giá tăng' : 'Nổ vol, giá giảm',
      lines: [`Khối lượng gấp ${num(ratio, 1)} lần bình thường`],
    });
  }
  if (Math.abs(live.changePct) >= HELD_MOVE_PCT) {
    items.push({
      keys: [`move:${p.symbol}:${today}:${dir}`],
      symbol: p.symbol,
      icon: dir === 'up' ? '📈' : '📉',
      title: dir === 'up' ? 'Tăng mạnh trong phiên' : 'Giảm mạnh trong phiên',
      lines: [],
    });
  }
  return items;
}

/** Lệnh vừa ghi vào nhật ký sau khi đã nối bot */
export function tradeItems(trades: Trade[], pnlByTrade: Map<string, { pnl: number; pnlPct: number }>, linkedAt: string, nowMs: number): AlertItem[] {
  const since = Math.max(Date.parse(linkedAt), nowMs - RECENT_MS);
  return trades
    .filter((t) => (t.side === 'BUY' || t.side === 'SELL') && Date.parse(t.createdAt) > since)
    .map((t) => {
      const buy = t.side === 'BUY';
      const lines = [`${num(t.quantity, 0)} CP giá ${price(t.price)}`];
      if (buy) {
        const { stopLoss: s, target: g } = t;
        lines.push(s ? `Cắt lỗ ${price(s)} (${pct((s / t.price - 1) * 100)})` : 'Chưa đặt cắt lỗ');
        if (g) lines.push(`Mục tiêu ${price(g)} (${pct((g / t.price - 1) * 100)})${s && s < t.price && g > t.price ? `, lời/rủi ro ${num((g - t.price) / (t.price - s), 1)}:1` : ''}`);
      } else {
        const r = pnlByTrade.get(t.id);
        if (r) lines.push(`${r.pnl >= 0 ? 'Lãi' : 'Lỗ'} ${money(r.pnl)} (${pct(r.pnlPct)})`);
      }
      return { keys: [`trade:${t.id}`], symbol: t.symbol, icon: buy ? '🟢' : '⚪', title: buy ? 'Bắt đầu theo dõi lệnh mua' : 'Đã ghi lệnh bán', lines };
    });
}

export interface CompanyEvent {
  code: string;
  type: string;
  typeDesc: string;
  note: string;
  /** Ngày sự kiện có hiệu lực; với cổ tức và quyền mua là ngày giao dịch không hưởng quyền */
  effectiveDate: string;
  /** Cổ tức tiền: ngày nhận tiền */
  actualDate?: string;
}

/** Phiên kế tiếp theo lịch tuần (không biết ngày nghỉ lễ) */
export function nextWeekday(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/** Báo khi sự kiện mới xuất hiện, và nhắc lại một lần ở phiên liền trước */
export function eventItems(events: CompanyEvent[], nowMs: number): AlertItem[] {
  const today = vnDate(nowMs);
  const horizon = vnDate(nowMs + EVENT_HORIZON_DAYS * 86400_000);
  const soon = nextWeekday(today);
  // Chuyển sàn được công bố thành hai sự kiện; chỉ báo "Niêm yết" để không tưởng nhầm là mã bị huỷ niêm yết
  const moving = new Set(events.filter((e) => /^listed(Hose|Hnx)$/.test(e.type)).map((e) => e.code));
  return events
    .filter((e) => e.effectiveDate >= today && e.effectiveDate <= horizon && !(e.type.startsWith('delisted') && moving.has(e.code)))
    .map((e) => {
      const id = `${e.code}:${e.type}:${e.effectiveDate}`;
      const isSoon = e.effectiveDate <= soon;
      const when = e.effectiveDate === today ? 'hôm nay' : isSoon ? 'phiên tới' : `ngày ${dayMonth(e.effectiveDate)}`;
      const exRight = /DIV|RIGHT|ISSUE|BONUS|POLL/i.test(e.type);
      return {
        keys: isSoon ? [`event:${id}`, `event-soon:${id}`] : [`event:${id}`],
        symbol: e.code,
        icon: '📅',
        title: `${e.typeDesc.trim()} ${when}`,
        lines: [
          e.note,
          exRight ? `Ngày không hưởng quyền: ${dayMonth(e.effectiveDate)}` : `Ngày ${dayMonth(e.effectiveDate)}`,
          e.type === 'DIVIDEND' && e.actualDate ? `Ngày nhận tiền: ${dayMonth(e.actualDate)}` : '',
        ].filter(Boolean),
      };
    });
}

export interface NewsItem {
  symbol: string;
  title: string;
  /** YYYY-MM-DD và HH:mm:ss, giờ Việt Nam */
  date: string;
  time: string;
  url: string;
}

/** Tin đăng sau khi nối bot, bỏ các bản trùng tiêu đề trong ngày */
export function freshNews(news: NewsItem[], linkedAt: string, nowMs: number): (NewsItem & { key: string })[] {
  const since = Math.max(Date.parse(linkedAt), nowMs - RECENT_MS);
  const seen = new Set<string>();
  return news
    .filter((n) => Date.parse(`${n.date}T${n.time || '00:00:00'}+07:00`) > since)
    .map((n) => ({ ...n, key: `news:${n.symbol}:${n.date}:${n.title.trim().slice(0, 160)}` }))
    .filter((n) => !seen.has(n.key) && seen.add(n.key));
}

export interface ScanRow {
  symbol: string;
  sector: string;
  /** Đồng */
  price: number;
  changePct: number;
  rsRating: number;
  isStage2: boolean;
}

export const MINERVINI_KEY = (symbol: string) => `mm8:${symbol}`;
const MAX_QUALIFIED_SHOWN = 30;

/** Bản quét chỉ được nhắn khi đã chốt phiên: quét từ 15:00 của chính ngày dữ liệu trở đi */
export const isClosedScan = (dataDate: string | undefined, scannedAt: number): dataDate is string =>
  Boolean(dataDate) && scannedAt >= Date.parse(`${dataDate}T15:00:00+07:00`);

/** Danh sách đạt đủ 8/8, xếp theo RS; `added` là mã lượt trước chưa có (không đánh dấu khi cả danh sách đều mới) */
export function minerviniLines(qualified: ScanRow[], added: Set<string>, held: string[]): string[] {
  const mark = added.size < qualified.length;
  const lines = [...qualified]
    .sort((a, b) => b.rsRating - a.rsRating)
    .slice(0, MAX_QUALIFIED_SHOWN)
    .map(
      (r) =>
        `${mark && added.has(r.symbol) ? '🆕 ' : ''}<b>${r.symbol}</b> ${price(r.price / 1000)} (${pct(r.changePct)}) · RS ${r.rsRating} · ${r.sector.replace(/&/g, '&amp;').replace(/</g, '&lt;')}${held.includes(r.symbol) ? ' · đang giữ' : ''}`
    );
  if (qualified.length > MAX_QUALIFIED_SHOWN) lines.push(`và ${qualified.length - MAX_QUALIFIED_SHOWN} mã khác`);
  return lines.length ? lines : ['Phiên này không có mã nào đạt đủ 8/8.'];
}

/** Mã 8/8 vừa có MUA ★ ở nến đã đóng — xem findStarBuys trong data.ts */
export interface StarBuy {
  row: ScanRow;
  signal: SuperTrendSignal;
}

export function starBuyMessage(buys: StarBuy[], day: string, held: string[]): string {
  const lines = [...buys]
    .sort((a, b) => b.row.rsRating - a.row.rsRating)
    .map(({ row, signal: s }) =>
      [
        `<b>${row.symbol}</b> ${price(row.price / 1000)} (${pct(row.changePct)}) · RS ${row.rsRating}${held.includes(row.symbol) ? ' · đang giữ' : ''}`,
        `Giá tín hiệu ${price(s.entryPrice)} · mốc dừng ${price(s.stopLossPrice)} (${pct((s.stopLossPrice / s.entryPrice - 1) * 100)})`,
      ].join('\n')
    );
  return [`⭐ <b>Minervini 8/8 vừa có MUA ★ · ${dayMonth(day)}</b>`, ...lines, '', 'Loại tín hiệu này trước đây thắng khoảng 48%, nên luôn cần mốc dừng.'].join('\n');
}

/** Các mức vốn được giải ngân có thể có */
export const PLAN_LEVELS = [0, 30, 60, 100];

/** Bước đầu tiên chưa mở mà chỉ do thiếu số thì chưa kết luận được, không được coi là kế hoạch đã đổi */
export const isPlanKnown = (plan: Plan) => plan.steps.find((s) => s.status !== 'OPEN')?.status !== 'UNKNOWN';

/** `prev` = null khi báo lần đầu */
export function planMessage(plan: Plan, prev: number | null): string {
  const up = prev !== null && plan.openPct > prev;
  const head = prev === null ? '🧭 <b>Kế hoạch giải ngân hiện tại</b>' : `${up ? '🟢' : '🔴'} <b>Kế hoạch giải ngân đổi: ${prev}% → ${plan.openPct}%</b>`;
  return [head, `<b>${plan.title}</b>${prev === null ? ` · được giải ngân ${plan.openPct}%` : ''}`, plan.reason].join('\n');
}

const RATE_WINDOW_MS = 3 * 86400_000;
const MAX_BANKS_SHOWN = 12;

/**
 * Thay đổi lãi suất trong 3 ngày gần đây. Cùng một thay đổi được API trả hai lần với hai thời điểm khác nhau (lúc vừa
 * thấy và lúc cron ghi lại), có thể rơi vào hai tháng, nên mỗi thay đổi giữ khoá của cả tháng này lẫn tháng của 3 ngày trước.
 */
export function rateItems(events: RateEvent[], nowMs: number): { keys: string[]; change: RateChange }[] {
  return events
    .filter((e) => Date.parse(e.at) > nowMs - RATE_WINDOW_MS)
    .flatMap((e) => {
      const before = new Date(Date.parse(e.at) - RATE_WINDOW_MS).toISOString();
      return e.changes.map((c) => ({ keys: [...new Set([e.at, before].map((at) => `rate:${changeKey(c, at)}`))], change: c }));
    });
}

export function rateMessage(changes: RateChange[]): string {
  const banks = [...new Set(changes.map((c) => c.bank))];
  const lines = banks.slice(0, MAX_BANKS_SHOWN).map((b) => {
    const terms = changes.filter((c) => c.bank === b).map((c) => `${parseInt(c.term, 10)} tháng ${num(c.from)}% → ${num(c.to)}% ${c.to > c.from ? '▲' : '▼'}`);
    return `<b>${b}</b> ${terms.join(' · ')}`;
  });
  if (banks.length > MAX_BANKS_SHOWN) lines.push(`và ${banks.length - MAX_BANKS_SHOWN} ngân hàng khác`);
  return [`🏦 <b>${summarizeChanges(changes)}</b>`, ...lines].join('\n');
}

export type Command = 'scan' | 'held' | 'surge' | 'help';

/** Nhận cả lệnh (/loc), nút bấm và chữ gõ tay có hoặc không dấu */
export function parseCommand(text: string): Command {
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  if (/\b(vol|novol)\b/.test(t)) return 'surge';
  if (/\b(loc|minervini)\b/.test(t)) return 'scan';
  if (/\b(giu|cam|danh muc)\b/.test(t)) return 'held';
  return 'help';
}
