/**
 * Sổ lệnh, khớp lệnh, khối lượng theo bước giá và trạng thái mã lấy từ DNSE (chỉ dùng ở máy chủ).
 * Đơn vị như utils/dnseStreamMap.ts: giá nghìn đồng, khối lượng theo đơn vị 10 cổ phiếu.
 */
import { dnseGet } from './dnseRest';
import { DNSE_VOLUME_UNIT, parseDnseTime } from './dnseStreamMap';

const vnd = (thousand: number | null | undefined) => Math.round(Number(thousand || 0) * 1000);
const shares = (units: number | null | undefined) => Math.round(Number(units || 0) * DNSE_VOLUME_UNIT);
export const vnDate = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

interface RawTrade {
  matchPrice: number;
  matchQtty: number;
  side?: string;
  totalVolumeTraded: number;
  highestPrice?: number;
  lowestPrice?: number;
  openPrice?: number;
  time: string;
}
interface RawLevel {
  price?: number;
  quantity?: number;
  qtty?: number;
}
interface RawSecdef {
  boardId: string;
  basicPrice?: number;
  ceilingPrice?: number;
  floorPrice?: number;
  securityStatus?: string;
  symbolAdminStatusCode?: string;
  symbolTradingMethodStatusCode?: string;
  symbolTradingSanctionStatusCode?: string;
  time?: string;
}

const latestTrade = async (symbol: string) =>
  (await dnseGet<{ trades?: RawTrade[] }>(`/price/${symbol}/trades/latest`, { boardId: 'G1' }))?.trades?.[0] ?? null;

/* ── Thông tin mã trong ngày (giá tham chiếu, trần, sàn, trạng thái) ── */
const SECDEF_TTL_MS = 30 * 60_000;
const secdefCache = new Map<string, { until: number; value: RawSecdef }>();

export async function dnseSecdef(symbol: string): Promise<RawSecdef | null> {
  const hit = secdefCache.get(symbol);
  if (hit && Date.now() < hit.until) return hit.value;
  const rows = await dnseGet<RawSecdef[]>(`/price/${symbol}/secdef`, { boardId: 'G1' });
  const value = Array.isArray(rows) ? rows.find((r) => r.boardId === 'G1') ?? null : null;
  if (value) secdefCache.set(symbol, { until: Date.now() + SECDEF_TTL_MS, value });
  return value;
}

/* ── Sổ lệnh ── */
export interface DnseDepth {
  bids: { price: number; volume: number }[];
  asks: { price: number; volume: number }[];
  price: number;
  open: number;
  high: number;
  low: number;
  totalVolume: number;
  eventTime?: number;
  /** Ngày của phiên mà số liệu thuộc về (YYYY-MM-DD) */
  sessionDate: string;
  /** Chỉ có khi thông tin mã đúng của phiên đó; tối hôm trước DNSE đã phát giá tham chiếu cho phiên sau */
  reference?: { referencePrice: number; ceilingPrice: number; floorPrice: number };
}

export async function dnseDepth(symbol: string): Promise<DnseDepth | null> {
  const [quotes, trade, secdef] = await Promise.all([
    dnseGet<{ quotes?: { bid?: RawLevel[]; offer?: RawLevel[]; time?: string }[] }>(`/price/${symbol}/quotes/latest`, { boardId: 'G1' }),
    latestTrade(symbol),
    dnseSecdef(symbol),
  ]);
  const quote = quotes?.quotes?.[0];
  if (!quote || !trade) return null;
  const levels = (rows: RawLevel[] | undefined) =>
    (rows ?? [])
      .map((r) => ({ price: vnd(r.price), volume: shares(r.quantity ?? r.qtty) }))
      .filter((r) => r.price > 0)
      .slice(0, 10);
  const eventTime = parseDnseTime(trade.time);
  const quoteTime = parseDnseTime(quote.time);
  const sessionDate = vnDate(Math.max(eventTime ?? 0, quoteTime ?? 0));
  const secdefTime = parseDnseTime(secdef?.time);
  // Thông tin mã dùng được khi phát trong cùng ngày và không sau lần khớp cuối (bản phát buổi tối là của phiên sau)
  const sameSession = Boolean(secdef && secdefTime && eventTime && vnDate(secdefTime) === vnDate(eventTime) && secdefTime <= eventTime);
  return {
    bids: levels(quote.bid),
    asks: levels(quote.offer),
    price: vnd(trade.matchPrice),
    open: vnd(trade.openPrice),
    high: vnd(trade.highestPrice),
    low: vnd(trade.lowestPrice),
    totalVolume: shares(trade.totalVolumeTraded),
    eventTime,
    sessionDate,
    reference:
      sameSession && secdef?.basicPrice
        ? { referencePrice: vnd(secdef.basicPrice), ceilingPrice: vnd(secdef.ceilingPrice), floorPrice: vnd(secdef.floorPrice) }
        : undefined,
  };
}

