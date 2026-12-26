/**
 * Một lượt kiểm tra và nhắn Telegram. Bộ hẹn giờ của Supabase gọi mỗi phút trong phiên, 15 phút một lần ngoài phiên.
 * Mỗi phần lỗi riêng thì các phần khác vẫn chạy; tin gửi hỏng được trả lại để lượt sau gửi tiếp.
 */
import { loadJournal } from '../journal/data/journalRepo';
import type { Candle } from '../journal/hooks/useMarketData';
import { buildLedger } from '../journal/utils/ledger';
import { buildPositions, type Position } from '../journal/utils/positions';
import { isScanStale, loadLatestScan, refreshScan } from '../market/utils/marketScan';
import { fetchLiveFromVietcap, loadBaselines, type RawLiveStock, type StockBaseline } from '../market/utils/liveBoard';
import { fetchOhlc } from '../market/utils/ohlcSource';
import { vnClock } from '../market/utils/sessionVolume';
import {
  dayMonth, eventItems, freshNews, heldItems, isClosedScan, isMarketSurge, MINERVINI_KEY, minerviniLines, money, pct, price, surgeRatio, tradeItems, vnDate,
  type AlertItem, type CompanyEvent, type Live, type NewsItem,
} from './rules';
import { claimKeys, linkChat, openSession, releaseKeys } from './store';
import { esc, findFirstStart, hasTelegram, sendMessage } from './telegram';

const APP_URL = 'https://yourfin-vn.vercel.app';
const CANDLE_DAYS = 800;
const CANDLE_TTL_MS = 10 * 60_000;
const RECAP_MINUTE = 15 * 60 + 5;
const SESSION_END = 15 * 60 + 15;
/** Sau mốc này mới quét lại nếu chưa có bản chốt phiên; mỗi nửa giờ một lần, tối đa 4 lần */
const SCAN_MINUTE = 15 * 60 + 10;
const SCAN_TRIES = 4;
const MAX_SURGES_SHOWN = 6;
const MAX_NEWS_SHOWN = 5;

export type RunResult =
  | { status: 'unauthorized' | 'busy' | 'no-token' | 'waiting-for-start' | 'linked' }
  | { status: 'ok'; sent: number; errors: string[] };

type DailyBar = Candle & { volume: number };
const candleCache = new Map<string, { at: number; bars: DailyBar[] }>();

async function dailyBars(symbol: string, nowMs: number): Promise<DailyBar[]> {
  const hit = candleCache.get(symbol);
  if (hit && nowMs - hit.at < CANDLE_TTL_MS) return hit.bars;
  const to = Math.floor(nowMs / 1000);
  const d = await fetchOhlc({ kind: 'stock', symbol, from: to - CANDLE_DAYS * 86400, to, resolution: '1D' });
  if (!d?.t.length) return hit?.bars ?? [];
  const bars = d.t.map((t, i) => {
    const date = vnDate(t * 1000);
    return { date, time: date, open: d.o[i], high: d.h[i], low: d.l[i], close: d.c[i], volume: d.v[i] || 0 };
  });
  candleCache.set(symbol, { at: nowMs, bars });
  return bars;
}

/** Chỉ nhận mã đã khớp lệnh trong chính phiên hôm nay: ngày nghỉ lễ và đầu phiên, bảng giá còn giữ số của phiên trước */
function liveToday(s: RawLiveStock | undefined, today: string): Live | null {
  if (!s || s.liveVol <= 0 || !s.eventAt || vnDate(s.eventAt) !== today) return null;
  const k = (v?: number) => (v && v > 0 ? v : s.livePrice) / 1000;
  return { price: s.livePrice / 1000, open: k(s.open), high: k(s.high), low: k(s.low), volume: s.liveVol, changePct: s.changePct };
}

function withLive(bars: DailyBar[], live: Live, today: string): DailyBar[] {
  const past = bars.filter((b) => b.date < today);
  return [...past, { date: today, time: today, open: live.open, high: Math.max(live.high, live.price), low: Math.min(live.low, live.price), close: live.price, volume: live.volume }];
}

const average20 = (bars: DailyBar[], today: string) => {
  const v = bars.filter((b) => b.date < today).slice(-20).map((b) => b.volume);
  return v.length === 20 ? v.reduce((a, b) => a + b, 0) / 20 : 0;
};

const boardMap = (list: RawLiveStock[] | null) => new Map((list ?? []).map((s) => [s.symbol, s]));

