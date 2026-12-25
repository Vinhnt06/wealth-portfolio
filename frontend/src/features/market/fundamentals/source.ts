/**
 * Lấy báo cáo tài chính và tỷ số từ VNDIRECT. Chỉ dùng phía server và trong scripts/cron_sync_fundamentals.mjs.
 * Nguồn cho lọc theo mã, kỳ và chỉ tiêu nên cả thị trường chỉ tốn vài chục yêu cầu.
 */
import { EXTRA_GROUPS, type IndustryTree } from './industries';
import { BANK_RATIO_CODES, bankRatios, latestTtm, quarterHistory, STATEMENT_QUERIES, toCompact, toPeriods, type StatementRow } from './statements';
import type { CompactCompany, CompanyRecord, Num } from './types';

const BASE = 'https://api-finfo.vndirect.com.vn/v4/';
const ROW_FIELDS = '&fields=code,itemCode,modelType,fiscalDate,numericValue';

export async function vndirect<T>(path: string, timeoutMs = 12_000): Promise<T[]> {
  const res = await fetch(BASE + path, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`VNDIRECT trả mã ${res.status}`);
  const json = (await res.json()) as { data?: T[] };
  return json.data ?? [];
}

/** Nguồn thường trả trong 1 giây, thỉnh thoảng một yêu cầu bị treo: bỏ sớm và gọi lại một lần */
const patient = <T>(path: string) => vndirect<T>(path, 5_000).catch(() => vndirect<T>(path, 9_000));

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const daysAgo = (n: number, now = new Date()) => iso(new Date(now.getTime() - n * 86_400_000));

interface RatioRow {
  code?: string;
  ratioCode: string;
  value: number | null;
  reportDate: string;
}

export interface PriceHistoryPoint {
  /** YYYY-MM-DD, phiên cuối cùng có số liệu trong tháng */
  d: string;
  pe: Num;
  pb: Num;
}
export interface CompanyDetail {
  record: CompanyRecord;
  /** Đồng; đã điều chỉnh theo cổ tức, chia tách */
  high52: Num;
  low52: Num;
  /** Bình quân 20 phiên, cổ phiếu */
  volume20: Num;
  /** P/E, P/B cuối mỗi tháng trong 5 năm, cũ → mới */
  history: PriceHistoryPoint[];
  /** Có báo cáo nhưng tỷ số hoặc lịch sử chưa lấy được */
  partial: boolean;
}

const COMPANY_RATIOS = ['OUTSTANDING_SHARES', 'FOREIGN_OWNERSHIP', 'STATE_OWNERSHIP', 'PRICE_HIGHEST_CR_52W', 'PRICE_LOWEST_CR_52W', 'NMVOLUME_AVG_CR_20D', ...BANK_RATIO_CODES];

function monthly(rows: RatioRow[]): PriceHistoryPoint[] {
  const out = new Map<string, PriceHistoryPoint>();
  for (const r of rows) {
    const month = r.reportDate.slice(0, 7);
    const point = out.get(month) ?? { d: r.reportDate, pe: null, pb: null };
    const v = r.value !== null && r.value > 0 ? Number(r.value.toFixed(2)) : null;
    if (r.ratioCode === 'PRICE_TO_EARNINGS') point.pe = v;
    else point.pb = v;
    point.d = r.reportDate;
    out.set(month, point);
  }
  return [...out.values()];
}

