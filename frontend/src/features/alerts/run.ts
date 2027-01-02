/**
 * Một lượt kiểm tra và nhắn Telegram. Bộ hẹn giờ của Supabase gọi mỗi phút trong phiên, 15 phút một lần ngoài phiên.
 * Mỗi phần lỗi riêng thì các phần khác vẫn chạy; tin gửi hỏng được trả lại để lượt sau gửi tiếp.
 */
import { loadJournal } from '../journal/data/journalRepo';
import { buildLedger } from '../journal/utils/ledger';
import type { Position } from '../journal/utils/positions';
import { isScanStale, loadLatestScan, refreshScan } from '../market/utils/marketScan';
import { fetchLiveFromVietcap, loadBaselines, type RawLiveStock } from '../market/utils/liveBoard';
import { vnClock } from '../market/utils/sessionVolume';
import type { PlanData } from '../market/utils/deployPlan';
import type { RateEvent } from '../market/utils/depositChanges';
import { boardMap, findStarBuys, findSurges, liveToday, loadPositions } from './data';
import { MENU_KEYBOARD, surgeLine } from './menu';
import {
  CLOSE_MINUTE, dayMonth, eventItems, freshNews, heldItems, isClosedScan, isPlanKnown, MINERVINI_KEY, minerviniLines, money, pct, PLAN_LEVELS, planMessage, price, rateItems,
  rateMessage, starBuyMessage, tradeItems, vnDate,
  type AlertItem, type CompanyEvent, type NewsItem,
} from './rules';
import { claimKeys, linkChat, openSession, releaseKeys } from './store';
import { botId, esc, findFirstStart, hasTelegram, sendMessage, setupMenu } from './telegram';

const APP_URL = 'https://yourfin-vn.vercel.app';
const SESSION_END = 15 * 60 + 15;
/** Sau mốc này mới quét lại nếu chưa có bản chốt phiên; mỗi nửa giờ một lần, tối đa 4 lần */
const SCAN_MINUTE = 15 * 60 + 10;
const SCAN_TRIES = 4;
/** Kế hoạch giải ngân xét một lần mỗi phiên, sau khi có giá đóng cửa */
const PLAN_MINUTE = 16 * 60;
const MAX_SURGES_SHOWN = 6;
const MAX_NEWS_SHOWN = 5;

export type RunResult =
  | { status: 'unauthorized' | 'busy' | 'no-token' | 'waiting-for-start' | 'linked' }
  | { status: 'ok'; sent: number; errors: string[] };

