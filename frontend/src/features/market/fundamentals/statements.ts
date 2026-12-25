/**
 * Đổi các dòng báo cáo tài chính của VNDIRECT (mỗi dòng một chỉ tiêu) thành số liệu chuẩn hoá, đơn vị tỷ đồng.
 * Thuần tính toán, không gọi mạng; dùng chung cho API và scripts/cron_sync_fundamentals.mjs.
 */
import type { BankRatios, CompactCompany, CompanyKind, CompanyRecord, FinancialPeriod, Num } from './types';

export interface StatementRow {
  code: string;
  itemCode: number;
  modelType: number;
  /** YYYY-MM-DD */
  fiscalDate: string;
  numericValue: number | null;
}

/** Mẫu báo cáo theo loại hình: doanh nghiệp thường, chứng khoán, ngân hàng, bảo hiểm */
const MODELS = { balance: [1, 89, 101, 411], income: [2, 90, 102, 412], cash: [3, 91, 103, 413] } as const;
type Part = keyof typeof MODELS;
const PART_OF = new Map<number, Part>((Object.keys(MODELS) as Part[]).flatMap((p) => MODELS[p].map((m) => [m, p] as [number, Part])));
const KIND_OF = new Map<number, CompanyKind>(
  (Object.keys(MODELS) as Part[]).flatMap((p) => MODELS[p].map((m, i) => [m, (['CT', 'CK', 'NH', 'BH'] as const)[i]] as [number, CompanyKind]))
);

const ITEMS: Record<Part, number[]> = {
  balance: [12700, 11000, 11100, 11200, 11210, 700002, 412320, 11300, 11400, 13000, 13100, 13300, 13110, 13340, 14000, 14240, 14200, 14110, 412100, 413300],
  income: [21001, 421701, 23100, 22110, 22200, 21500, 22500, 22510, 22509, 23800, 23000, 23003, 421900, 422900],
  cash: [32000, 32100, 610006, 600118, 22230, 33600, 600142],
};
/** Điều kiện lọc gửi lên nguồn cho từng loại báo cáo */
export const STATEMENT_QUERIES = (Object.keys(MODELS) as Part[]).map((p) => `modelType:${MODELS[p].join(',')}~itemCode:${ITEMS[p].join(',')}`);

const r = (v: Num, d = 3): Num => (v === null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
export const div = (a: Num | undefined, b: Num | undefined): Num => (a == null || b == null || b === 0 ? null : a / b);
const add = (...v: Num[]): Num => (v.every((x) => x === null) ? null : v.reduce<number>((s, x) => s + (x ?? 0), 0));

type Cells = Record<Part, Map<number, number>>;

function period(kind: CompanyKind, e: string, q: number, cells: Cells): FinancialPeriod {
  const has = { balance: (cells.balance.get(12700) ?? 0) !== 0, income: cells.income.size > 0, cash: (cells.cash.get(32000) ?? 0) !== 0 };
  const raw = (part: Part, codes: number[]): Num => {
    const found = codes.map((c) => cells[part].get(c)).filter((x): x is number => x !== undefined);
    return found.length ? r(found.reduce((s, x) => s + x, 0) / 1e9) : null;
  };
  /** Đã có bảng thì ô trống nghĩa là 0; chưa có bảng thì là thiếu số liệu */
  const bal = (...codes: number[]): Num => (has.balance ? raw('balance', codes) ?? 0 : null);
  const cf = (...codes: number[]): Num => (has.cash ? raw('cash', codes) ?? 0 : null);
  /** Kết quả kinh doanh: nguồn ghi 0 cho ô trống */
  const inc = (code: number): Num => raw('income', [code]) || null;
  const cost = (...codes: number[]): Num => {
    const v = raw('income', codes);
    return v ? -v : null;
  };

  const bank = kind === 'NH';
  const rev = bank ? inc(421701) : inc(21001);
  const minority = bal(14240);
  const equityAll = bal(14000);
  const da = raw('cash', [22230]);
  return {
    y: Number(e.slice(0, 4)),
    q,
    e,
    rev,
    gross: bank || rev === null ? null : raw('income', [23100]) ?? 0,
    sell: cost(22110),
    admin: cost(22200),
    finInc: inc(21500),
    finCost: cost(22500),
    interest: cost(22510, 22509),
    pbt: inc(23800),
    np: inc(23000) ?? inc(23003),
    cash: bal(11100),
    stInv: kind === 'CK' ? bal(11210, 700002, 412320) : bal(11200),
    recv: bal(11300),
    inv: bal(11400),
    ca: bank ? null : bal(11000),
    ta: bal(12700),
    liab: bal(13000),
    cl: bank ? null : bal(13100),
    ltl: bank ? null : bal(13300),
    stDebt: bank ? null : bal(13110),
    ltDebt: bank ? null : bal(13340),
    eq: equityAll === null ? null : r(equityAll - (minority ?? 0)),
    minority,
    retained: bal(14200),
    charter: bal(14110),
    cfo: cf(32000),
    capex: cf(32100, 610006, 600118),
    da: da ? Math.abs(da) : null,
    divPaid: cf(33600, 600142),
    nii: bank ? inc(421900) : null,
    provision: bank ? cost(422900) : null,
    opex: bank ? cost(22200) : null,
    loans: bank ? bal(412100) : null,
    deposits: bank ? bal(413300) : null,
  };
}

/** Gom các dòng của MỘT mã thành danh sách kỳ, cũ → mới */
export function toPeriods(rows: StatementRow[], annual: boolean): { kind: CompanyKind; periods: FinancialPeriod[] } {
  const byDate = new Map<string, Cells>();
  const votes = new Map<CompanyKind, number>();
  for (const row of rows) {
    const part = PART_OF.get(row.modelType);
    if (!part || row.numericValue === null) continue;
    const kind = KIND_OF.get(row.modelType) as CompanyKind;
    votes.set(kind, (votes.get(kind) ?? 0) + 1);
    const e = row.fiscalDate.slice(0, 10);
    let cells = byDate.get(e);
    if (!cells) byDate.set(e, (cells = { balance: new Map(), income: new Map(), cash: new Map() }));
    cells[part].set(row.itemCode, row.numericValue);
  }
  const kind = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'CT';
  const periods = [...byDate]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([e, cells]) => period(kind, e, annual ? 0 : Math.ceil(Number(e.slice(5, 7)) / 3), cells))
    .filter((p) => p.np !== null || p.rev !== null || p.ta !== null);
  return { kind, periods };
}

