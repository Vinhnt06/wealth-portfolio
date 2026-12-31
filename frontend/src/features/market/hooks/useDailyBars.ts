'use client';

import { useEffect, useState } from 'react';
import { isMarketTradingSession } from '../utils/marketHours';
import type { DayBar } from '../utils/timeframes';

const REFRESH_MS = 60_000;

/** Toàn bộ nến ngày của một mã, tự làm mới mỗi phút trong phiên; null khi chưa nạp xong */
export function useDailyBars(symbol: string): DayBar[] | null {
  const [state, setState] = useState<{ symbol: string; bars: DayBar[] } | null>(null);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/market/history?symbol=${encodeURIComponent(symbol)}&resolution=1D&days=0`);
        const json = await res.json();
        if (stop || !json.success || !Array.isArray(json.data)) return;
        const bars: DayBar[] = json.data.map((c: { time: number; open: number; high: number; low: number; close: number }) => ({
          time: new Date((c.time + 7 * 3600) * 1000).toISOString().slice(0, 10),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));
        setState({ symbol, bars });
      } catch {
        // giữ bản đang có
      }
    };
    load();
    const timer = setInterval(() => {
      if (!document.hidden && isMarketTradingSession()) load();
    }, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [symbol]);

  return state && state.symbol === symbol ? state.bars : null;
}
