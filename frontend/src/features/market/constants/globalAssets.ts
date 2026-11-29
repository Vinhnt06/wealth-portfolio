import type { GlobalAsset } from '../store/marketStore';

/** Tài sản quốc tế gợi ý sẵn; `aliases` giúp gõ tiếng Việt (vàng, dầu…) */
export const GLOBAL_PRESETS: (GlobalAsset & { aliases: string[] })[] = [
  { symbol: 'GC=F', name: 'Vàng (hợp đồng tương lai COMEX)', kind: 'commodity', aliases: ['vang', 'vàng', 'gold', 'xau'] },
  { symbol: 'SI=F', name: 'Bạc (hợp đồng tương lai COMEX)', kind: 'commodity', aliases: ['bac', 'bạc', 'silver'] },
  { symbol: 'CL=F', name: 'Dầu thô WTI', kind: 'commodity', aliases: ['dau', 'dầu', 'oil', 'wti', 'crude'] },
  { symbol: 'BZ=F', name: 'Dầu Brent', kind: 'commodity', aliases: ['dau', 'dầu', 'oil', 'brent'] },
  { symbol: 'BTC-USD', name: 'Bitcoin', kind: 'crypto', aliases: ['btc', 'bitcoin', 'crypto', 'tien so', 'tiền số'] },
  { symbol: 'ETH-USD', name: 'Ethereum', kind: 'crypto', aliases: ['eth', 'ethereum', 'crypto'] },
  { symbol: '^GSPC', name: 'S&P 500', kind: 'index', aliases: ['sp500', 's&p', 'spx', 'my', 'mỹ', 'us'] },
  { symbol: '^IXIC', name: 'Nasdaq Composite', kind: 'index', aliases: ['nasdaq', 'my', 'mỹ', 'us'] },
  { symbol: 'NVDA', name: 'NVIDIA', kind: 'us', aliases: ['nvidia'] },
  { symbol: 'AAPL', name: 'Apple', kind: 'us', aliases: ['apple'] },
];

export const GLOBAL_KIND_LABEL: Record<GlobalAsset['kind'], string> = {
  crypto: 'CRYPTO',
  us: 'MỸ',
  commodity: 'HÀNG HÓA',
  index: 'CHỈ SỐ',
};

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

export const toAsset = (p: GlobalAsset): GlobalAsset => ({ symbol: p.symbol, name: p.name, kind: p.kind });

export function matchPresets(q: string): GlobalAsset[] {
  const k = fold(q.trim());
  if (!k) return [];
  return GLOBAL_PRESETS.filter(
    (p) => fold(p.symbol).startsWith(k) || fold(p.name).includes(k) || p.aliases.some((a) => fold(a).startsWith(k))
  ).map(toAsset);
}