async function vndirect<T>(path: string): Promise<T[]> {
  const res = await fetch(`https://api-finfo.vndirect.com.vn/v4/${path}`, {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`VNDIRECT ${path.split('?')[0]} HTTP ${res.status}`);
  return ((await res.json()) as { data?: T[] }).data ?? [];
}

const fetchEvents = (symbols: string[], today: string) =>
  vndirect<CompanyEvent>(`events?q=code:${symbols.join(',')}~locale:VN~effectiveDate:gte:${today}&size=200&sort=effectiveDate:asc`);

async function fetchNews(symbol: string, since: string): Promise<NewsItem[]> {
  const rows = await vndirect<{ newsTitle: string; newsDate: string; newsTime: string; newsUrl?: string; dstockUrl?: string }>(
    `news?q=tagCodes:${symbol}~locale:VN~newsDate:gte:${since}&size=20&sort=newsDate:desc~newsTime:desc&fields=newsTitle,newsDate,newsTime,newsUrl,dstockUrl`
  );
  return rows.map((r) => ({ symbol, title: r.newsTitle, date: r.newsDate, time: r.newsTime, url: r.dstockUrl || r.newsUrl || '' }));
}

const chartButton = (symbol: string) => ({ text: `Mở biểu đồ ${symbol}`, url: `${APP_URL}/market?symbol=${symbol}` });

function symbolMessage(symbol: string, items: AlertItem[], position?: Position): string {
  const [first, ...rest] = items;
  const out = [`${first.icon} <b>${esc(symbol)} · ${esc(first.title)}</b>`];
  if (position) {
    const day = position.dayChangePct === null ? '' : ` (${pct(position.dayChangePct)})`;
    out.push(`Giá ${price(position.price)}${day} · đang ${position.unrealized >= 0 ? 'lãi' : 'lỗ'} ${pct(position.unrealizedPct)} (${money(position.unrealized)})`);
  }
  out.push(...first.lines.map((l) => `• ${esc(l)}`));
  for (const i of rest) out.push('', `${i.icon} <b>${esc(i.title)}</b>`, ...i.lines.map((l) => `• ${esc(l)}`));
  return out.join('\n');
}

export async function runAlerts(secret: string, nowMs = Date.now()): Promise<RunResult> {
  const session = await openSession(secret);
  if (!session) return { status: 'unauthorized' };
  if (session.busy) return { status: 'busy' };
  if (!hasTelegram()) return { status: 'no-token' };

  const today = vnDate(nowMs);
  const { minutes, isWeekday } = vnClock(nowMs);

  if (!session.chatId || !session.linkedAt) {
    const chat = await findFirstStart();
    if (!chat || !(await linkChat(secret, chat.id, chat.name))) return { status: 'waiting-for-start' };
    const { trades } = await loadJournal();
    const held = buildLedger(trades, today).open.map((c) => c.symbol);
    await sendMessage(
      chat.id,
      [
        '✅ <b>Đã nối YourFin</b>',
        held.length ? `Đang theo dõi mã bạn giữ: <b>${esc(held.join(', '))}</b>` : 'Nhật ký chưa có mã nào đang giữ.',
        '',
        'Tôi sẽ nhắn khi:',
        '• Bạn ghi lệnh mới vào nhật ký',
        '• Mã đang giữ chạm cắt lỗ, mục tiêu, nổ vol, chạy mạnh hoặc có sự kiện, tin mới',
        '• Có mã nổ vol và vượt đỉnh 20 phiên',
        '• Sau phiên: danh sách mã đạt đủ 8/8 tiêu chí Minervini',
      ].join('\n')
    );
    return { status: 'linked' };
  }

  const { chatId, linkedAt } = session;
  const errors: string[] = [];
  let sent = 0;

  const part = async (name: string, job: () => Promise<void>) => {
    try {
      await job();
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
    }
  };
  /** Gửi một tin; hỏng thì trả các khoá lại và vẫn gửi tiếp các tin sau, vì chúng cũng đã giữ chỗ */
  const deliver = async (keys: string[], html: string, button?: { text: string; url: string }) => {
    try {
      await sendMessage(chatId, html, button);
      sent++;
    } catch (e) {
      errors.push((e as Error).message);
      await releaseKeys(secret, keys);
    }
  };
  /** Giữ chỗ rồi chỉ trả về những tin có khoá mới */
  const claim = async (items: AlertItem[]) => {
    const fresh = new Set(await claimKeys(secret, items.flatMap((i) => i.keys)));
    return items.filter((i) => i.keys.some((k) => fresh.has(k)));
  };

  const { trades, plans, moves } = await loadJournal();
  const ledger = buildLedger(trades, today);
  const held = ledger.open.map((c) => c.symbol);

  await part('lệnh mới', async () => {
    const pnl = new Map(ledger.cycles.flatMap((c) => c.sells.map((s) => [s.tradeId, s] as const)));
    for (const item of await claim(tradeItems(trades, pnl, linkedAt, nowMs))) {
      await deliver(item.keys, symbolMessage(item.symbol, [item]), chartButton(item.symbol));
    }
  });

  if (isWeekday && minutes >= 9 * 60 && minutes < SESSION_END) {
    const baselines = loadBaselines();
    const board = boardMap(await fetchLiveFromVietcap([...new Set([...baselines.keys(), ...held])]));
    if (board.size === 0) errors.push('bảng giá: không lấy được');

    const positionsFrom = async (from: Map<string, RawLiveStock>) => {
      const lives = new Map<string, Live>();
      const prices: Record<string, DailyBar[]> = {};
      const averages = new Map<string, number>();
      await Promise.all(
        held.map(async (s) => {
          const bars = await dailyBars(s, nowMs);
          const live = liveToday(from.get(s), today);
          if (live) lives.set(s, live);
          averages.set(s, average20(bars, today));
          prices[s] = live ? withLive(bars, live, today) : bars;
        })
      );
      const positions = buildPositions(ledger.open, { prices, vni: [], meta: {}, market: null, loading: false }, plans, moves, 0);
      const items = positions.flatMap((p) => {
        const live = lives.get(p.symbol);
        return live ? heldItems(p, live, averages.get(p.symbol) ?? 0, nowMs) : [];
      });
      return { positions, items };
    };

    if (held.length && board.size) {
      await part('mã đang giữ', async () => {
        const first = await positionsFrom(board);
        const claimed = await claim(first.items);
        if (claimed.length) {
          // Nguồn giá thỉnh thoảng trả một bản cũ: đọc lại lần nữa, hai lần cùng kết luận mới nhắn
          await new Promise((r) => setTimeout(r, 1500));
          const second = await positionsFrom(boardMap(await fetchLiveFromVietcap(held)));
          const still = new Set(second.items.flatMap((i) => i.keys));
          const dropped = claimed.filter((i) => !still.has(i.keys[0]));
          if (dropped.length) await releaseKeys(secret, dropped.flatMap((i) => i.keys));
          for (const p of second.positions) {
            const items = claimed.filter((i) => i.symbol === p.symbol && still.has(i.keys[0]));
            if (items.length) await deliver(items.flatMap((i) => i.keys), symbolMessage(p.symbol, items, p), chartButton(p.symbol));
          }
        }

        const closed = minutes >= RECAP_MINUTE && [...board.values()].some((s) => liveToday(s, today));
        if (closed) {
          const key = `recap:${today}`;
          if ((await claimKeys(secret, [key])).length) {
            const lines = first.positions.map(
              (p) => `<b>${esc(p.symbol)}</b> ${price(p.price)}${p.dayChangePct === null ? '' : ` (${pct(p.dayChangePct)})`} · ${p.unrealized >= 0 ? 'lãi' : 'lỗ'} ${pct(p.unrealizedPct)} · ${esc(p.signal.headline)}`
            );
            await deliver([key], [`📋 <b>Chốt phiên ${dayMonth(today)}</b>`, ...lines].join('\n'), { text: 'Mở nhật ký', url: `${APP_URL}/journal` });
          }
        }
      });
    }

    await part('nổ vol thị trường', async () => {
      const hits: { base: StockBaseline; live: Live; ratio: number; keys: string[] }[] = [];
      for (const [symbol, base] of baselines) {
        const live = held.includes(symbol) ? null : liveToday(board.get(symbol), today);
        const ratio = live && surgeRatio(live.volume, base.avgVol20, nowMs);
        if (!live || !ratio || !isMarketSurge(ratio, live.changePct, base.avgVol20)) continue;
        const past = (await dailyBars(symbol, nowMs)).filter((b) => b.date < today).slice(-20);
        if (past.length === 20 && live.price > Math.max(...past.map((b) => b.high))) hits.push({ base, live, ratio, keys: [`surge:${symbol}:${today}`] });
      }
      const fresh = new Set(await claimKeys(secret, hits.flatMap((h) => h.keys)));
      const news = hits.filter((h) => fresh.has(h.keys[0])).sort((a, b) => b.ratio - a.ratio);
      if (!news.length) return;
      const stage2 = new Set(loadLatestScan()?.data.filter((r) => r.isStage2).map((r) => r.symbol));
      const lines = news.slice(0, MAX_SURGES_SHOWN).map(
        ({ base, live, ratio }) =>
          `<b>${esc(base.symbol)}</b> ${price(live.price)} (${pct(live.changePct)}) · vol gấp ${ratio.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} lần · ${esc(base.sector)}${stage2.has(base.symbol) ? ' · ✅ Minervini 8/8' : ''}`
      );
      if (news.length > MAX_SURGES_SHOWN) lines.push(`và ${news.length - MAX_SURGES_SHOWN} mã khác: ${esc(news.slice(MAX_SURGES_SHOWN).map((h) => h.base.symbol).join(', '))}`);
      await deliver(
        news.flatMap((h) => h.keys),
        ['🚀 <b>Nổ vol, vượt đỉnh 20 phiên</b>', ...lines].join('\n'),
        news.length === 1 ? chartButton(news[0].base.symbol) : { text: 'Mở Radar nổ vol', url: `${APP_URL}/market?tab=radar` }
      );
    });
  }

  if (held.length && minutes % 15 === 0) {
    await part('sự kiện', async () => {
      const items = await claim(eventItems(await fetchEvents(held, today), nowMs));
      for (const symbol of held) {
        const mine = items.filter((i) => i.symbol === symbol);
        if (mine.length) await deliver(mine.flatMap((i) => i.keys), symbolMessage(symbol, mine), chartButton(symbol));
      }
    });
    await part('tin tức', async () => {
      for (const symbol of held) {
        const fresh = freshNews(await fetchNews(symbol, vnDate(nowMs - 2 * 86400_000)), linkedAt, nowMs);
        const keys = await claimKeys(secret, fresh.map((n) => n.key));
        const news = fresh.filter((n) => keys.includes(n.key));
        if (!news.length) continue;
        const lines = news.slice(0, MAX_NEWS_SHOWN).map((n) => (n.url.startsWith('https://') ? `• <a href="${esc(n.url)}">${esc(n.title)}</a>` : `• ${esc(n.title)}`));
        await deliver(keys, [`📰 <b>${esc(symbol)} có tin mới</b>`, ...lines].join('\n'));
      }
    });
  }

  // Đặt cuối vì có thể phải quét lại cả thị trường (hàng chục giây)
  if (minutes % 15 === 0 || minutes === SCAN_MINUTE) {
    await part('Minervini', async () => {
      let scan = loadLatestScan();
      if (isWeekday && minutes >= SCAN_MINUTE && isScanStale(scan, nowMs)) {
        const attempt = Math.floor((minutes - SCAN_MINUTE) / 30);
        if (attempt < SCAN_TRIES && (await claimKeys(secret, [`mmscan:${today}:${attempt}`])).length) scan = (await refreshScan()) ?? scan;
      }
      if (!scan || !isClosedScan(scan.dataDate, scan.scannedAt)) return;
      const dayKey = `mm:${scan.dataDate}`;
      if (!(await claimKeys(secret, [dayKey])).length) return;
      // Trả khoá của mã đã rời danh sách để lần vào lại vẫn được đánh dấu là mới
      const qualified = scan.data.filter((r) => r.isStage2);
      const out = scan.data.filter((r) => !r.isStage2).map((r) => MINERVINI_KEY(r.symbol));
      if (out.length) await releaseKeys(secret, out);
      const fresh = await claimKeys(secret, qualified.map((r) => MINERVINI_KEY(r.symbol)));
      const added = new Set(qualified.filter((r) => fresh.includes(MINERVINI_KEY(r.symbol))).map((r) => r.symbol));
      await deliver(
        [dayKey, ...fresh],
        [`✅ <b>Đạt chuẩn Minervini 8/8 · ${dayMonth(scan.dataDate)}</b> (${qualified.length} mã)`, ...minerviniLines(qualified, added, held)].join('\n'),
        { text: 'Mở bộ lọc', url: `${APP_URL}/market?tab=screener` }
      );
    });
  }

  if (errors.length) console.warn('[báo Telegram]', errors.join(' | '));
  return { status: 'ok', sent, errors };
}