async function vndirect<T>(path: string): Promise<T[]> {
  const res = await fetch(`https://api-finfo.vndirect.com.vn/v4/${path}`, {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`VNDIRECT ${path.split('?')[0]} HTTP ${res.status}`);
  return ((await res.json()) as { data?: T[] }).data ?? [];
}

async function ownApi<T>(path: string, timeoutMs: number): Promise<T> {
  const res = await fetch(`${APP_URL}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
  return (await res.json()) as T;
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
        '• Mã đang giữ bị SuperTrend báo BÁN khi đóng cửa',
        '• Có mã nổ vol và vượt đỉnh 20 phiên',
        '• Sau phiên: danh sách mã đạt đủ 8/8 tiêu chí Minervini, và mã nào trong đó vừa có MUA ★',
        '• Kế hoạch giải ngân đổi mức, hoặc ngân hàng đổi lãi suất huy động',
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
  const deliver = async (keys: string[], html: string, button?: { text: string; url: string }, keyboard?: object) => {
    try {
      await sendMessage(chatId, html, button, keyboard);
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

  await part('menu', async () => {
    const key = `menu:1:${botId()}`;
    if (!(await claimKeys(secret, [key])).length) return;
    try {
      await setupMenu(`${APP_URL}/api/telegram/webhook`, secret);
    } catch (e) {
      await releaseKeys(secret, [key]);
      throw e;
    }
    await deliver([key], '📋 <b>Đã bật menu</b>\nBấm nút bên dưới hoặc gõ: <b>lọc</b>, <b>giữ</b>, <b>nổ vol</b>.', undefined, MENU_KEYBOARD);
  });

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
      const { positions, lives, averages } = await loadPositions(ledger.open, from, plans, moves, nowMs);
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

        const closed = minutes >= CLOSE_MINUTE && [...board.values()].some((s) => liveToday(s, today));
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
      const hits = (await findSurges(baselines, board, held, nowMs)).map((h) => ({ ...h, keys: [`surge:${h.base.symbol}:${today}`] }));
      const fresh = new Set(await claimKeys(secret, hits.flatMap((h) => h.keys)));
      const news = hits.filter((h) => fresh.has(h.keys[0]));
      if (!news.length) return;
      const stage2 = new Set(loadLatestScan()?.data.filter((r) => r.isStage2).map((r) => r.symbol));
      const lines = news.slice(0, MAX_SURGES_SHOWN).map((h) => surgeLine(h, stage2));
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

  // Phút 30 để không trùng lượt với kế hoạch giải ngân, cả hai đều có thể chờ lâu
  if (minutes % 60 === 30) {
    await part('lãi suất huy động', async () => {
      const { events } = await ownApi<{ events: RateEvent[] }>('/api/macro/deposit-changes', 25_000);
      const items = rateItems(events ?? [], nowMs);
      const fresh = new Set(await claimKeys(secret, items.flatMap((i) => i.keys)));
      // Có một khoá đã giữ từ trước nghĩa là thay đổi này báo rồi
      const news = items.filter((i) => i.keys.every((k) => fresh.has(k)));
      if (news.length) await deliver(news.flatMap((i) => i.keys), rateMessage(news.map((i) => i.change)), { text: 'Mở trang vĩ mô', url: `${APP_URL}/dashboard` });
    });
  }

  if (isWeekday && minutes >= PLAN_MINUTE && minutes % 15 === 0) {
    await part('kế hoạch giải ngân', async () => {
      const checked = `plancheck:${today}`;
      if (!(await claimKeys(secret, [checked])).length) return;
      let plan: PlanData['plan'];
      try {
        plan = (await ownApi<{ data: PlanData }>('/api/macro/plan', 40_000)).data.plan;
        if (!isPlanKnown(plan)) throw new Error('thiếu số liệu');
      } catch (e) {
        await releaseKeys(secret, [checked]);
        throw e;
      }
      // Chỉ khoá của mức hiện tại được giữ: giữ được khoá mới nghĩa là mức đã đổi, và khoá nào còn bị giữ là mức cũ
      const key = (level: number) => `plan:${level}`;
      const others = PLAN_LEVELS.filter((l) => l !== plan.openPct);
      if (!(await claimKeys(secret, [key(plan.openPct)])).length) return;
      const free = await claimKeys(secret, others.map(key));
      const prev = others.find((l) => !free.includes(key(l))) ?? null;
      await releaseKeys(secret, others.map(key));
      const before = errors.length;
      await deliver([key(plan.openPct), checked], planMessage(plan, prev), { text: 'Mở kế hoạch', url: `${APP_URL}/dashboard` });
      if (errors.length > before && prev !== null) await claimKeys(secret, [key(prev)]);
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

  if (minutes % 15 === 0 || minutes === SCAN_MINUTE) {
    await part('điểm mua ★', async () => {
      const scan = loadLatestScan();
      if (!scan || !isClosedScan(scan.dataDate, scan.scannedAt) || scan.dataDate < vnDate(nowMs - 4 * 86400_000)) return;
      const day = scan.dataDate;
      const key = `star:${day}`;
      if (!(await claimKeys(secret, [key])).length) return;
      let buys;
      try {
        buys = await findStarBuys(scan.data.filter((r) => r.isStage2), day, nowMs);
      } catch (e) {
        await releaseKeys(secret, [key]);
        throw e;
      }
      if (!buys.length) return;
      await deliver([key], starBuyMessage(buys, day, held), buys.length === 1 ? chartButton(buys[0].row.symbol) : { text: 'Mở bộ lọc', url: `${APP_URL}/market?tab=screener` });
    });
  }

  if (errors.length) console.warn('[báo Telegram]', errors.join(' | '));
  return { status: 'ok', sent, errors };
}
