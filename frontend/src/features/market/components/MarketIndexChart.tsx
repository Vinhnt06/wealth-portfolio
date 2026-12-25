'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  createChart,
  ColorType,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  IChartApi,
  ISeriesApi,
  Time
} from 'lightweight-charts';
import { TrendUp, ChartLine, Eye, EyeSlash, ArrowsOutSimple, SquaresFour, ArrowsOut, ArrowsIn } from '@phosphor-icons/react';
import { useMarketStore } from '../store/marketStore';

const INDEX_CONFIG: Record<string, { name: string; exchange: string }> = {
  VNINDEX: { name: 'VN-INDEX', exchange: 'HOSE' },
  VN30: { name: 'VN30-INDEX', exchange: 'HOSE' },
  UPCOM: { name: 'UPCOM-INDEX', exchange: 'UPCOM' },
};

export const MarketIndexChart: React.FC = () => {
  const { selectedIndexSymbol, setSelectedIndexSymbol, indexes } = useMarketStore();
  const [viewGridMode, setViewGridMode] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const fullWrapperRef = useRef<HTMLDivElement>(null);

  const activeIndexKey = INDEX_CONFIG[selectedIndexSymbol] ? selectedIndexSymbol : 'VNINDEX';
  const activeCfg = INDEX_CONFIG[activeIndexKey];
  const liveIndex = indexes[activeIndexKey];
  const currentVal = liveIndex?.value ?? 0;
  const currentChg = liveIndex?.change ?? 0;
  const currentPct = liveIndex?.changePercent ?? 0;

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ma20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ma50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  const [timeframe, setTimeframe] = useState<'3M' | '6M' | '1Y' | 'ALL'>('1Y');
  const [showMA20, setShowMA20] = useState(true);
  const [showMA50, setShowMA50] = useState(true);
  const [hoveredData, setHoveredData] = useState<{
    open?: number;
    high?: number;
    low?: number;
    close?: number;
    changePct?: number;
  } | null>(null);

  // Fullscreen / True Expand Handler
  const toggleFullscreen = async () => {
    const el = fullWrapperRef.current;
    if (!el) return;

    try {
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        } else if ((el as any).webkitRequestFullscreen) {
          await (el as any).webkitRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as any).webkitExitFullscreen) {
          await (document as any).webkitExitFullscreen();
        }
      }
    } catch {
      // Fallback
    }

    setIsExpanded((prev) => {
      const next = !prev;
      setTimeout(() => {
        if (chartRef.current && chartContainerRef.current) {
          chartRef.current.applyOptions({
            width: chartContainerRef.current.clientWidth,
            height: chartContainerRef.current.clientHeight,
          });
          chartRef.current.timeScale().fitContent();
        }
      }, 100);
      return next;
    });
  };

  // Sync fullscreen change & Esc key
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      setIsExpanded(isFs);
      setTimeout(() => {
        if (chartRef.current && chartContainerRef.current) {
          chartRef.current.applyOptions({
            width: chartContainerRef.current.clientWidth,
            height: chartContainerRef.current.clientHeight,
          });
          chartRef.current.timeScale().fitContent();
        }
      }, 100);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        setIsExpanded(false);
        setTimeout(() => {
          if (chartRef.current && chartContainerRef.current) {
            chartRef.current.applyOptions({
              width: chartContainerRef.current.clientWidth,
              height: chartContainerRef.current.clientHeight,
            });
            chartRef.current.timeScale().fitContent();
          }
        }, 100);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!chartContainerRef.current) return;
    const container = chartContainerRef.current;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: '#09090b' },
        textColor: '#71717a',
        fontSize: 11,
        fontFamily: 'JetBrains Mono, monospace',
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.03)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.03)' },
      },
      crosshair: {
        vertLine: { color: '#10b981', labelBackgroundColor: '#18181b' },
        horzLine: { color: '#10b981', labelBackgroundColor: '#18181b' },
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        alignLabels: true,
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        timeVisible: true,
      },
      width: container.clientWidth,
      height: 420,
    });

    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#f43f5e',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#f43f5e',
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });
    candleSeriesRef.current = candleSeries;

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    volumeSeriesRef.current = volumeSeries;

    const ma20Series = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 2,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      title: 'MA20',
    });
    ma20SeriesRef.current = ma20Series;

    const ma50Series = chart.addSeries(LineSeries, {
      color: '#06b6d4',
      lineWidth: 2,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      title: 'MA50',
    });
    ma50SeriesRef.current = ma50Series;

    let isMounted = true;
    const fetchRealCandles = async () => {
      try {
        const days = timeframe === '3M' ? 90 : timeframe === '6M' ? 180 : timeframe === '1Y' ? 365 : 1825;
        const res = await fetch(`/api/market/history?symbol=${activeIndexKey}&resolution=1D&days=${days}`);
        const json = await res.json();
        if (!isMounted || !chartRef.current || !json.success || !Array.isArray(json.data) || json.data.length === 0) return;

        const rawData = json.data;
        const candles = rawData.map((item: any) => {
          const timeStr = new Date(item.time * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
          return {
            time: timeStr as Time,
            open: item.open,
            high: item.high,
            low: item.low,
            close: item.close,
          };
        });

        const volumes = rawData.map((item: any) => {
          const timeStr = new Date(item.time * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
          return {
            time: timeStr as Time,
            value: item.volume || 0,
            color: item.close >= item.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(244, 63, 94, 0.35)',
          };
        });

        const ma20: { time: Time; value: number }[] = [];
        const ma50: { time: Time; value: number }[] = [];

        for (let i = 0; i < candles.length; i++) {
          if (i >= 19) {
            const sum20 = candles.slice(i - 19, i + 1).reduce((acc: number, c: any) => acc + c.close, 0);
            ma20.push({ time: candles[i].time, value: Math.round((sum20 / 20) * 100) / 100 });
          }
          if (i >= 49) {
            const sum50 = candles.slice(i - 49, i + 1).reduce((acc: number, c: any) => acc + c.close, 0);
            ma50.push({ time: candles[i].time, value: Math.round((sum50 / 50) * 100) / 100 });
          }
        }

        if (!isMounted || !chartRef.current) return;
        try {
          candleSeries.setData(candles);
          volumeSeries.setData(volumes);
          if (showMA20) ma20Series.setData(ma20);
          if (showMA50) ma50Series.setData(ma50);
          chart.timeScale().fitContent();
        } catch {
          // Chart might already be disposed
        }
      } catch (err) {
        console.error('Failed to load real index candles:', err);
      }
    };

    fetchRealCandles();

    chart.subscribeCrosshairMove((param) => {
      if (!isMounted || !param.time || !param.seriesData) {
        setHoveredData(null);
        return;
      }
      try {
        const c = param.seriesData.get(candleSeries) as any;
        if (c) {
          // So với giá đóng cửa phiên trước, giống % của chỉ số trên bảng giá
          const prev = param.logical != null && param.logical >= 1 ? (candleSeries.dataByIndex(param.logical - 1) as { close?: number } | null) : null;
          const base = prev?.close ?? c.open;
          const changePct = base ? ((c.close - base) / base) * 100 : 0;
          setHoveredData({
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            changePct,
          });
        }
      } catch {
        // Disposed guard
      }
    });

    const handleResize = () => {
      if (container && chartRef.current) {
        try {
          chart.applyOptions({
            width: container.clientWidth,
            height: container.clientHeight,
          });
        } catch {}
      }
    };

    window.addEventListener('resize', handleResize);

    return () => {
      isMounted = false;
      window.removeEventListener('resize', handleResize);
      try {
        chart.remove();
      } catch {}
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ma20SeriesRef.current = null;
      ma50SeriesRef.current = null;
    };
  }, [timeframe, showMA20, showMA50, activeIndexKey]);

  const isPositive = currentChg >= 0;

  return (
    <div
      ref={fullWrapperRef}
      className={`border border-zinc-800/80 shadow-2xl backdrop-blur-xl relative overflow-hidden transition-all duration-200 flex flex-col ${
        isExpanded
          ? 'fixed inset-0 z-[99999] w-screen h-screen rounded-none p-4 !bg-zinc-950 justify-between'
          : 'bg-zinc-950/90 rounded-2xl p-4 sm:p-5'
      }`}
    >
      {/* Chart Control Ribbon Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3 mb-3">
        {/* Index Selector Tabs */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 bg-zinc-900/90 p-1 rounded-xl border border-zinc-800">
            {Object.entries(INDEX_CONFIG).map(([key, cfg]) => {
              const isSelected = activeIndexKey === key;
              return (
                <button
                  key={key}
                  onClick={() => setSelectedIndexSymbol(key)}
                  className={`px-3 py-1.5 text-xs font-mono font-bold rounded-lg transition-all ${
                    isSelected
                      ? 'bg-emerald-500 text-zinc-950 shadow-md font-extrabold'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60'
                  }`}
                >
                  {cfg.name}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono font-black text-lg text-zinc-100">
              {currentVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-xs font-mono font-bold border ${
                isPositive
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
              }`}
            >
              {isPositive ? '+' : ''}{currentChg.toFixed(2)} ({isPositive ? '+' : ''}{currentPct.toFixed(2)}%)
            </span>
          </div>
        </div>

        {/* Indicator toggles, Timeframe selector & Fullscreen Button */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-zinc-900/80 p-1 rounded-xl border border-zinc-800">
            <button
              onClick={() => setShowMA20(!showMA20)}
              className={`flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold rounded-lg transition-colors ${
                showMA20 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {showMA20 ? <Eye size={12} /> : <EyeSlash size={12} />}
              <span>MA20</span>
            </button>
            <button
              onClick={() => setShowMA50(!showMA50)}
              className={`flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold rounded-lg transition-colors ${
                showMA50 ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {showMA50 ? <Eye size={12} /> : <EyeSlash size={12} />}
              <span>MA50</span>
            </button>
          </div>

          <div className="flex items-center bg-zinc-900/80 p-1 rounded-xl border border-zinc-800">
            {(['3M', '6M', '1Y', 'ALL'] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`px-2.5 py-1 text-[10px] font-mono font-bold rounded-lg transition-all ${
                  timeframe === tf
                    ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <button
            onClick={() => chartRef.current?.timeScale().fitContent()}
            className="p-1.5 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded-xl border border-zinc-800"
            title="Căn chỉnh dữ liệu nến vừa khung (Fit Content)"
          >
            <ArrowsOutSimple size={14} />
          </button>

          <button
            onClick={toggleFullscreen}
            title={isExpanded ? 'Thu nhỏ biểu đồ (Esc)' : 'Phóng to toàn bộ màn hình'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-mono font-semibold transition-all ${
              isExpanded
                ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20 font-bold'
                : 'bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-emerald-400 hover:border-emerald-500/40'
            }`}
          >
            {isExpanded ? (
              <>
                <ArrowsIn size={14} weight="bold" />
                <span>Thu nhỏ</span>
              </>
            ) : (
              <>
                <ArrowsOut size={14} weight="bold" />
                <span className="hidden sm:inline">Toàn màn hình</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Crosshair Inspection Bar */}
      {hoveredData && (
        <div className="flex flex-wrap items-center gap-4 px-3 py-1.5 mb-2 bg-zinc-900/50 border border-zinc-800/60 rounded-xl text-[11px] font-mono text-zinc-400">
          <div>O: <span className="text-zinc-200 font-bold">{hoveredData.open?.toFixed(2)}</span></div>
          <div>H: <span className="text-emerald-400 font-bold">{hoveredData.high?.toFixed(2)}</span></div>
          <div>L: <span className="text-rose-400 font-bold">{hoveredData.low?.toFixed(2)}</span></div>
          <div>C: <span className="text-zinc-100 font-bold">{hoveredData.close?.toFixed(2)}</span></div>
          {hoveredData.changePct !== undefined && (
            <div className={hoveredData.changePct >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
              {hoveredData.changePct >= 0 ? '+' : ''}{hoveredData.changePct.toFixed(2)}%
            </div>
          )}
        </div>
      )}

      {/* Main Chart Canvas (Fixed Full-Height or Full-Screen) */}
      <div className={`w-full rounded-xl overflow-hidden flex-1 ${
        isExpanded ? 'h-[calc(100vh-140px)] min-h-0' : 'h-[420px] min-h-[420px]'
      }`}>
        <div ref={chartContainerRef} className="w-full h-full min-h-0" />
      </div>
    </div>
  );
};