/** Hồ sơ đầy đủ của một mã. Thiếu báo cáo → null; tỷ số và lịch sử lỗi thì vẫn trả phần báo cáo */
export async function fetchCompany(symbol: string, name: string, now = new Date()): Promise<CompanyDetail | null> {
  const q = STATEMENT_QUERIES;
  const statements = (type: 'QUARTER' | 'ANNUAL', from: string) =>
    Promise.all(q.map((part) => patient<StatementRow>(`financial_statements?q=code:${symbol}~${part}~reportType:${type}~fiscalDate:gte:${from}&size=3000${ROW_FIELDS}`))).then((x) => x.flat());
  const [quarterRows, yearRows, ratios, historyRows] = await Promise.all([
    statements('QUARTER', `${now.getUTCFullYear() - 6}-01-01`),
    statements('ANNUAL', `${now.getUTCFullYear() - 8}-01-01`),
    patient<RatioRow>(`ratios/latest?filter=ratioCode:${COMPANY_RATIOS.join(',')}&where=code:${symbol}&order=reportDate&fields=ratioCode,value,reportDate`).catch(() => null),
    patient<RatioRow>(`ratios?q=code:${symbol}~ratioCode:PRICE_TO_EARNINGS,PRICE_TO_BOOK~reportDate:gte:${daysAgo(5 * 365, now)}&sort=reportDate:asc&size=3000&fields=ratioCode,reportDate,value`).catch(() => null),
  ]);
  const quarters = toPeriods(quarterRows, false);
  const years = toPeriods(yearRows, true);
  if (!quarters.periods.length && !years.periods.length) return null;

  const value: Record<string, number | undefined> = {};
  for (const r of ratios ?? []) if (r.value !== null) value[r.ratioCode] = r.value;
  const share = (code: string): Num => (value[code] === undefined ? null : Number((value[code] * 100).toFixed(2)));
  const kind = quarters.periods.length ? quarters.kind : years.kind;
  const record: CompanyRecord = {
    symbol,
    name,
    kind,
    shares: value.OUTSTANDING_SHARES ? value.OUTSTANDING_SHARES / 1e6 : null,
    years: years.periods,
    quarters: quarters.periods,
    bank: null,
    foreignPct: share('FOREIGN_OWNERSHIP'),
    statePct: share('STATE_OWNERSHIP'),
  };
  if (kind === 'NH') record.bank = bankRatios(value, latestTtm(record)?.ttm ?? null);
  return { record, high52: value.PRICE_HIGHEST_CR_52W ?? null, low52: value.PRICE_LOWEST_CR_52W ?? null, volume20: value.NMVOLUME_AVG_CR_20D ?? null, history: monthly(historyRows ?? []), partial: ratios === null || historyRows === null };
}

/** Giá đóng cửa gần nhất của mọi mã, đồng. Mã tạm ngừng giao dịch lấy phiên cuối trong 12 ngày */
export async function fetchClosingPrices(now = new Date()): Promise<Map<string, number>> {
  const rows = await vndirect<{ code: string; close: number | null }>(recentPrices(now), 20_000);
  const out = new Map<string, number>();
  for (const r of rows) if (r.close && !out.has(r.code)) out.set(r.code, Math.round(r.close * 1000));
  return out;
}

interface ListedCompany {
  code: string;
  floor: string;
  shortName: string | null;
  companyName: string | null;
}
const LISTED_FIELDS = '&fields=code,floor,status,shortName,companyName';
const recentPrices = (now: Date) => `stock_prices?q=type:STOCK~date:gte:${daysAgo(12, now)}&sort=date:desc&size=20000&fields=code,close,date`;
/**
 * Mọi mã đang niêm yết trên ba sàn. Nguồn tạm ghi "delisted" cho mã đang chuyển sàn (12/2026: 299 mã HNX sang HOSE),
 * nên mã nào còn có giá đóng cửa trong 12 ngày gần nhất thì vẫn tính là đang niêm yết.
 */
async function fetchListed(get: <T>(path: string) => Promise<T[]>, now: Date): Promise<ListedCompany[]> {
  const all = await get<ListedCompany & { status: string }>(`stocks?q=type:STOCK~floor:HOSE,HNX,UPCOM&size=6000${LISTED_FIELDS}`);
  const traded = new Set((await get<{ code: string; close: number | null }>(recentPrices(now))).filter((r) => r.close).map((r) => r.code));
  return all.filter((x) => x.status.toLowerCase() === 'listed' || traded.has(x.code));
}

/** Ngày cuối của n quý đã kết thúc gần nhất, mới → cũ */
export function quarterEnds(n: number, now = new Date()): string[] {
  const month = Math.floor(now.getUTCMonth() / 3) * 3;
  return Array.from({ length: n }, (_, i) => iso(new Date(Date.UTC(now.getUTCFullYear(), month - i * 3, 0))));
}

const groupBy = <T>(rows: T[], key: (r: T) => string) => {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
};

