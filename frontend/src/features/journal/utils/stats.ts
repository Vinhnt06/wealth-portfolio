/** Thống kê để rút bài học — module thuần, chỉ tính trên các vòng đã đóng (trừ lãi chốt theo tháng). */
import type { Cycle, Ledger } from './ledger';

export interface TradeStats {
  count: number;
  wins: number;
  winRate: number;
  avgWinPct: number;
  avgLossPct: number;
  /** Lãi trung bình / lỗ trung bình (theo %) */
  payoff: number | null;
  /** Tổng lãi / tổng lỗ (đồng) */
  profitFactor: number | null;
  /** Kỳ vọng mỗi vòng, % */
  expectancyPct: number;
  avgHoldWin: number;
  avgHoldLoss: number;
  best: Cycle | null;
  worst: Cycle | null;
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function tradeStats(closed: Cycle[]): TradeStats {
  const wins = closed.filter((c) => c.realized > 0);
  const losses = closed.filter((c) => c.realized <= 0);
  const gain = wins.reduce((s, c) => s + c.realized, 0);
  const loss = -losses.reduce((s, c) => s + c.realized, 0);
  const avgWinPct = avg(wins.map((c) => c.returnPct ?? 0));
  const avgLossPct = avg(losses.map((c) => c.returnPct ?? 0));
  const sorted = [...closed].sort((a, b) => (b.returnPct ?? 0) - (a.returnPct ?? 0));
  return {
    count: closed.length,
    wins: wins.length,
    winRate: closed.length ? (wins.length / closed.length) * 100 : 0,
    avgWinPct,
    avgLossPct,
    payoff: wins.length && losses.length && avgLossPct !== 0 ? avgWinPct / Math.abs(avgLossPct) : null,
    profitFactor: loss > 0 ? gain / loss : null,
    expectancyPct: avg(closed.map((c) => c.returnPct ?? 0)),
    avgHoldWin: avg(wins.map((c) => c.holdingDays)),
    avgHoldLoss: avg(losses.map((c) => c.holdingDays)),
    best: sorted[0] ?? null,
    worst: sorted.length ? sorted[sorted.length - 1] : null,
  };
}

export interface GroupRow {
  key: string;
  count: number;
  winRate: number;
  pnl: number;
  avgPct: number;
}

/** Gộp theo nhãn (kiểu vào lệnh, cảm xúc, lỗi). Một vòng có thể thuộc nhiều nhãn. */
export function groupBy(closed: Cycle[], keys: (c: Cycle) => string[]): GroupRow[] {
  const map = new Map<string, Cycle[]>();
  for (const c of closed) {
    for (const k of new Set(keys(c).filter(Boolean))) {
      const list = map.get(k);
      if (list) list.push(c);
      else map.set(k, [c]);
    }
  }
  return [...map]
    .map(([key, list]) => ({
      key,
      count: list.length,
      winRate: (list.filter((c) => c.realized > 0).length / list.length) * 100,
      pnl: list.reduce((s, c) => s + c.realized, 0),
      avgPct: avg(list.map((c) => c.returnPct ?? 0)),
    }))
    .sort((a, b) => b.pnl - a.pnl);
}

export const mistakesOf = (c: Cycle) => c.trades.flatMap((t) => t.mistakes);

/** Lãi/lỗ đã chốt theo tháng (bán + cổ tức tiền) */
export function realizedByMonth(ledger: Ledger): { month: string; pnl: number }[] {
  const map = new Map<string, number>();
  const add = (date: string, v: number) => map.set(date.slice(0, 7), (map.get(date.slice(0, 7)) ?? 0) + v);
  for (const c of ledger.cycles) {
    for (const s of c.sells) add(s.date, s.pnl);
    for (const t of c.trades) if (t.side === 'DIV_CASH') add(t.tradeDate, Math.round(t.quantity * t.price * 1000) - t.tax - t.fee);
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([month, pnl]) => ({ month, pnl }));
}
