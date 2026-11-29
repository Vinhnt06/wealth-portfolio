/**
 * Dòng tiền ròng vào quỹ ETF niêm yết tại Mỹ, theo loại tài sản và ngành
 * (TradingView scanner: fund_flows.1M/3M/YTD/1Y, aum, launch_date, phân loại asset_class/category/focus/niche/holdings_region).
 * Dòng tiền ròng = tiền nhà đầu tư nộp vào (tạo chứng chỉ quỹ) trừ tiền rút ra, không phải biến động giá.
 *
 * Phạm vi: ETF niêm yết trên sàn Mỹ (bỏ bảng OTC, vốn là chứng chỉ của quỹ nước ngoài, để không đếm trùng),
 * phần lớn tài sản ETF thế giới. Không gồm quỹ mở, quỹ UCITS châu Âu hay tiền mua trực tiếp cổ phiếu/trái phiếu.
 * Bỏ quỹ đòn bẩy và quỹ đảo chiều (inverse): tiền vào đó là giao dịch ngắn hạn, không phải phân bổ vốn.
 *
 * Tự đánh giá 29/11/2026 (chưa đối chiếu được với nguồn độc lập: Farside, ICI, CFTC chặn truy cập tự động):
 *  - Tiền vào ETF không phải tiền mới vào thị trường khi quỹ mở chuyển thành ETF, khi gộp quỹ, hoặc khi quỹ mới
 *    được bơm vốn ban đầu. Ở Mỹ tiền còn chuyển dần từ quỹ mở sang ETF, nên tiền vào ETF cổ phiếu Mỹ bị phóng đại.
 *  - Vì vậy có chế độ bỏ các quỹ nghi là mới/chuyển đổi (xem isLaunchOrConversion).
 *  - TradingView không ghi ngày chốt số liệu và không nói "1 tháng" là tháng lịch hay 30 ngày gần nhất.
 *  - Dòng tiền thường đi theo giá đã tăng; chưa kiểm chứng khả năng báo trước giá. Chỉ để biết tiền đang ở đâu.
 */

export type FlowPeriod = 'm1' | 'm3' | 'ytd' | 'y1';

export type AssetBucket =
  | 'eq_us'
  | 'eq_dev'
  | 'eq_em'
  | 'eq_global'
  | 'eq_theme'
  | 'eq_def'
  | 'reit'
  | 'bond_cash'
  | 'bond_gov'
  | 'bond_tips'
  | 'bond_muni'
  | 'bond_ig'
  | 'bond_hy'
  | 'bond_agg'
  | 'gold'
  | 'energy'
  | 'commod_other'
  | 'crypto'
  | 'other';

export const BUCKET_LABEL: Record<AssetBucket, string> = {
  eq_us: 'Cổ phiếu Mỹ',
  eq_dev: 'CP phát triển ngoài Mỹ',
  eq_em: 'CP mới nổi',
  eq_global: 'CP toàn cầu',
  eq_theme: 'CP ngành toàn cầu',
  eq_def: 'CP phòng thủ',
  reit: 'Bất động sản',
  bond_cash: 'Tín phiếu (gần tiền mặt)',
  bond_gov: 'TP Chính phủ Mỹ dài',
  bond_tips: 'TP chống lạm phát',
  bond_muni: 'TP địa phương',
  bond_ig: 'TP doanh nghiệp tốt',
  bond_hy: 'TP lợi suất cao',
  bond_agg: 'TP tổng hợp',
  gold: 'Vàng, bạc',
  energy: 'Dầu, khí',
  commod_other: 'Hàng hóa khác',
  crypto: 'Crypto',
  other: 'Khác',
};

/** Nhóm hiển thị trên thẻ, theo thứ tự */
export const BUCKET_GROUPS: { title: string; keys: AssetBucket[] }[] = [
  { title: 'Trái phiếu', keys: ['bond_cash', 'bond_gov', 'bond_tips', 'bond_muni', 'bond_ig', 'bond_hy', 'bond_agg'] },
  { title: 'Phòng thủ và tài sản thực', keys: ['gold', 'eq_def', 'reit', 'energy', 'commod_other'] },
  { title: 'Cổ phiếu và rủi ro cao', keys: ['eq_us', 'eq_dev', 'eq_em', 'eq_global', 'eq_theme', 'crypto'] },
];

