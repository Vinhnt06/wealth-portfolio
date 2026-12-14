'use client';

/** Nến ngày của một mã, đánh dấu các lần mua/bán và đường giá vốn, cắt lỗ, mục tiêu. */
import React, { useEffect, useRef } from 'react';
import { CandlestickSeries, createChart, createSeriesMarkers, LineStyle, type SeriesMarker, type Time } from 'lightweight-charts';
import type { Candle } from '../hooks/useMarketData';
import type { Trade } from '../types';
import { price, qty } from './ui';

export interface Level {
  title: string;
  value: number;
  color: string;
}

export function PriceChart({ candles, trades, levels }: { candles: Candle[]; trades: Trade[]; levels: Level[] }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current || candles.length === 0) return;
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#a1a1aa', fontSize: 11 },
      grid: { vertLines: { color: '#27272a' }, horzLines: { color: '#27272a' } },
      rightPriceScale: { borderColor: '#3f3f46' },
      timeScale: { borderColor: '#3f3f46' },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981', downColor: '#f43f5e', wickUpColor: '#10b981', wickDownColor: '#f43f5e', borderVisible: false,
    });
    series.setData(candles.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close })));

    const markers: SeriesMarker<Time>[] = trades
      .map((t) => {
        const bar = candles.find((c) => c.date >= t.tradeDate) ?? candles[candles.length - 1];
        const time = bar.time as Time;
        if (t.side === 'BUY') return { time, position: 'belowBar' as const, shape: 'arrowUp' as const, color: '#34d399', text: `M ${qty(t.quantity)} @ ${price(t.price)}` };
        if (t.side === 'SELL') return { time, position: 'aboveBar' as const, shape: 'arrowDown' as const, color: '#fb7185', text: `B ${qty(t.quantity)} @ ${price(t.price)}` };
        return { time, position: 'aboveBar' as const, shape: 'circle' as const, color: '#fbbf24', text: 'CT' };
      })
      .sort((a, b) => String(a.time).localeCompare(String(b.time)));
    createSeriesMarkers(series, markers);

    levels.forEach((l) => series.createPriceLine({ price: l.value, title: l.title, color: l.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true }));

    // Mặc định thấy từ trước lần giao dịch đầu tiên một đoạn
    const first = trades.length ? candles.findIndex((c) => c.date >= [...trades].map((t) => t.tradeDate).sort()[0]) : -1;
    const from = Math.max(0, Math.min(first < 0 ? candles.length : first - 30, candles.length - 120));
    chart.timeScale().setVisibleLogicalRange({ from, to: candles.length + 3 });

    return () => chart.remove();
  }, [candles, trades, levels]);

  return <div ref={ref} className="h-[360px] w-full" />;
}