const FLOWS = ['rev', 'gross', 'sell', 'admin', 'finInc', 'finCost', 'interest', 'pbt', 'np', 'cfo', 'capex', 'da', 'divPaid', 'nii', 'provision', 'opex'] as const;

/** Cộng 4 quý liền nhau kết thúc ở `end`: dòng chảy cộng dồn, số dư lấy cuối kỳ. Thiếu quý → null */
export function trailing(quarters: FinancialPeriod[], end = quarters.length - 1): FinancialPeriod | null {
  if (end < 3) return null;
  const four = quarters.slice(end - 3, end + 1);
  const at = (p: FinancialPeriod) => p.y * 4 + p.q;
  if (!four.every((p, i) => at(p) === at(four[0]) + i && p.np !== null)) return null;
  const out: FinancialPeriod = { ...four[3], q: -1 };
  for (const k of FLOWS) out[k] = four.some((p) => p[k] !== null) ? r(add(...four.map((p) => p[k]))) : null;
  // Dòng tiền thiếu một quý thì tổng 4 quý không còn đúng
  if (four.some((p) => p.cfo === null)) out.cfo = out.capex = out.divPaid = null;
  if (four.some((p) => p.da === null)) out.da = null;
  return out;
}

/** Kỳ dùng để đánh giá: 4 quý gần nhất, hoặc báo cáo năm mới nhất nếu doanh nghiệp không công bố đủ quý */
export function latestTtm(rec: Pick<CompanyRecord, 'years' | 'quarters'>): { ttm: FinancialPeriod; prior: FinancialPeriod | null; label: string; byYear: boolean } | null {
  const last = rec.quarters.length - 1;
  const ttm = trailing(rec.quarters);
  const full = rec.years.filter((p) => p.np !== null && p.ta !== null);
  const year = full.at(-1);
  if (ttm && ttm.ta !== null && (!year || ttm.e >= year.e)) {
    return { ttm, prior: trailing(rec.quarters, last - 4), label: `Q${rec.quarters[last].q}/${ttm.y}`, byYear: false };
  }
  if (!year) return null;
  return { ttm: year, prior: full.find((p) => p.y === year.y - 1) ?? null, label: `Năm ${year.y}`, byYear: true };
}

export const coreEbit = (p: FinancialPeriod): Num => (p.gross === null ? null : r(p.gross + (p.sell ?? 0) + (p.admin ?? 0)));
export const freeCashFlow = (p: FinancialPeriod): Num => (p.cfo === null ? null : r(p.cfo + (p.capex ?? 0)));