/** Thước đo "trú ẩn hay chấp nhận rủi ro". Nhóm trung tính (trái phiếu doanh nghiệp, BĐS, hàng hóa…) không tính. */
export const DEFENSIVE_KEYS: AssetBucket[] = ['bond_cash', 'bond_gov', 'bond_tips', 'gold', 'eq_def'];
export const RISK_KEYS: AssetBucket[] = ['eq_us', 'eq_dev', 'eq_em', 'eq_global', 'eq_theme', 'crypto', 'bond_hy'];
const DEFENSIVE_SECTORS = new Set(['Consumer staples', 'Utilities', 'Health care']);

export const SECTOR_LABEL: Record<string, string> = {
  'Information technology': 'Công nghệ',
  Financials: 'Tài chính',
  'Health care': 'Y tế',
  'Consumer discretionary': 'Tiêu dùng không thiết yếu',
  'Consumer staples': 'Tiêu dùng thiết yếu',
  'Communication services': 'Viễn thông, truyền thông',
  Industrials: 'Công nghiệp',
  Energy: 'Năng lượng',
  Materials: 'Nguyên vật liệu',
  Utilities: 'Tiện ích',
  'Real estate': 'Bất động sản',
  Theme: 'Theo chủ đề (AI, an ninh mạng…)',
};

/** Một dòng từ scanner, đúng thứ tự cột của FLOW_COLUMNS */
export type FlowRow = [
  name: string,
  description: string | null,
  assetClass: string | null,
  category: string | null,
  focus: string | null,
  niche: string | null,
  leverage: string | null,
  region: string | null,
  m1: number | null,
  m3: number | null,
  ytd: number | null,
  y1: number | null,
  aum: number | null,
  exchange: string | null,
  launchDate: number | null,
];

export const FLOW_COLUMNS = [
  'name',
  'description',
  'asset_class.tr',
  'category.tr',
  'focus.tr',
  'niche.tr',
  'leveraged_flag',
  'holdings_region.tr',
  'fund_flows.1M',
  'fund_flows.3M',
  'fund_flows.YTD',
  'fund_flows.1Y',
  'aum',
  'exchange',
  'launch_date',
] as const;

const FLOW_IDX: Record<FlowPeriod, 8 | 9 | 10 | 11> = { m1: 8, m3: 9, ytd: 10, y1: 11 };
export const FLOW_PERIODS: FlowPeriod[] = ['m1', 'm3', 'ytd', 'y1'];

const CRYPTO = /bitcoin|ethereum|\bether\b|solana|xrp|ripple|crypto|cardano|polkadot|stellar|binance|\bltc\b|doge|avax|\blink\b|\bsui\b|hbar|\binj\b|\btrx\b|\bnear\b|hype|\bzec\b|canton/i;
const PRECIOUS = /gold|silver|platinum|palladium|precious/i;
const ENERGY = /crude|oil|natural gas|gasoline|energy|uranium/i;
const DEV = new Set(['Developed markets', 'Global ex-US', 'Europe', 'Asia-Pacific']);
const EM = new Set(['Emerging markets', 'Latin America', 'Middle East and Africa', 'Frontier markets']);

