/** Vị thế đang giữ: định giá theo giá gần nhất và kèm nhận định trong ngày. */
import { calculateSuperTrend, DEFAULT_SUPERTREND_SETTINGS } from '../../market/utils/superTrend';
import { buildStPlan, type StPlanState } from '../../market/utils/superTrendPlan';
import { isBarStillOpen } from '../../market/utils/liveCandle';
import type { MarketData } from '../hooks/useMarketData';
import type { StopMove, SymbolPlan } from '../types';
import type { Cycle } from './ledger';
import { dailySignal, type DailySignal } from './signals';
import { movesOf } from './stopMove';

export interface Position {
  cycle: Cycle;
  symbol: string;
  price: number;
  /** false = chưa có giá thị trường, đang tạm dùng giá khớp gần nhất */
  hasPrice: boolean;
  dayChangePct: number | null;
  marketValue: number;
  unrealized: number;
  unrealizedPct: number;
  weightPct: number;
  stopLoss: number | null;
  target: number | null;
  signal: DailySignal;
  /** Đường SuperTrend ngày khi đang xu hướng tăng, nghìn đồng */
  stLine: number | null;
  /** SuperTrend đã đóng cửa đảo xuống và chưa đảo lại; `line` là đường bị thủng, null khi không xác định được */
  stSell: { date: string; close: number; line: number | null } | null;
  /** Các lần dời cắt lỗ trong vòng đang giữ, cũ trước */
  stopMoves: StopMove[];
}

const LEVEL_ORDER = { ACT: 0, WATCH: 1, HOLD: 2 };

export function buildPositions(open: Cycle[], data: MarketData, plans: SymbolPlan[], moves: StopMove[], minRR: number): Position[] {
  const planMap = new Map(plans.map((p) => [p.symbol, p]));
  const valued = open.map((cycle) => {
    const bars = data.prices[cycle.symbol] ?? [];
    const last = bars[bars.length - 1];
    const lastFill = [...cycle.trades].reverse().find((t) => t.side === 'BUY' || t.side === 'SELL');
    const price = last?.close ?? lastFill?.price ?? cycle.avgCost;
    return { cycle, bars, price, marketValue: Math.round(cycle.qtyOpen * price * 1000) };
  });
  const total = valued.reduce((s, v) => s + v.marketValue, 0);

  return valued
    .map(({ cycle, bars, price, marketValue }) => {
      const plan = planMap.get(cycle.symbol);
      const stopLoss = plan ? plan.stopLoss : cycle.initialStop;
      const target = plan ? plan.target : cycle.initialTarget;
      const weightPct = total > 0 ? (marketValue / total) * 100 : 0;

      let stState: StPlanState | null = null;
      let stLine: number | null = null;
      let stSell: Position['stSell'] = null;
      if (bars.length >= 60) {
        const result = calculateSuperTrend(bars as never, DEFAULT_SUPERTREND_SETTINGS);
        if (result) {
          stState = buildStPlan(result, bars, null, isBarStillOpen(bars[bars.length - 1].time, '1D')).state;
          if (result.currentTrend === 1 && result.currentValue > 0) stLine = result.currentValue;
          const s = result.activeSignal;
          if (stState === 'OUT' && s?.type === 'SELL') {
            const { date, close } = bars[s.candleIndex];
            const line = result.bands[s.candleIndex - 1].stValue;
            stSell = { date, close, line: close < line ? line : null };
          }
        }
      }
      const ma50 = bars.length >= 50 ? bars.slice(-50).reduce((s, b) => s + b.close, 0) / 50 : null;
      const prev = bars[bars.length - 2];

      const unrealized = marketValue - cycle.costOpen;
      return {
        cycle,
        symbol: cycle.symbol,
        price,
        hasPrice: bars.length > 0,
        dayChangePct: prev ? (price / prev.close - 1) * 100 : null,
        marketValue,
        unrealized,
        unrealizedPct: cycle.costOpen > 0 ? (unrealized / cycle.costOpen) * 100 : 0,
        weightPct,
        stopLoss,
        target,
        stLine,
        stSell,
        stopMoves: movesOf(moves, cycle.symbol, cycle.openDate),
        signal: dailySignal({
          price,
          avgCost: cycle.avgCost,
          stopLoss,
          initialStop: cycle.initialStop,
          target,
          weightPct,
          positions: open.length,
          stState,
          ma50,
          sectorTone: data.meta[cycle.symbol]?.tone ?? null,
          market: data.market,
          minRR,
        }),
      };
    })
    .sort((a, b) => LEVEL_ORDER[a.signal.level] - LEVEL_ORDER[b.signal.level] || b.marketValue - a.marketValue);
}