/* ── Toàn bộ lệnh khớp trong phiên ── */
export interface TapeTrade {
  /** Khối lượng luỹ kế sau lệnh này (cổ phiếu): tăng dần, dùng làm mã lệnh */
  seq: number;
  timeMs: number;
  /** nghìn đồng */
  price: number;
  volume: number;
  /** M = mua chủ động, B = bán chủ động, U = DNSE không xác định */
  type: 'M' | 'B' | 'U';
}
interface Tape {
  date: string;
  trades: Map<number, TapeTrade>;
  maxSeq: number;
  /** false = còn lệnh cũ chưa tải được */
  complete: boolean;
  fetchedAt: number;
}

const PAGE_SIZE = 1000;
const MAX_PAGES = 60;
const TAPE_TTL_MS = 1500;
const tapes = new Map<string, Tape>();
const loading = new Map<string, Promise<Tape | null>>();

async function loadTape(symbol: string): Promise<Tape | null> {
  const last = await latestTrade(symbol);
  const lastMs = parseDnseTime(last?.time);
  if (!last || !lastMs) return null;
  const date = vnDate(lastMs);
  let tape = tapes.get(symbol);
  if (!tape || tape.date !== date) tape = { date, trades: new Map(), maxSeq: 0, complete: false, fetchedAt: 0 };
  // Đã đủ đến lệnh mới nhất thì không tải lại
  const known = tape.complete ? tape.maxSeq : 0;
  if (shares(last.totalVolumeTraded) > known) {
    const from = Math.floor(Date.parse(`${date}T08:00:00+07:00`) / 1000);
    const to = Math.floor(Date.parse(`${date}T16:00:00+07:00`) / 1000);
    let token: string | undefined;
    let reachedKnown = false;
    let pages = 0;
    do {
      const page: { trades?: RawTrade[]; nextPageToken?: string } | null = await dnseGet(
        `/price/${symbol}/trades`,
        { boardId: 'G1', from, to, limit: PAGE_SIZE, order: 'DESC', ...(token ? { nextPageToken: token } : {}) },
        4000
      );
      if (!page?.trades) return tape.trades.size > 0 ? tape : null;
      for (const t of page.trades) {
        const seq = shares(t.totalVolumeTraded);
        if (known && seq <= known) {
          reachedKnown = true;
          break;
        }
        const timeMs = parseDnseTime(t.time);
        if (!timeMs) continue;
        tape.trades.set(seq, {
          seq,
          timeMs,
          price: Number(t.matchPrice),
          volume: shares(t.matchQtty),
          type: t.side === 'BUY' ? 'M' : t.side === 'SELL' ? 'B' : 'U',
        });
        if (seq > tape.maxSeq) tape.maxSeq = seq;
      }
      token = page.nextPageToken;
      pages++;
    } while (token && !reachedKnown && pages < MAX_PAGES);
    tape.complete = reachedKnown || !token;
  }
  tape.fetchedAt = Date.now();
  tapes.set(symbol, tape);
  return tape;
}

/** Lệnh khớp của phiên gần nhất, mới nhất đứng trước; null nếu DNSE không trả được */
export async function dnseTape(symbol: string): Promise<{ date: string; complete: boolean; trades: TapeTrade[] } | null> {
  let tape: Tape | null | undefined = tapes.get(symbol);
  if (!tape || Date.now() - tape.fetchedAt > TAPE_TTL_MS) {
    let job = loading.get(symbol);
    if (!job) {
      job = loadTape(symbol).finally(() => loading.delete(symbol));
      loading.set(symbol, job);
    }
    tape = await job;
  }
  if (!tape || tape.trades.size === 0) return null;
  return { date: tape.date, complete: tape.complete, trades: Array.from(tape.trades.values()).sort((a, b) => b.seq - a.seq) };
}

/* ── Khối lượng khớp theo bước giá ── */
export interface PriceStep {
  price: number;
  total: number;
  buy: number;
  sell: number;
}

export async function dnseVolumeProfile(symbol: string): Promise<{ date: string; steps: PriceStep[] } | null> {
  const lastMs = parseDnseTime((await latestTrade(symbol))?.time);
  if (!lastMs) return null;
  const date = vnDate(lastMs);
  const res = await dnseGet<{ volumeProfile?: { price: number; accumulatedVol: number; buyVol: number; sellVol: number }[] }>(
    `/price/${symbol}/trades/volume-profile`,
    { boardId: 'G1', time: date }
  );
  const steps = (res?.volumeProfile ?? [])
    .map((r) => ({ price: vnd(r.price), total: shares(r.accumulatedVol), buy: shares(r.buyVol), sell: shares(r.sellVol) }))
    .filter((r) => r.price > 0 && r.total > 0)
    .sort((a, b) => b.price - a.price);
  return steps.length ? { date, steps } : null;
}