export function classify(r: FlowRow): AssetBucket | null {
  const [, desc, ac, cat, focus, niche, lev, region] = r;
  if (lev !== 'Non-leveraged') return null;
  switch (ac) {
    case 'Equity':
      // Tách BĐS và ngành phòng thủ ra trước để các nhóm không đếm trùng nhau
      if (cat === 'Sector' && focus === 'Real estate') return 'reit';
      if (cat === 'Sector' && focus && DEFENSIVE_SECTORS.has(focus)) return 'eq_def';
      if (region === 'North America') return 'eq_us';
      // Quỹ ngành/chủ đề nắm cổ phiếu nhiều nước (SMH, GDX, CIBR…) không phải "cổ phiếu toàn cầu" đa ngành
      if (cat === 'Sector') return 'eq_theme';
      if (region && DEV.has(region)) return 'eq_dev';
      if (region && EM.has(region)) return 'eq_em';
      return 'eq_global';
    case 'Fixed income':
      if (cat === 'Government: local authority and municipal') return 'bond_muni';
      if (cat === 'Government: inflation-linked') return 'bond_tips';
      if (cat === 'Government: treasury')
        return niche === 'Ultra-short term' || niche === 'Short-term' || niche === 'Floating rate' ? 'bond_cash' : 'bond_gov';
      if (focus === 'High yield') return 'bond_hy';
      if (cat?.startsWith('Corporate')) return 'bond_ig';
      return 'bond_agg';
    case 'Commodities':
      if (cat === 'Precious metals' || PRECIOUS.test(focus ?? '')) return 'gold';
      if (cat === 'Energy' || ENERGY.test(focus ?? '')) return 'energy';
      return 'commod_other';
    case 'Currency':
      // "Long Bitcoin, short USD" là quỹ nắm crypto; "Long USD, short Bitcoin" là đặt cược giảm
      if (CRYPTO.test(focus ?? '') && !/^long usd/i.test(focus ?? '')) return 'crypto';
      return 'other';
    case 'Alternatives':
      // Quỹ box spread (BOXX…) thay tín phiếu, thực chất gần tiền mặt
      if (/\bbox\b/i.test(desc ?? '')) return 'bond_cash';
      return 'other';
    default:
      return 'other';
  }
}

const DAY = 86_400_000;
/** Ngưỡng nghi quỹ mới/chuyển đổi/gộp quỹ: tiền vào trong kỳ ≥ 40% tài sản hiện tại (chỉ xét kỳ 1 và 3 tháng) */
export const LAUNCH_FLOW_SHARE = 0.4;

function periodStart(p: FlowPeriod, nowMs: number): number {
  const d = new Date(nowMs);
  if (p === 'ytd') return Date.UTC(d.getUTCFullYear(), 0, 1);
  return nowMs - (p === 'm1' ? 31 : p === 'm3' ? 92 : 366) * DAY;
}

/**
 * Tiền vào trong kỳ có thể không phải tiền mới: quỹ ra mắt trong kỳ (vốn ban đầu, chuyển từ quỹ mở),
 * hoặc nhận tiền ≥ 40% tài sản trong 1–3 tháng (thường là chuyển đổi/gộp quỹ, như NUDG, QLTY tháng 11/2026).
 * Quy tắc thô: cũng loại cả vài quỹ hút tiền thật rất nhanh.
 */
export function isLaunchOrConversion(r: FlowRow, p: FlowPeriod, nowMs: number): boolean {
  const flow = r[FLOW_IDX[p]] ?? 0;
  if (flow <= 0) return false;
  const launched = r[14];
  if (launched && launched * 1000 >= periodStart(p, nowMs)) return true;
  const aum = r[12] ?? 0;
  return (p === 'm1' || p === 'm3') && aum > 0 && flow >= LAUNCH_FLOW_SHARE * aum;
}

export interface FundRef {
  symbol: string;
  name: string;
  flow: number;
  /** Nghi là quỹ mới/chuyển đổi trong 1 tháng qua */
  launch: boolean;
}

export interface FlowGroup {
  key: string;
  label: string;
  funds: number;
  aum: number;
  /** Tất cả quỹ */
  flows: Record<FlowPeriod, number>;
  /** Bỏ quỹ nghi là mới/chuyển đổi trong từng kỳ */
  flowsClean: Record<FlowPeriod, number>;
  /** 1 tháng và 3 tháng trên CÙNG một tập quỹ (bỏ quỹ bị nghi ở một trong hai kỳ), để so tốc độ */
  pace: { m1: number; m3: number };
  topIn: FundRef[];
  topOut: FundRef[];
}

const zero = (): Record<FlowPeriod, number> => ({ m1: 0, m3: 0, ytd: 0, y1: 0 });

