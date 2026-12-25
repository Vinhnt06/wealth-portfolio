/** Các tỷ số suy ra từ bản rút gọn của một doanh nghiệp tại một mức giá, và mặt bằng của nhóm ngành. */
import { div } from './statements';
import type { CompactCompany, Num } from './types';

export interface Facts {
  c: CompactCompany;
  price: Num;
  mcap: Num;
  eps: Num;
  bvps: Num;
  pe: Num;
  pb: Num;
  ev: Num;
  evEbitda: Num;
  /** Các mảng 5 kỳ, %, theo thứ tự của CompactCompany */
  roe: Num[];
  roa: Num[];
  gm: Num[];
  nm: Num[];
  de: Num[];
  fcf: Num[];
  revG: Num;
  npG: Num;
  /** Tăng trưởng kép LNST giữa hai đầu của 4 năm gần nhất, %/năm */
  npCagr: Num;
  revCagr: Num;
  eqCagr: Num;
  divYield: Num;
  /** CFO / LNST cộng dồn 3 kỳ cuối, lần */
  cfoNp: Num;
  coverage: Num;
  /** Âm khi tiền nhiều hơn nợ vay */
  netDebtEq: Num;
}

const isNum = (v: Num | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
export const mean = (a: (Num | undefined)[]): Num => {
  const v = a.filter(isNum);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
export const median = (a: (Num | undefined)[], min = 1): Num => {
  const v = a.filter(isNum).sort((x, y) => x - y);
  if (v.length < min) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const sum = (a: (Num | undefined)[]): Num => {
  const v = a.filter(isNum);
  return v.length ? v.reduce((s, x) => s + x, 0) : null;
};
const pct = (a: Num | undefined, b: Num | undefined): Num => {
  const q = div(a, b);
  return q === null ? null : q * 100;
};
/** % thay đổi; kỳ gốc không dương thì không có nghĩa */
export const growth = (now: Num | undefined, before: Num | undefined): Num =>
  isNum(now) && isNum(before) && before > 0 ? (now / before - 1) * 100 : null;
const cagr = (first: Num, last: Num, years: number): Num =>
  isNum(first) && isNum(last) && first > 0 && last > 0 && years > 0 ? ((last / first) ** (1 / years) - 1) * 100 : null;

export function factsOf(c: CompactCompany, price: Num): Facts {
  const last = 4;
  const eps = div(c.np[last], c.sh);
  const bvps = div(c.eq[last], c.sh);
  const mcap = isNum(price) && isNum(c.sh) ? (price * c.sh) / 1000 : null;
  const positive = (v: Num) => (isNum(v) && v > 0 ? v : null);
  const ev = isNum(mcap) && c.k === 'CT' ? mcap + (c.debt ?? 0) + (c.mi ?? 0) - (c.cash ?? 0) : null;
  const onAverage = (flow: Num[], stock: Num[]) =>
    flow.map((v, i) => {
      const avg = i > 0 && isNum(stock[i - 1]) && isNum(stock[i]) ? ((stock[i - 1] as number) + (stock[i] as number)) / 2 : stock[i];
      return isNum(avg) && avg > 0 ? pct(v, avg) : null;
    });
  const fullYears = [0, 1, 2, 3];
  const firstYear = (a: Num[]) => fullYears.find((i) => isNum(a[i]));
  const cagrOf = (a: Num[]) => {
    const i = firstYear(a);
    return i === undefined || i > 1 ? null : cagr(a[i], a[3], 3 - i);
  };
  const np3 = sum(c.np.slice(2));
  const cfo3 = c.cfo.slice(2).every(isNum) ? sum(c.cfo.slice(2)) : null;
  return {
    c,
    price,
    mcap,
    eps: eps === null ? null : eps * 1000,
    bvps: bvps === null ? null : bvps * 1000,
    pe: isNum(mcap) && positive(c.np[last]) ? mcap / (c.np[last] as number) : null,
    pb: isNum(mcap) && positive(c.eq[last]) ? mcap / (c.eq[last] as number) : null,
    ev,
    evEbitda: isNum(ev) && ev > 0 && positive(c.ebitda) ? ev / (c.ebitda as number) : null,
    roe: onAverage(c.np, c.eq),
    roa: onAverage(c.np, c.ta),
    gm: c.gp.map((v, i) => (isNum(c.rev[i]) && (c.rev[i] as number) > 0 ? pct(v, c.rev[i]) : null)),
    nm: c.np.map((v, i) => (isNum(c.rev[i]) && (c.rev[i] as number) > 0 ? pct(v, c.rev[i]) : null)),
    de: c.li.map((v, i) => (positive(c.eq[i]) ? div(v, c.eq[i]) : null)),
    fcf: c.cfo.map((v, i) => (isNum(v) ? v + (c.capex[i] ?? 0) : null)),
    revG: growth(c.rev[last], c.rev0),
    npG: growth(c.np[last], c.np0),
    npCagr: cagrOf(c.np),
    revCagr: cagrOf(c.rev),
    eqCagr: cagrOf(c.eq),
    divYield: isNum(mcap) && mcap > 0 && isNum(c.div) ? (c.div / mcap) * 100 : null,
    cfoNp: isNum(np3) && np3 > 0 && isNum(cfo3) ? cfo3 / np3 : null,
    coverage: isNum(c.ebit) && isNum(c.int) && c.int > 0 ? c.ebit / c.int : null,
    netDebtEq: isNum(c.debt) && positive(c.eq[last]) ? (c.debt - (c.cash ?? 0)) / (c.eq[last] as number) : null,
  };
}

/** Mặt bằng của nhóm ngành. "med" là trung vị nên không bị vài mã quá lớn hoặc quá lệch kéo đi. */
export interface PeerStats {
  sector: string;
  count: number;
  med: {
    pe: Num;
    pb: Num;
    evEbitda: Num;
    roe: Num;
    roa: Num;
    gm: Num;
    nm: Num;
    de: Num;
    cur: Num;
    qk: Num;
    cr: Num;
    revG: Num;
    npG: Num;
    npCagr: Num;
    cfoNp: Num;
    coverage: Num;
    netDebtEq: Num;
    divYield: Num;
    eqAssets: Num;
    rev: Num;
    np: Num;
    ta: Num;
    mcap: Num;
    nim: Num;
    npl: Num;
    llr: Num;
    cir: Num;
    dep: Num;
    ldr: Num;
  };
  /** Trung vị của bình quân 5 kỳ */
  avg5: { roe: Num; roa: Num; gm: Num; nm: Num; de: Num; cur: Num };
  /** Cộng gộp cả nhóm */
  total: { rev: Num; np: Num; mcap: Num; revG: Num; npG: Num; roe: Num; roa: Num; upShare: Num; revShareOfMarket: Num };
  /** Ngành này so với toàn thị trường; rank là phân vị 0–100 giữa các ngành */
  standing: Record<StandingId, { now: Num; market: Num; rank: Num }>;
}
export type StandingId = 'revG' | 'npG' | 'roe' | 'upShare';

export const MIN_PEERS = 4;
/** Mặt bằng giá chỉ lấy các mã đủ lớn (tỷ đồng): mã quá nhỏ ít giao dịch, giá không phản ánh mặt bằng của ngành */
const PRICED_MCAP = 500;
const PRICED_MIN = 5;

export function peerStats(sector: string, group: Facts[], marketRev: Num): Omit<PeerStats, 'standing'> {
  const med = (f: (x: Facts) => Num) => median(group.map(f), MIN_PEERS);
  const large = group.filter((x) => (x.mcap ?? 0) >= PRICED_MCAP);
  const priced = large.length >= PRICED_MIN ? large : group;
  const medPriced = (f: (x: Facts) => Num) => median(priced.map(f), MIN_PEERS);
  const last = (a: Num[]) => a[4];
  // Tăng trưởng cộng gộp chỉ tính các mã có đủ cả hai kỳ
  const both = (now: (x: Facts) => Num, before: (x: Facts) => Num): Num => {
    const rows = group.filter((x) => isNum(now(x)) && isNum(before(x)));
    return growth(sum(rows.map(now)), sum(rows.map(before)));
  };
  const withNp = group.filter((x) => isNum(x.c.nq ?? x.c.np[4]) && isNum(x.c.np0));
  const rev = sum(group.map((x) => last(x.c.rev)));
  const np = sum(group.map((x) => last(x.c.np)));
  return {
    sector,
    count: group.length,
    med: {
      // P/E trên 100 lần là lợi nhuận gần bằng 0, không phải mức giá của ngành
      pe: medPriced((x) => (isNum(x.pe) && x.pe < 100 ? x.pe : null)),
      pb: medPriced((x) => (isNum(x.pb) && x.pb < 30 ? x.pb : null)),
      evEbitda: medPriced((x) => (isNum(x.evEbitda) && x.evEbitda < 60 ? x.evEbitda : null)),
      roe: med((x) => last(x.roe)),
      roa: med((x) => last(x.roa)),
      gm: med((x) => last(x.gm)),
      nm: med((x) => last(x.nm)),
      de: med((x) => last(x.de)),
      cur: med((x) => last(x.c.cur)),
      qk: med((x) => x.c.qk),
      cr: med((x) => x.c.cr),
      revG: med((x) => x.revG),
      npG: med((x) => x.npG),
      npCagr: med((x) => x.npCagr),
      cfoNp: med((x) => x.cfoNp),
      coverage: med((x) => x.coverage),
      netDebtEq: med((x) => x.netDebtEq),
      divYield: medPriced((x) => x.divYield),
      eqAssets: med((x) => pct(x.c.eq[4], x.c.ta[4])),
      rev: med((x) => last(x.c.rev)),
      np: med((x) => last(x.c.np)),
      ta: med((x) => last(x.c.ta)),
      mcap: med((x) => x.mcap),
      nim: med((x) => x.c.b?.nim ?? null),
      npl: med((x) => x.c.b?.npl ?? null),
      llr: med((x) => x.c.b?.llr ?? null),
      cir: med((x) => x.c.b?.cir ?? null),
      dep: med((x) => x.c.b?.dep ?? null),
      ldr: med((x) => x.c.b?.ldr ?? null),
    },
    avg5: {
      roe: med((x) => mean(x.roe)),
      roa: med((x) => mean(x.roa)),
      gm: med((x) => mean(x.gm)),
      nm: med((x) => mean(x.nm)),
      de: med((x) => mean(x.de)),
      cur: med((x) => mean(x.c.cur)),
    },
    total: {
      rev,
      np,
      mcap: sum(group.map((x) => x.mcap)),
      revG: both((x) => last(x.c.rev), (x) => x.c.rev0),
      npG: both((x) => last(x.c.np), (x) => x.c.np0),
      roe: pct(np, sum(group.map((x) => last(x.c.eq)))),
      roa: pct(np, sum(group.map((x) => last(x.c.ta)))),
      upShare: withNp.length >= MIN_PEERS ? pct(withNp.filter((x) => (last(x.c.np) as number) > (x.c.np0 as number)).length, withNp.length) : null,
      revShareOfMarket: pct(rev, marketRev),
    },
  };
}
