/** Trả lời khi người dùng bấm nút hoặc gõ trong khung chat. Chỉ đọc, không đụng tới khoá tin đã gửi. */
import { loadJournal } from '../journal/data/journalRepo';
import { buildLedger } from '../journal/utils/ledger';
import { fetchLiveFromVietcap, loadBaselines } from '../market/utils/liveBoard';
import { loadLatestScan } from '../market/utils/marketScan';
import { vnClock } from '../market/utils/sessionVolume';
import { boardMap, findSurges, liveToday, loadPositions, type Surge } from './data';
import { dayMonth, isClosedScan, minerviniLines, money, parseCommand, pct, price, vnDate, SURGE } from './rules';
import { esc, sendMessage } from './telegram';

export const MENU_KEYBOARD = {
  keyboard: [[{ text: '✅ Lọc Minervini' }, { text: '💼 Mã đang giữ' }], [{ text: '🚀 Nổ vol' }]],
  resize_keyboard: true,
  is_persistent: true,
};

const MAX_SURGES = 10;

export const surgeLine = ({ base, live, ratio }: Surge, stage2: Set<string>) =>
  `<b>${esc(base.symbol)}</b> ${price(live.price)} (${pct(live.changePct)}) · vol gấp ${ratio.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} lần · ${esc(base.sector)}${stage2.has(base.symbol) ? ' · ✅ Minervini 8/8' : ''}`;

const qualifiedRows = () => loadLatestScan()?.data.filter((r) => r.isStage2) ?? [];

async function heldSymbols(nowMs: number) {
  const journal = await loadJournal();
  const open = buildLedger(journal.trades, vnDate(nowMs)).open;
  return { ...journal, open };
}

async function scanReply(nowMs: number) {
  const scan = loadLatestScan();
  if (!scan?.dataDate) return 'Chưa có bản quét nào.';
  const rows = qualifiedRows();
  const { open } = await heldSymbols(nowMs);
  const during = isClosedScan(scan.dataDate, scan.scannedAt) ? '' : ' (trong phiên)';
  return [
    `✅ <b>Đạt chuẩn Minervini 8/8 · ${dayMonth(scan.dataDate)}${during}</b> (${rows.length} mã)`,
    ...minerviniLines(rows, new Set(), open.map((c) => c.symbol)),
  ].join('\n');
}

async function heldReply(nowMs: number) {
  const { open, plans, moves } = await heldSymbols(nowMs);
  if (!open.length) return 'Nhật ký chưa có mã nào đang giữ.';
  const board = boardMap(await fetchLiveFromVietcap(open.map((c) => c.symbol)));
  const { positions } = await loadPositions(open, board, plans, moves, nowMs);
  const blocks = positions.map((p) => {
    if (!p.hasPrice) return `<b>${esc(p.symbol)}</b> · chưa lấy được giá`;
    const day = p.dayChangePct === null ? '' : ` (${pct(p.dayChangePct)})`;
    const plan = [p.stopLoss ? `cắt lỗ ${price(p.stopLoss)}` : 'chưa đặt cắt lỗ', p.target ? `mục tiêu ${price(p.target)}` : ''].filter(Boolean).join(' · ');
    return [
      `<b>${esc(p.symbol)}</b> ${price(p.price)}${day} · ${esc(p.signal.headline)}`,
      `${price(p.cycle.qtyOpen)} CP · ${p.unrealized >= 0 ? 'lãi' : 'lỗ'} ${pct(p.unrealizedPct)} (${money(p.unrealized)})`,
      plan,
    ].join('\n');
  });
  return ['💼 <b>Mã đang giữ</b>', ...blocks].join('\n\n');
}

async function surgeReply(nowMs: number) {
  const { minutes, isWeekday } = vnClock(nowMs);
  if (!isWeekday) return 'Hôm nay thị trường nghỉ.';
  if (minutes < SURGE.fromMinute) return 'Chưa đủ dữ liệu, bạn hỏi lại sau 9:30.';
  const baselines = loadBaselines();
  const board = boardMap(await fetchLiveFromVietcap([...baselines.keys()]));
  if (!board.size) return 'Chưa lấy được bảng giá, bạn thử lại sau.';
  if (![...board.values()].some((s) => liveToday(s, vnDate(nowMs)))) return 'Hôm nay thị trường chưa có giao dịch.';
  const hits = await findSurges(baselines, board, [], nowMs);
  if (!hits.length) return 'Chưa có mã nào nổ vol và vượt đỉnh 20 phiên.';
  const stage2 = new Set(qualifiedRows().map((r) => r.symbol));
  const lines = hits.slice(0, MAX_SURGES).map((h) => surgeLine(h, stage2));
  if (hits.length > MAX_SURGES) lines.push(`và ${hits.length - MAX_SURGES} mã khác`);
  return ['🚀 <b>Nổ vol, vượt đỉnh 20 phiên</b>', ...lines].join('\n');
}

const HELP = '📋 Bấm nút bên dưới hoặc gõ: <b>lọc</b>, <b>giữ</b>, <b>nổ vol</b>.';

export async function answer(chatId: number, text: string, nowMs = Date.now()) {
  const job = { scan: scanReply, held: heldReply, surge: surgeReply, help: async () => HELP }[parseCommand(text)];
  let html: string;
  try {
    html = await job(nowMs);
  } catch (e) {
    console.error('[menu Telegram]', (e as Error).message);
    html = 'Chưa lấy được số liệu, bạn thử lại sau ít phút.';
  }
  await sendMessage(chatId, html, undefined, MENU_KEYBOARD);
}