/** Quỹ đại diện để xem xu hướng giá của mỗi nhóm; nhóm quá hỗn tạp hoặc giá đi ngang (tiền mặt) thì không có */
export const PRICE_PROXY: Record<string, string> = {
  eq_us: 'VTI',
  eq_dev: 'VEA',
  eq_em: 'VWO',
  eq_global: 'VT',
  eq_def: 'XLP',
  reit: 'VNQ',
  bond_gov: 'IEF',
  bond_tips: 'TIP',
  bond_muni: 'MUB',
  bond_ig: 'LQD',
  bond_hy: 'HYG',
  bond_agg: 'AGG',
  gold: 'GLD',
  energy: 'USO',
  commod_other: 'PDBC',
  crypto: 'IBIT',
  'Information technology': 'XLK',
  Financials: 'XLF',
  'Health care': 'XLV',
  'Consumer discretionary': 'XLY',
  'Consumer staples': 'XLP',
  'Communication services': 'XLC',
  Industrials: 'XLI',
  Energy: 'XLE',
  Materials: 'XLB',
  Utilities: 'XLU',
  'Real estate': 'XLRE',
};
export type PriceTrend = 'UP' | 'MIXED' | 'DOWN';

function aggregate(rows: FlowRow[], keyOf: (r: FlowRow) => string | null, labelOf: (k: string) => string, nowMs: number): FlowGroup[] {
  const map = new Map<string, { g: FlowGroup; members: FlowRow[] }>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    let e = map.get(k);
    if (!e) {
      e = { g: { key: k, label: labelOf(k), funds: 0, aum: 0, flows: zero(), flowsClean: zero(), pace: { m1: 0, m3: 0 }, topIn: [], topOut: [] }, members: [] };
      map.set(k, e);
    }
    e.g.funds++;
    e.g.aum += r[12] ?? 0;
    for (const p of FLOW_PERIODS) {
      const v = r[FLOW_IDX[p]] ?? 0;
      e.g.flows[p] += v;
      if (!isLaunchOrConversion(r, p, nowMs)) e.g.flowsClean[p] += v;
    }
    if (!isLaunchOrConversion(r, 'm1', nowMs) && !isLaunchOrConversion(r, 'm3', nowMs)) {
      e.g.pace.m1 += r[8] ?? 0;
      e.g.pace.m3 += r[9] ?? 0;
    }
    e.members.push(r);
  }
  return [...map.values()].map(({ g, members }) => {
    const byFlow = members.filter((m) => typeof m[8] === 'number').sort((a, b) => (b[8] ?? 0) - (a[8] ?? 0));
    const ref = (m: FlowRow): FundRef => ({ symbol: m[0], name: m[1] ?? m[0], flow: m[8] ?? 0, launch: isLaunchOrConversion(m, 'm1', nowMs) });
    g.topIn = byFlow.filter((m) => (m[8] ?? 0) > 0).slice(0, 3).map(ref);
    g.topOut = byFlow.filter((m) => (m[8] ?? 0) < 0).slice(-3).reverse().map(ref);
    return g;
  });
}

export interface GlobalFlowsResult {
  fetchedAt: string;
  /** Số quỹ được tính (sàn Mỹ, không đòn bẩy, không đảo chiều) */
  funds: number;
  excludedLeveraged: number;
  /** Quỹ nghi là mới/chuyển đổi theo từng kỳ: số quỹ và tổng tiền vào */
  launches: Record<FlowPeriod, { funds: number; flow: number }>;
  assets: FlowGroup[];
  sectors: FlowGroup[];
}

export function buildGlobalFlows(allRows: FlowRow[], fetchedAt: string): GlobalFlowsResult {
  const nowMs = Date.parse(fetchedAt);
  const rows = allRows.filter((r) => r[13] !== 'OTC');
  const included = rows.filter((r) => r[6] === 'Non-leveraged');
  const launches = Object.fromEntries(
    FLOW_PERIODS.map((p) => {
      const l = included.filter((r) => isLaunchOrConversion(r, p, nowMs));
      return [p, { funds: l.length, flow: l.reduce((s, r) => s + (r[FLOW_IDX[p]] ?? 0), 0) }];
    })
  ) as GlobalFlowsResult['launches'];
  return {
    fetchedAt,
    funds: included.length,
    excludedLeveraged: rows.length - included.length,
    launches,
    assets: aggregate(rows, classify, (k) => BUCKET_LABEL[k as AssetBucket], nowMs),
    sectors: aggregate(
      included.filter((r) => r[2] === 'Equity' && r[3] === 'Sector' && r[4] && SECTOR_LABEL[r[4]]),
      (r) => r[4],
      (k) => SECTOR_LABEL[k] ?? k,
      nowMs
    ),
  };
}

