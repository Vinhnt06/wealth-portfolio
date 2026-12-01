/**
 * Phát hiện thay đổi lãi suất huy động tại quầy của từng ngân hàng (kỳ hạn 1, 3, 6, 12 tháng).
 * Nguồn: bảng CafeF, chỉ nhận khi số 12 tháng của Vietcombank khớp công bố chính thức (như depositRates.ts).
 * Dùng chung cho scripts/cron_deposit_rates.mjs (ghi mốc vào data/depositRates.json) và API (so ngay khi có người xem).
 * Tệp này không import gì để Node chạy thẳng được.
 */

export const DEPOSIT_TERMS = ['1T', '3T', '6T', '12T'] as const;
export type DepositTerm = (typeof DEPOSIT_TERMS)[number];
export type DepositTable = Record<string, Partial<Record<DepositTerm, number>>>;

export interface RateChange {
  bank: string;
  term: DepositTerm;
  from: number;
  to: number;
}

export interface RateEvent {
  /** Thời điểm phát hiện (ISO) */
  at: string;
  changes: RateChange[];
}

export interface DepositHistory {
  source: string;
  /** Bắt đầu theo dõi từ */
  startedAt: string;
  /** Lần ghi gần nhất */
  recordedAt: string;
  current: DepositTable;
  events: RateEvent[];
}

const MIN_BANKS = 15;
const MAX_EVENTS = 120;
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)' };

/** Đọc bảng lãi suất nhúng trong trang CafeF; null nếu quá ít ngân hàng (trang đổi cấu trúc) */
export function parseCafefDeposits(html: string): DepositTable | null {
  const table: DepositTable = {};
  const re = /"name":"([^"]+)","symbol":"([^"]*)","icon":"[^"]*","interestRates":\[(.*?)\]\}/g;
  for (const m of html.matchAll(re)) {
    const rates: Partial<Record<DepositTerm, number>> = {};
    for (const term of DEPOSIT_TERMS) {
      const v = new RegExp(`"time":"${term}","deposit":\\d+,"value":([0-9.]+)`).exec(m[3]);
      const rate = v ? Number(v[1]) : NaN;
      if (rate > 0 && rate < 20) rates[term] = rate;
    }
    if (Object.keys(rates).length) table[m[2] || m[1]] = rates;
  }
  return Object.keys(table).length >= MIN_BANKS ? table : null;
}

/** Bảng CafeF hiện tại; null nếu lỗi hoặc lệch Vietcombank công bố chính thức quá 0,3 điểm (bảng cũ) */
export async function fetchDepositTable(): Promise<DepositTable | null> {
  try {
    const res = await fetch('https://cafef.vn/du-lieu/lai-suat-ngan-hang.chn', { headers: UA, cache: 'no-store', signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return null;
    const table = parseCafefDeposits(await res.text());
    if (!table) return null;
    const vcb = await fetchVcb12M();
    const cafefVcb = table.VCB?.['12T'];
    return vcb !== null && typeof cafefVcb === 'number' && Math.abs(cafefVcb - vcb) > 0.3 ? null : table;
  } catch {
    return null;
  }
}

async function fetchVcb12M(): Promise<number | null> {
  try {
    const res = await fetch('https://www.vietcombank.com.vn/vi-VN/api/interestrates?accountType=Personal', {
      headers: { ...UA, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    const row = (j?.Data || []).find((r: { tenor?: string; currencyCode?: string }) => r.tenor === '12-months' && r.currencyCode === 'VND');
    const value = row ? Number((row.rates * 100).toFixed(2)) : NaN;
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Chỉ so ngân hàng và kỳ hạn có số ở cả hai lần; thiếu số không coi là thay đổi */
export function diffDeposits(prev: DepositTable, next: DepositTable): RateChange[] {
  const out: RateChange[] = [];
  for (const bank of Object.keys(next).sort()) {
    for (const term of DEPOSIT_TERMS) {
      const from = prev[bank]?.[term];
      const to = next[bank]?.[term];
      if (typeof from === 'number' && typeof to === 'number' && Math.abs(to - from) >= 0.005) out.push({ bank, term, from, to });
    }
  }
  return out;
}

/** Ghi bảng mới vào lịch sử; số đang thiếu ở bảng mới thì giữ số cũ để lần sau còn so được */
export function applySnapshot(history: DepositHistory, table: DepositTable, at: string): { history: DepositHistory; changes: RateChange[]; dirty: boolean } {
  const changes = diffDeposits(history.current, table);
  const current: DepositTable = { ...history.current };
  let added = false;
  for (const [bank, rates] of Object.entries(table)) {
    if (!current[bank] || Object.keys(rates).some((t) => current[bank][t as DepositTerm] === undefined)) added = true;
    current[bank] = { ...current[bank], ...rates };
  }
  const events = changes.length ? [...history.events, { at, changes }].slice(-MAX_EVENTS) : history.events;
  const dirty = changes.length > 0 || added;
  return { history: { ...history, recordedAt: dirty ? at : history.recordedAt, current, events }, changes, dirty };
}

/** Khoá nhận diện một thay đổi, để không báo lại khi bản xem ngay và bản đã ghi cùng nói về nó */
export const changeKey = (c: RateChange, at: string) => `${at.slice(0, 7)}|${c.bank}|${c.term}|${c.from}|${c.to}`;

export function medianOfTerm(table: DepositTable, term: DepositTerm): number | null {
  const values = Object.values(table)
    .map((r) => r[term])
    .filter((v): v is number => typeof v === 'number')
    .sort((a, b) => a - b);
  if (!values.length) return null;
  const m = Math.floor(values.length / 2);
  return Number((values.length % 2 ? values[m] : (values[m - 1] + values[m]) / 2).toFixed(2));
}

/** "3 ngân hàng giảm, 1 ngân hàng tăng lãi suất" */
export function summarizeChanges(changes: RateChange[]): string {
  const down = new Set(changes.filter((c) => c.to < c.from).map((c) => c.bank)).size;
  const up = new Set(changes.filter((c) => c.to > c.from).map((c) => c.bank)).size;
  const parts = [down ? `${down} ngân hàng giảm` : '', up ? `${up} ngân hàng tăng` : ''].filter(Boolean);
  return parts.length ? `${parts.join(', ')} lãi suất huy động` : '';
}
