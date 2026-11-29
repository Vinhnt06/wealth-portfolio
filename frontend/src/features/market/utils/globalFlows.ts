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
  | 'bond_cash'
  | 'bond_gov'
  | 'bond_corp'
  | 'bond_other'
  | 'gold'
  | 'energy'
  | 'commod_other'
  | 'crypto'
  | 'other';

export const BUCKET_LABEL: Record<AssetBucket, string> = {
  eq_us: 'Cổ phiếu Mỹ',
  eq_dev: 'Cổ phiếu nước phát triển ngoài Mỹ',
  eq_em: 'Cổ phiếu thị trường mới nổi',
  eq_global: 'Cổ phiếu toàn cầu (quỹ đa ngành)',
  eq_theme: 'Cổ phiếu ngành, chủ đề toàn cầu (bán dẫn, mỏ vàng…)',
  bond_cash: 'Tín phiếu, trái phiếu Mỹ ngắn hạn (gần tiền mặt)',
  bond_gov: 'Trái phiếu Chính phủ Mỹ trung, dài hạn',
  bond_corp: 'Trái phiếu doanh nghiệp',
  bond_other: 'Trái phiếu tổng hợp, địa phương, chống lạm phát',
  gold: 'Vàng, bạc, kim loại quý',
  energy: 'Dầu, khí, năng lượng',
  commod_other: 'Hàng hóa khác',
  crypto: 'Crypto (Bitcoin, Ethereum…)',
  other: 'Khác (phòng hộ, phân bổ hỗn hợp, ngoại tệ)',
};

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
      if (region === 'North America') return 'eq_us';
      // Quỹ ngành/chủ đề nắm cổ phiếu nhiều nước (SMH, GDX, CIBR…) không phải "cổ phiếu toàn cầu" đa ngành
      if (cat === 'Sector') return 'eq_theme';
      if (region && DEV.has(region)) return 'eq_dev';
      if (region && EM.has(region)) return 'eq_em';
      return 'eq_global';
    case 'Fixed income':
      if (cat === 'Government: treasury')
        return niche === 'Ultra-short term' || niche === 'Short-term' || niche === 'Floating rate' ? 'bond_cash' : 'bond_gov';
      if (cat?.startsWith('Corporate')) return 'bond_corp';
      return 'bond_other';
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
  topIn: FundRef[];
  topOut: FundRef[];
}

const zero = (): Record<FlowPeriod, number> => ({ m1: 0, m3: 0, ytd: 0, y1: 0 });

function aggregate(rows: FlowRow[], keyOf: (r: FlowRow) => string | null, labelOf: (k: string) => string, nowMs: number): FlowGroup[] {
  const map = new Map<string, { g: FlowGroup; members: FlowRow[] }>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    let e = map.get(k);
    if (!e) {
      e = { g: { key: k, label: labelOf(k), funds: 0, aum: 0, flows: zero(), flowsClean: zero(), topIn: [], topOut: [] }, members: [] };
      map.set(k, e);
    }
    e.g.funds++;
    e.g.aum += r[12] ?? 0;
    for (const p of FLOW_PERIODS) {
      const v = r[FLOW_IDX[p]] ?? 0;
      e.g.flows[p] += v;
      if (!isLaunchOrConversion(r, p, nowMs)) e.g.flowsClean[p] += v;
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