/** Tiền ròng 1 tháng gần nhất trừ trung bình mỗi tháng của 2 tháng trước đó (từ số 1T và 3T, đã bỏ quỹ mới/chuyển đổi) */
export function flowAcceleration(g: Pick<FlowGroup, 'pace'>): number {
  const { m1, m3 } = g.pace;
  return m1 - (m3 - m1) / 2;
}

// ── Ảnh chụp hằng ngày (cron) ───────────────────────────────────────────────
/** Ảnh chụp gọn một ngày, đơn vị triệu USD: [1T, 3T, từ đầu năm, 1 năm, tài sản], đã bỏ quỹ mới/chuyển đổi */
export interface FlowSnapshot {
  date: string;
  assets: Record<string, [number, number, number, number, number]>;
  sectors: Record<string, [number, number, number, number, number]>;
}

const mUsd = (v: number) => Math.round(v / 1e6);
const pack = (groups: FlowGroup[]) =>
  Object.fromEntries(
    groups.map((g) => [g.key, [mUsd(g.flowsClean.m1), mUsd(g.flowsClean.m3), mUsd(g.flowsClean.ytd), mUsd(g.flowsClean.y1), mUsd(g.aum)]])
  ) as FlowSnapshot['assets'];

export function snapshotOf(r: GlobalFlowsResult): FlowSnapshot {
  return { date: r.fetchedAt.slice(0, 10), assets: pack(r.assets), sectors: pack(r.sectors) };
}

/** Thêm ảnh chụp, thay ảnh cùng ngày, giữ tối đa `keep` ngày gần nhất */
export function appendSnapshot(history: FlowSnapshot[], snap: FlowSnapshot, keep = 400): FlowSnapshot[] {
  return [...history.filter((h) => h.date !== snap.date), snap].sort((a, b) => a.date.localeCompare(b.date)).slice(-keep);
}

/** Dựng lại kết quả từ ảnh chụp đã lưu (khi nguồn sống lỗi): không có danh sách quỹ */
export function resultFromSnapshot(s: FlowSnapshot): GlobalFlowsResult {
  const unpack = (rec: FlowSnapshot['assets'], label: (k: string) => string): FlowGroup[] =>
    Object.entries(rec).map(([key, [m1, m3, ytd, y1, aum]]) => {
      const f = { m1: m1 * 1e6, m3: m3 * 1e6, ytd: ytd * 1e6, y1: y1 * 1e6 };
      return { key, label: label(key), funds: 0, aum: aum * 1e6, flows: f, flowsClean: f, pace: { m1: f.m1, m3: f.m3 }, topIn: [], topOut: [] };
    });
  return {
    fetchedAt: `${s.date}T00:00:00.000Z`,
    funds: 0,
    excludedLeveraged: 0,
    launches: { m1: { funds: 0, flow: 0 }, m3: { funds: 0, flow: 0 }, ytd: { funds: 0, flow: 0 }, y1: { funds: 0, flow: 0 } },
    assets: unpack(s.assets, (k) => BUCKET_LABEL[k as AssetBucket] ?? k),
    sectors: unpack(s.sectors, (k) => SECTOR_LABEL[k] ?? k),
  };
}

/** Một khung: lấy 1 phiên scanner và dựng kết quả (dùng chung cho API và cron) */
export async function fetchGlobalFlows(fetchImpl: typeof fetch = fetch): Promise<GlobalFlowsResult> {
  const res = await fetchImpl('https://scanner.tradingview.com/america/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
    body: JSON.stringify({ filter: [{ left: 'typespecs', operation: 'has', right: ['etf'] }], columns: FLOW_COLUMNS, range: [0, 10000] }),
    cache: 'no-store',
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) throw new Error(`TradingView ${res.status}`);
  const j = await res.json();
  const rows: FlowRow[] = (j?.data ?? []).map((x: { d: FlowRow }) => x.d);
  if (rows.length < 1000) throw new Error(`too few rows: ${rows.length}`);
  return buildGlobalFlows(rows, new Date().toISOString());
}
