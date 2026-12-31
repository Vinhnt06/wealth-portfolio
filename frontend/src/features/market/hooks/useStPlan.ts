'use client';

import { useMemo } from 'react';
import { calculateSuperTrend, DEFAULT_SUPERTREND_SETTINGS } from '../utils/superTrend';
import { buildStPlan, type StPlan } from '../utils/superTrendPlan';
import { isBarStillOpen } from '../utils/liveCandle';
import { isLastWeekOpen, weeklySuperTrend, type DayBar } from '../utils/timeframes';
import { useMarketStore } from '../store/marketStore';

/** Điểm mua bán SuperTrend hiện tại của một mã theo giá đang khớp; null khi chưa đủ nến */
export function useStPlan(symbol: string, bars: DayBar[] | null): { plan: StPlan; weekUp: boolean | null } | null {
  const livePrice = useMarketStore((s) => s.ticks[symbol]?.price ?? 0);
  const result = useMemo(
    () => (bars && bars.length >= 60 ? calculateSuperTrend(bars as never, DEFAULT_SUPERTREND_SETTINGS) : null),
    [bars]
  );
  const weekUp = useMemo(() => (bars ? weeklySuperTrend(bars, isLastWeekOpen(bars))?.up ?? null : null), [bars]);
  if (!bars || !result) return null;
  return { plan: buildStPlan(result, bars, livePrice > 0 ? livePrice / 1000 : null, isBarStillOpen(bars[bars.length - 1].time, '1D')), weekUp };
}