interface IndustryRow {
  industryCode: string;
  industryLevel: string;
  higherLevelCode?: string;
  vietnameseName: string;
  codeList?: string;
}
/** Cây phân ngành và mã ngành hẹp nhất của từng cổ phiếu */
export async function fetchIndustries(get: <T>(path: string) => Promise<T[]>): Promise<{ tree: IndustryTree; codeOf: Map<string, string> }> {
  const rows = await get<IndustryRow>('industry_classification?size=500');
  const tree: IndustryTree = {};
  const codeOf = new Map<string, string>();
  for (const r of [...rows].sort((a, b) => a.industryCode.localeCompare(b.industryCode) || a.industryLevel.localeCompare(b.industryLevel))) {
    if (!r.codeList) continue;
    tree[r.industryCode] = { n: r.vietnameseName.trim(), p: r.higherLevelCode && r.higherLevelCode !== r.industryCode ? r.higherLevelCode : null };
    if (r.industryLevel === '4') for (const s of r.codeList.split(',')) codeOf.set(s, r.industryCode);
  }
  for (const [code, { n, p, symbols }] of Object.entries(EXTRA_GROUPS)) {
    tree[code] = { n, p };
    for (const s of symbols.split(' ')) codeOf.set(s, code);
  }
  return { tree, codeOf };
}

/** Bản rút gọn của mọi mã đang niêm yết. `get` nhận đường dẫn để script tự giãn nhịp và thử lại */
export async function fetchMarket(get: <T>(path: string) => Promise<T[]>, now = new Date()): Promise<{ companies: CompactCompany[]; industries: IndustryTree }> {
  const { tree, codeOf } = await fetchIndustries(get);
  const listed = await fetchListed(get, now);
  const known = new Set(listed.map((x) => x.code));
  const [balance, income, cash] = STATEMENT_QUERIES;
  const pull = (part: string, type: string, date: string) => get<StatementRow>(`financial_statements?q=${part}~reportType:${type}~fiscalDate:${date}&size=30000${ROW_FIELDS}`);
  const quarterRows: StatementRow[] = [];
  const yearRows: StatementRow[] = [];
  // 10 quý: đủ hai lần 4 quý kể cả với mã nộp báo cáo chậm một, hai quý
  const ends = quarterEnds(10, now);
  for (const [i, date] of ends.entries()) {
    if (i < 3) quarterRows.push(...(await pull(balance, 'QUARTER', date)));
    quarterRows.push(...(await pull(income, 'QUARTER', date)), ...(await pull(cash, 'QUARTER', date)));
  }
  for (let y = now.getUTCFullYear() - 1; y >= now.getUTCFullYear() - 5; y--) for (const part of STATEMENT_QUERIES) yearRows.push(...(await pull(part, 'ANNUAL', `${y}-12-31`)));

  const shares = new Map<string, number>();
  for (const r of await get<RatioRow>(`ratios?q=ratioCode:OUTSTANDING_SHARES~reportDate:gte:${daysAgo(400, now)}&sort=reportDate:desc&size=12000&fields=code,ratioCode,value,reportDate`)) {
    if (r.code && r.value && !shares.has(r.code)) shares.set(r.code, r.value / 1e6);
  }
  const bank = new Map<string, Record<string, number>>();
  for (const r of await get<RatioRow>(`ratios?q=ratioCode:${BANK_RATIO_CODES.join(',')}~reportDate:gte:${ends[1]}&sort=reportDate:desc&size=5000&fields=code,ratioCode,value,reportDate`)) {
    if (!r.code || r.value === null) continue;
    const own = bank.get(r.code) ?? {};
    own[r.ratioCode] ??= r.value;
    bank.set(r.code, own);
  }

  const byQuarter = groupBy(quarterRows.filter((r) => known.has(r.code)), (r) => r.code);
  const byYear = groupBy(yearRows.filter((r) => known.has(r.code)), (r) => r.code);
  const out: CompactCompany[] = [];
  for (const x of listed) {
    const quarters = toPeriods(byQuarter.get(x.code) ?? [], false);
    const years = toPeriods(byYear.get(x.code) ?? [], true);
    const kind = quarters.periods.length ? quarters.kind : years.kind;
    const record: CompanyRecord = { symbol: x.code, name: '', kind, shares: shares.get(x.code) ?? null, years: years.periods, quarters: quarters.periods, bank: null, foreignPct: null, statePct: null };
    if (kind === 'NH') record.bank = bankRatios(bank.get(x.code) ?? {}, latestTtm(record)?.ttm ?? null);
    const compact = toCompact(record);
    if (compact) out.push({ ...compact, ...quarterHistory(quarters.periods), n: (x.shortName || x.companyName || x.code).trim(), ex: x.floor, i: codeOf.get(x.code) });
  }
  return { companies: out.sort((a, b) => (a.s < b.s ? -1 : 1)), industries: tree };
}
