/** Chấm điểm cả thị trường một lượt: mặt bằng ngành → định giá → điểm → thứ hạng. */
import { factsOf, MIN_PEERS, peerStats, type Facts, type PeerStats, type StandingId } from './facts';
import { groupCompanies, WHOLE_MARKET, type Grouping, type IndustryTree } from './industries';
import { scoreCompany, type Scorecard, type SizeRanks } from './scoring';
import type { CompactCompany, Num } from './types';
import { valuate, type Valuation } from './valuation';

export interface Evaluated {
  facts: Facts;
  sector: string;
  ranks: SizeRanks;
  valuation: Valuation;
  score: Scorecard;
}
export interface MarketEvaluation {
  bySymbol: Map<string, Evaluated>;
  peers: Map<string, PeerStats>;
  /** Các mức đã xếp tăng dần, để tìm thứ hạng quy mô */
  grouping: Grouping;
  scale: { caps: number[]; bySector: Map<string, { revs: number[]; assets: number[] }> };
}

/** Phân vị 0–100 trong danh sách đã xếp tăng dần */
export function percentile(sorted: number[], v: Num): Num {
  if (v === null || sorted.length < 2) return null;
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(100, (lo / (sorted.length - 1)) * 100);
}
const ascending = (a: Num[]) => (a.filter((x) => x !== null) as number[]).sort((x, y) => x - y);

type Bare = Omit<PeerStats, 'standing'>;
/** Tăng trưởng lấy mức giữa của các doanh nghiệp để một tập đoàn lớn không quyết định cả ngành */
const STANDING: Record<StandingId, (p: Bare) => Num> = { revG: (p) => p.med.revG, npG: (p) => p.med.npG, roe: (p) => p.total.roe, upShare: (p) => p.total.upShare };

function standings(list: Bare[], market: Bare): Map<string, PeerStats> {
  const ids = Object.keys(STANDING) as StandingId[];
  const sorted = new Map(ids.map((id) => [id, ascending(list.filter((p) => p.count >= MIN_PEERS).map(STANDING[id]))]));
  return new Map(
    list.map((p) => {
      const standing = Object.fromEntries(ids.map((id) => [id, { now: STANDING[id](p), market: STANDING[id](market), rank: percentile(sorted.get(id) as number[], STANDING[id](p)) }]));
      return [p.sector, { ...p, standing: standing as PeerStats['standing'] }];
    })
  );
}

export function evaluateMarket(list: CompactCompany[], priceOf: (c: CompactCompany) => Num, tree: IndustryTree, riskFree: number): MarketEvaluation {
  const facts = list.map((c) => factsOf(c, priceOf(c)));
  const marketRev = facts.reduce((s, f) => s + (f.c.rev[4] ?? 0), 0) || null;
  const grouping = groupCompanies(list, tree);
  const factOf = new Map(facts.map((f) => [f.c.s, f]));
  const groups = [...grouping.members].map(([sector, members]) => [sector, members.map((c) => factOf.get(c.s) as Facts)] as const);
  const peers = standings(
    groups.map(([sector, group]) => peerStats(sector, group, marketRev)),
    peerStats(WHOLE_MARKET, facts, marketRev)
  );
  const scale: MarketEvaluation['scale'] = {
    caps: ascending(facts.map((f) => f.mcap)),
    bySector: new Map(groups.map(([sector, group]) => [sector, { revs: ascending(group.map((f) => f.c.rev[4])), assets: ascending(group.map((f) => f.c.ta[4])) }])),
  };
  const evaluation: MarketEvaluation = { bySymbol: new Map(), peers, grouping, scale };
  for (const f of facts) evaluation.bySymbol.set(f.c.s, evaluate(f, grouping.sectorOf(f.c), evaluation, riskFree));
  return evaluation;
}

function evaluate(f: Facts, sector: string, { peers, scale }: MarketEvaluation, riskFree: number): Evaluated {
  const size = scale.bySector.get(sector);
  const ranks = { revInSector: percentile(size?.revs ?? [], f.c.rev[4]), taInSector: percentile(size?.assets ?? [], f.c.ta[4]), mcapInMarket: percentile(scale.caps, f.mcap) };
  return rate(f, sector, ranks, peers.get(sector) as PeerStats, riskFree);
}

/** Định giá và chấm điểm khi đã biết mặt bằng ngành và thứ hạng quy mô */
export function rate(facts: Facts, sector: string, ranks: SizeRanks, peers: PeerStats, riskFree: number): Evaluated {
  const valuation = valuate(facts, peers, riskFree);
  return { facts, sector, ranks, valuation, score: scoreCompany(facts, peers, ranks, valuation) };
}

/** Chấm một mã theo số liệu mới hơn danh sách chung, giữ nguyên mặt bằng của thị trường */
export const evaluateOne = (evaluation: MarketEvaluation, c: CompactCompany, price: Num, riskFree: number): Evaluated => evaluate(factsOf(c, price), evaluation.grouping.sectorOf(c), evaluation, riskFree);
