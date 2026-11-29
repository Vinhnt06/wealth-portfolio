/**
 * Dòng vốn toàn cầu theo loại tài sản, từ dòng tiền ròng thật của toàn bộ ETF niêm yết tại Mỹ
 * (TradingView scanner: fund_flows.1M/3M/YTD/1Y, aum, phân loại asset_class/category/focus/niche/holdings_region).
 * Dòng tiền ròng = tiền nhà đầu tư nộp vào (tạo chứng chỉ quỹ) trừ tiền rút ra, không phải biến động giá.
 *
 * Phạm vi: ETF niêm yết trên sàn Mỹ (bỏ bảng OTC, vốn là chứng chỉ của quỹ nước ngoài, để không đếm trùng),
 * phần lớn tài sản ETF thế giới. Không gồm quỹ mở, quỹ UCITS
 * châu Âu hay dòng tiền trực tiếp vào cổ phiếu/trái phiếu. Loại bỏ quỹ đòn bẩy và quỹ đảo chiều (inverse) vì
 * dòng tiền vào đó là giao dịch ngắn hạn, không phải phân bổ vốn.
 */

export type FlowPeriod = 'm1' | 'm3' | 'ytd' | 'y1';

export type AssetBucket =
  | 'eq_us'
  | 'eq_dev'
  | 'eq_em'
  | 'eq_global'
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
  eq_global: 'Cổ phiếu toàn cầu',
  bond_cash: 'Tín phiếu, trái phiếu Mỹ ngắn hạn (gần tiền mặt)',
  bond_gov: 'Trái phiếu Chính phủ Mỹ trung, dài hạn',
  bond_corp: 'Trái phiếu doanh nghiệp',
  bond_other: 'Trái phiếu khác',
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
  Theme: 'Theo chủ đề (AI, bán dẫn…)',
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
] as const;

const CRYPTO = /bitcoin|ethereum|\bether\b|solana|xrp|ripple|crypto|cardano|polkadot|stellar|binance|\bltc\b|doge|avax|\blink\b|\bsui\b|hbar|\binj\b|\btrx\b|\bnear\b|hype|\bzec\b|canton/i;
const PRECIOUS = /gold|silver|platinum|palladium|precious/i;
const ENERGY = /crude|oil|natural gas|gasoline|energy|uranium/i;
const DEV = new Set(['Developed markets', 'Global ex-US', 'Europe', 'Asia-Pacific']);
const EM = new Set(['Emerging markets', 'Latin America', 'Middle East and Africa', 'Frontier markets']);

export function classify(r: FlowRow): AssetBucket | null {
  const [, , ac, cat, focus, niche, lev, region] = r;
  if (lev !== 'Non-leveraged') return null;
  switch (ac) {
    case 'Equity':
      if (region === 'North America') return 'eq_us';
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
    default:
      return 'other';
  }
}

export interface FundRef {
  symbol: string;
  name: string;
  flow: number;
}

export interface FlowGroup {
  key: string;
  label: string;
  funds: number;
  aum: number;
  flows: Record<FlowPeriod, number>;
  topIn: FundRef[];
  topOut: FundRef[];
}

const PERIODS: FlowPeriod[] = ['m1', 'm3', 'ytd', 'y1'];

function aggregate(rows: FlowRow[], keyOf: (r: FlowRow) => string | null, labelOf: (k: string) => string): FlowGroup[] {
  const map = new Map<string, { g: FlowGroup; members: FlowRow[] }>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    let e = map.get(k);
    if (!e) {
      e = { g: { key: k, label: labelOf(k), funds: 0, aum: 0, flows: { m1: 0, m3: 0, ytd: 0, y1: 0 }, topIn: [], topOut: [] }, members: [] };
      map.set(k, e);
    }
    e.g.funds++;
    e.g.aum += r[12] ?? 0;
    e.g.flows.m1 += r[8] ?? 0;
    e.g.flows.m3 += r[9] ?? 0;
    e.g.flows.ytd += r[10] ?? 0;
    e.g.flows.y1 += r[11] ?? 0;
    e.members.push(r);
  }
  return [...map.values()].map(({ g, members }) => {
    const byFlow = members.filter((m) => typeof m[8] === 'number').sort((a, b) => (b[8] ?? 0) - (a[8] ?? 0));
    const ref = (m: FlowRow): FundRef => ({ symbol: m[0], name: m[1] ?? m[0], flow: m[8] ?? 0 });
    g.topIn = byFlow.filter((m) => (m[8] ?? 0) > 0).slice(0, 3).map(ref);
    g.topOut = byFlow.filter((m) => (m[8] ?? 0) < 0).slice(-3).reverse().map(ref);
    return g;
  });
}

export interface GlobalFlowsResult {
  fetchedAt: string;
  funds: number;
  excludedLeveraged: number;
  assets: FlowGroup[];
  sectors: FlowGroup[];
}

export function buildGlobalFlows(allRows: FlowRow[], fetchedAt: string): GlobalFlowsResult {
  const rows = allRows.filter((r) => r[13] !== 'OTC');
  const assets = aggregate(rows, classify, (k) => BUCKET_LABEL[k as AssetBucket]);
  const sectors = aggregate(
    rows.filter((r) => r[6] === 'Non-leveraged' && r[2] === 'Equity' && r[3] === 'Sector' && r[4] && SECTOR_LABEL[r[4]]),
    (r) => r[4],
    (k) => SECTOR_LABEL[k] ?? k
  );
  return {
    fetchedAt,
    /** Số quỹ được tính (sàn Mỹ, không đòn bẩy, không đảo chiều) */
    funds: rows.filter((r) => r[6] === 'Non-leveraged').length,
    excludedLeveraged: rows.filter((r) => r[6] !== 'Non-leveraged').length,
    assets,
    sectors,
  };
}

export { PERIODS as FLOW_PERIODS };
