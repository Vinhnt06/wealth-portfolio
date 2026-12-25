/** Phân tích cơ bản của một mã: báo cáo lấy trực tiếp, mặt bằng ngành lấy từ data/fundamentalsUniverse.json. */
import bondDb from '../data/bondYield10Y.json';
import universe from '../data/fundamentalsUniverse.json';
import type { IndustryTree } from '../fundamentals/industries';
import { evaluateMarket, evaluateOne, type Evaluated, type MarketEvaluation } from '../fundamentals/market';
import type { FundamentalsPayload, PeerRow } from '../fundamentals/payload';
import { median } from '../fundamentals/facts';
import { fetchClosingPrices, fetchCompany } from '../fundamentals/source';
import { toCompact } from '../fundamentals/statements';
import type { CompactCompany } from '../fundamentals/types';

const COMPANIES = universe.companies as unknown as CompactCompany[];
const INDUSTRIES = universe.industries as IndustryTree;
const LISTED = new Map(COMPANIES.map((c) => [c.s, c]));
const RISK_FREE = Number(bondDb.points[bondDb.points.length - 1][1]);
const PRICE_TTL_MS = 30 * 60_000;
const RETRY_MS = 2 * 60_000;
const PEER_ROWS = 60;

interface MarketSnapshot {
  until: number;
  prices: Map<string, number>;
  evaluation: MarketEvaluation;
}
let market: MarketSnapshot | null = null;
let pending: Promise<MarketSnapshot> | null = null;

/** Điểm của cả thị trường theo giá đóng cửa gần nhất, nhớ 30 phút */
function getMarket(): Promise<MarketSnapshot> {
  if (market && Date.now() < market.until) return Promise.resolve(market);
  pending ??= fetchClosingPrices()
    .catch(() => null)
    .then((fresh) => {
      const usable = fresh !== null && fresh.size > 1000;
      const prices = usable ? fresh : market?.prices ?? new Map<string, number>();
      const evaluation = !usable && market ? market.evaluation : evaluateMarket(COMPANIES, (c) => prices.get(c.s) ?? null, INDUSTRIES, RISK_FREE);
      market = { until: Date.now() + (usable ? PRICE_TTL_MS : RETRY_MS), prices, evaluation };
      return market;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

const rankOf = (list: Evaluated[], symbol: string, total: number) => {
  const others = list.filter((e) => e.facts.c.s !== symbol);
  return { pos: others.filter((e) => e.score.total > total).length + 1, total: others.length + 1 };
};

function peerRow(e: Evaluated): PeerRow {
  const { facts: f, score, valuation } = e;
  const r = (v: number | null, d = 1) => (v === null ? null : Number(v.toFixed(d)));
  return {
    s: f.c.s,
    n: f.c.n ?? f.c.s,
    ex: f.c.ex ?? '',
    mcap: r(f.mcap, 0),
    pe: r(f.pe),
    pb: r(f.pb, 2),
    roe: r(f.roe[4]),
    nm: r(f.nm[4]),
    de: r(f.de[4], 2),
    revG: r(f.revG),
    npG: r(f.npG),
    total: Number(score.total.toFixed(1)),
    grade: score.grade,
    upside: r(valuation.upside, 0),
  };
}

/** null: mã không có báo cáo tài chính (chứng quyền, ETF, mã mới lên sàn…) */
export async function getFundamentals(symbol: string): Promise<{ payload: FundamentalsPayload; complete: boolean } | null> {
  const listed = LISTED.get(symbol);
  const [{ prices, evaluation }, detail] = await Promise.all([getMarket(), fetchCompany(symbol, listed?.n ?? symbol).catch(() => null)]);
  const live = detail ? toCompact(detail.record) : null;
  const compact = live ? { ...live, n: listed?.n, ex: listed?.ex, i: listed?.i, sh: live.sh ?? listed?.sh ?? null } : listed;
  if (!compact) return null;

  const closePrice = prices.get(symbol) ?? null;
  const own = evaluateOne(evaluation, compact, closePrice, RISK_FREE);
  const everyone = [...evaluation.bySymbol.values()];
  const group = (evaluation.grouping.members.get(own.sector) ?? []).map((c) => evaluation.bySymbol.get(c.s) as Evaluated);
  const rows = [own, ...group.filter((e) => e.facts.c.s !== symbol)]
    .sort((a, b) => (b.facts.mcap ?? 0) - (a.facts.mcap ?? 0))
    .filter((e, i) => i < PEER_ROWS || e === own)
    .map(peerRow);
  return {
    complete: detail !== null && !detail.partial && prices.size > 0,
    payload: {
      symbol,
      name: listed?.n ?? symbol,
      exchange: listed?.ex ?? '',
      sector: own.sector,
      closePrice,
      compact,
      record: detail?.record ?? null,
      high52: detail?.high52 ?? null,
      low52: detail?.low52 ?? null,
      volume20: detail?.volume20 ?? null,
      history: detail?.history ?? [],
      partial: detail?.partial ?? true,
      peers: evaluation.peers.get(own.sector)!,
      sectorScore: {
        groups: Object.fromEntries(own.score.groups.map(({ id }) => [id, median(group.map((e) => e.score.groups.find((g) => g.id === id)?.score))])),
        total: median(group.map((e) => e.score.total)),
      },
      ranks: own.ranks,
      marketRank: rankOf(everyone, symbol, own.score.total),
      sectorRank: rankOf(group, symbol, own.score.total),
      peerRows: rows,
      riskFree: RISK_FREE,
      universeDate: universe.updated,
    },
  };
}