/** Rút gọn hồ sơ đầy đủ về đúng các số cần để chấm điểm */
export function toCompact(rec: CompanyRecord): CompactCompany | null {
  const base = latestTtm(rec);
  if (!base) return null;
  const { ttm, prior, byYear } = base;
  const past = rec.years.filter((p) => p.e < ttm.e && p.y > ttm.y - 5).slice(-4);
  const five = [...Array<null>(4 - past.length).fill(null), ...past, ttm];
  const take = (f: (p: FinancialPeriod) => Num, d = 1) => five.map((p) => (p ? r(f(p), d) : null));

  const q = byYear ? null : rec.quarters.at(-1) ?? null;
  const qPrev = q ? rec.quarters.find((p) => p.y === q.y - 1 && p.q === q.q) ?? null : null;
  const ordinary = rec.kind === 'CT';
  // Báo cáo dòng tiền quý lập theo cách trực tiếp không có dòng khấu hao: lấy khấu hao của năm gần nhất
  const da = ttm.da ?? rec.years.filter((p) => p.da !== null).at(-1)?.da ?? null;
  const ebit = rec.kind === 'NH' || rec.kind === 'BH' ? null : coreEbit(ttm);
  return {
    s: rec.symbol,
    k: rec.kind,
    p: byYear ? `${ttm.y}` : `${ttm.y}Q${q?.q}`,
    ys: five.slice(0, 4).map((p) => p?.y ?? null),
    sh: r(rec.shares),
    rev: take((p) => p.rev),
    np: take((p) => p.np, 2),
    gp: take((p) => p.gross),
    eq: take((p) => p.eq),
    ta: take((p) => p.ta),
    li: take((p) => p.liab),
    cur: take((p) => div(p.ca, p.cl || null), 2),
    cfo: take((p) => p.cfo),
    capex: take((p) => p.capex),
    rev0: r(prior?.rev ?? null, 1),
    np0: r(prior?.np ?? null, 2),
    nq: r(q?.np ?? null, 2),
    nq0: r(qPrev?.np ?? null, 2),
    rq: r(q?.rev ?? null, 1),
    rq0: r(qPrev?.rev ?? null, 1),
    qk: r(ttm.ca === null ? null : div(ttm.ca - (ttm.inv ?? 0), ttm.cl || null), 2),
    cr: r(ttm.cash === null ? null : div(ttm.cash + (ttm.stInv ?? 0), ttm.cl || null), 2),
    debt: r(add(ttm.stDebt, ttm.ltDebt), 1),
    cash: r(add(ttm.cash, ttm.stInv), 1),
    mi: r(ttm.minority, 1),
    ebit: r(ebit, 1),
    ebitda: ordinary && ebit !== null && da !== null ? r(ebit + da, 1) : null,
    int: r(ttm.interest === null ? (ordinary ? 0 : null) : Math.abs(ttm.interest), 1),
    div: r(ttm.divPaid === null ? null : Math.abs(ttm.divPaid), 1),
    b: rec.bank,
  };
}

/** Doanh thu và LNST của 8 quý liền nhau gần nhất, cũ → mới; quý thiếu báo cáo là null */
export function quarterHistory(quarters: FinancialPeriod[]): Pick<CompactCompany, 'qe' | 'qr' | 'qn'> {
  const last = quarters.at(-1);
  if (!last) return {};
  const end = last.y * 4 + last.q - 1;
  const at = new Map(quarters.map((p) => [p.y * 4 + p.q - 1, p]));
  const eight = Array.from({ length: 8 }, (_, i) => at.get(end - 7 + i));
  return { qe: `${last.y}Q${last.q}`, qr: eight.map((p) => r(p?.rev ?? null, 1)), qn: eight.map((p) => r(p?.np ?? null, 2)) };
}

export const BANK_RATIO_CODES = ['NET_INTEREST_MARGIN_TR_AVG5Q', 'BAD_LOANS_RATIO_AQ', 'PROVISION_BAD_LOANS_AQ', 'LOANS_TO_DEPOSIT_AQ', 'DEPOSIT_TO_ASSET_AQ'];
export function bankRatios(values: Record<string, number | undefined>, ttm: FinancialPeriod | null): BankRatios {
  const pct = (code: string): Num => (values[code] ? r(Math.abs(values[code] as number) * 100, 2) : null);
  const cir = ttm ? div(ttm.opex, ttm.rev) : null;
  return {
    nim: pct('NET_INTEREST_MARGIN_TR_AVG5Q'),
    npl: pct('BAD_LOANS_RATIO_AQ'),
    llr: pct('PROVISION_BAD_LOANS_AQ'),
    cir: cir === null ? null : r(Math.abs(cir) * 100, 2),
    ldr: pct('LOANS_TO_DEPOSIT_AQ'),
    dep: pct('DEPOSIT_TO_ASSET_AQ'),
  };
}
