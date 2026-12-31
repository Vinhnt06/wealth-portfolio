'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  ColorType,
  IChartApi,
  LineSeries,
  HistogramSeries,
  CandlestickData,
  LineData,
  HistogramData,
  Time,
  LineStyle,
} from 'lightweight-charts';
import { X, Sparkle, CaretDown, Minus } from '@phosphor-icons/react';
import { calculateRSTemplate, RSTemplateDataset } from '../utils/rsIndicators';
import { useSubChartFeed } from '../hooks/useSubChartFeed';

export type RSTemplateViewMode = 'all' | 'rs_line' | 'mansfield' | 'oneil';

export interface RSCrosshairData {
  x: number | null;
  time: Time | null;
  dateStr: string | null;
  rs?: number;
  ma50?: number;
  mansfield?: number;
  oneil?: number;
}

interface RSTemplateSubChartProps {
  stockCandles: CandlestickData<Time>[];
  mainChart: IChartApi | null;
  onClose: () => void;
  selectedSymbol: string;
  /** Khung thời gian của stockCandles; nến mã so sánh tải đúng khung này */
  resolution: string;
  initialView?: RSTemplateViewMode;
  onCrosshairChange?: (data: RSCrosshairData | null) => void;
  /** Mã so sánh khác VNINDEX (tài sản quốc tế, lấy từ Yahoo Finance); null = không có mã so sánh */
  benchmark?: { symbol: string; label: string } | null;
}

function getTimeKey(t: Time | null | undefined): string {
  if (t === null || t === undefined) return '';
  if (typeof t === 'string' || typeof t === 'number') return String(t);
  if (typeof t === 'object' && 'year' in t) {
    const bd = t as { year: number; month: number; day: number };
    return `${bd.year}-${String(bd.month).padStart(2, '0')}-${String(bd.day).padStart(2, '0')}`;
  }
  return String(t);
}

function formatDate(t: Time | null): string {
  if (!t) return '';
  if (typeof t === 'string') {
    const parts = t.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return t;
  }
  if (typeof t === 'number') {
    return new Date(t * 1000).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'Asia/Ho_Chi_Minh',
    });
  }
  if (typeof t === 'object' && t !== null && 'year' in t) {
    const y = (t as any).year;
    const m = String((t as any).month).padStart(2, '0');
    const d = String((t as any).day).padStart(2, '0');
    return `${d}/${m}/${y}`;
  }
  return String(t);
}

// Nến mã so sánh theo từng mã và khung. Giữ 60 giây để cây nến cuối của chỉ số không cũ hơn nến của cổ phiếu.
const BENCH_TTL_MS = 60_000;
const benchCache = new Map<string, { at: number; candles: CandlestickData<Time>[] }>();
const benchPromise = new Map<string, Promise<CandlestickData<Time>[]>>();
/** Số ngày tải cho khung trong ngày, khớp với biểu đồ chính; khung ngày trở lên lấy toàn bộ lịch sử */
const INTRADAY_DAYS: Record<string, number> = { '1m': 2, '5m': 5, '15m': 14, '1h': 60 };

async function fetchBenchCandles(symbol: string, resolution: string, isVn: boolean): Promise<CandlestickData<Time>[]> {
  const key = `${symbol}_${resolution}`;
  const hit = benchCache.get(key);
  if (hit && Date.now() - hit.at < BENCH_TTL_MS) return hit.candles;
  const pending = benchPromise.get(key);
  if (pending) return pending;

  const isIntraday = resolution in INTRADAY_DAYS;
  const url = isVn
    ? `/api/market/history?symbol=${symbol}&resolution=${resolution}&days=${INTRADAY_DAYS[resolution] ?? 0}`
    : `/api/global/history?symbol=${encodeURIComponent(symbol)}&res=${resolution}`;
  const p = fetch(url)
    .then((res) => res.json())
    .then((json) => {
      const rows = isVn ? json.data : json.data?.candles;
      if (!json.success || !Array.isArray(rows) || rows.length === 0) return hit?.candles ?? [];
      const candles: CandlestickData<Time>[] = rows.map((c: { time: number; open: number; high: number; low: number; close: number }) => ({
        time: (isIntraday
          ? c.time
          : new Date(c.time * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })) as unknown as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      candles.sort((a, b) => (a.time > b.time ? 1 : -1));
      const unique = candles.filter((item, idx, arr) => idx === 0 || item.time !== arr[idx - 1].time);
      benchCache.set(key, { at: Date.now(), candles: unique });
      return unique;
    })
    .catch((err) => {
      console.error('[RSTemplate] Failed to fetch benchmark candles:', err);
      return hit?.candles ?? [];
    })
    .finally(() => {
      benchPromise.delete(key);
    });
  benchPromise.set(key, p);
  return p;
}

export const RSTemplateSubChart: React.FC<RSTemplateSubChartProps> = ({
  stockCandles,
  mainChart,
  onClose,
  selectedSymbol,
  resolution,
  initialView = 'all',
  onCrosshairChange,
  benchmark,
}) => {
  // undefined = cổ phiếu VN (so với VNINDEX)
  const isVnBench = benchmark === undefined;
  const benchSymbol = isVnBench ? 'VNINDEX' : benchmark?.symbol ?? null;
  const benchLabel = benchmark === undefined ? 'VNINDEX' : benchmark?.label ?? '';
  const containerWrapperRef = useRef<HTMLDivElement>(null);
  const containerPane1Ref = useRef<HTMLDivElement>(null);
  const containerPane2Ref = useRef<HTMLDivElement>(null);
  const containerPane3Ref = useRef<HTMLDivElement>(null);

  const chartPane1Ref = useRef<IChartApi | null>(null);
  const chartPane2Ref = useRef<IChartApi | null>(null);
  const chartPane3Ref = useRef<IChartApi | null>(null);

  // Series instances for coordinate calculations
  const seriesRsRef = useRef<any>(null);
  const seriesMa50Ref = useRef<any>(null);
  const seriesMansfieldRef = useRef<any>(null);
  const seriesOneilRef = useRef<any>(null);

  const benchKey = `${benchSymbol ?? ''}|${resolution}|${isVnBench}`;
  const [bench, setBench] = useState<{ key: string; candles: CandlestickData<Time>[] } | null>(null);
  // Chỉ báo đang tải khi đổi chỉ số so sánh hoặc đổi khung, không phải sau mỗi nến
  const isLoading = bench?.key !== benchKey;
  const benchCandles = isLoading ? null : bench.candles;
  // Không có chỉ số để so thì để trống, đừng giữ số của mã trước
  const dataset = useMemo<RSTemplateDataset | null>(
    () => (benchCandles?.length && stockCandles.length ? calculateRSTemplate(stockCandles, benchCandles, resolution) : null),
    [benchCandles, stockCandles, resolution],
  );
  const [activeView, setActiveView] = useState<RSTemplateViewMode>(initialView);
  const [isCollapsed, setIsCollapsed] = useState(false);

  // Sync activeView with initialView prop changes
  useEffect(() => {
    if (initialView) {
      setActiveView(initialView);
    }
  }, [initialView]);

  // Live Hover Inspection Values
  const [hoverValues, setHoverValues] = useState<{
    rs?: number;
    ma50?: number;
    mansfield?: number;
    oneil?: number;
  }>({});

  // Overlay state for Synchronized Crosshair Guide Line & Marker Dots
  const [crosshairPos, setCrosshairPos] = useState<{
    x: number;
    dateStr: string;
    dots: { id: string; y: number; color: string }[];
  } | null>(null);

  // O(1) Lookup Maps keyed by normalized timeKey
  const lookupMaps = useMemo(() => {
    const rsMap = new Map<string, number>();
    const ma50Map = new Map<string, number>();
    const mansfieldMap = new Map<string, number>();
    const oneilMap = new Map<string, number>();

    if (dataset) {
      dataset.rsPoints.forEach((p) => {
        const k = getTimeKey(p.time);
        if (p.rs !== undefined) rsMap.set(k, p.rs);
        if (p.ma50 !== undefined) ma50Map.set(k, p.ma50);
      });
      dataset.mansfieldPoints.forEach((p) => {
        if (p.value !== undefined) mansfieldMap.set(getTimeKey(p.time), p.value);
      });
      dataset.oneilPoints.forEach((p) => {
        if (p.score !== undefined) oneilMap.set(getTimeKey(p.time), p.score);
      });
    }

    return { rsMap, ma50Map, mansfieldMap, oneilMap };
  }, [dataset]);

  // 1. Fetch VNINDEX
  useEffect(() => {
    let isCancelled = false;
    (benchSymbol ? fetchBenchCandles(benchSymbol, resolution, isVnBench) : Promise.resolve([] as CandlestickData<Time>[])).then((candles) => {
      if (!isCancelled) setBench((b) => (b?.key === benchKey && b.candles === candles ? b : { key: benchKey, candles }));
    });
    return () => {
      isCancelled = true;
    };
  }, [stockCandles, selectedSymbol, benchSymbol, isVnBench, resolution, benchKey]);

  // Nến hoặc mã đổi thì các ô số trở về nến cuối
  useEffect(() => {
    setCrosshairPos(null);
    setHoverValues(
      dataset
        ? { rs: dataset.currentRS, ma50: dataset.currentMA50, mansfield: dataset.currentMansfield, oneil: dataset.currentOneilScore }
        : {},
    );
  }, [dataset]);

  const { latestRef, feedsRef, chartsRef, feedingRef } = useSubChartFeed(
    mainChart,
    { dataset: dataset as RSTemplateDataset, lookupMaps, onCrosshairChange },
    dataset,
  );
  const hasData = !!dataset;

  // 2. Initialize and Synchronize Sub-Chart Panes
  useEffect(() => {
    if (!hasData || isCollapsed) return;
    const feeds: Array<() => void> = [];
    /** Nạp ngay và nạp lại mỗi khi có dữ liệu mới */
    const feed = (fn: () => void) => {
      fn();
      feeds.push(fn);
    };

    // Cleanup previous chart instances if any
    [chartPane1Ref, chartPane2Ref, chartPane3Ref].forEach((ref) => {
      if (ref.current) {
        ref.current.remove();
        ref.current = null;
      }
    });

    const commonOptions = {
      layout: {
        background: { type: ColorType.Solid, color: '#09090b' },
        textColor: '#71717a',
        fontSize: 10,
        fontFamily: 'JetBrains Mono, monospace',
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.03)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.03)' },
      },
      crosshair: {
        vertLine: {
          color: 'rgba(255, 255, 255, 0.25)',
          labelBackgroundColor: '#18181b',
        },
        horzLine: {
          color: 'rgba(255, 255, 255, 0.25)',
          labelBackgroundColor: '#18181b',
        },
      },
      timeScale: {
        visible: false,
        borderColor: 'rgba(255, 255, 255, 0.08)',
        // Khung nhìn theo biểu đồ chính, không tự trượt khi có nến mới
        shiftVisibleRangeOnNewBar: false,
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        alignLabels: true,
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
    };

    const subCharts: IChartApi[] = [];
    let rsSeriesInstance: any = null;
    let ma50SeriesInstance: any = null;
    let mansfieldSeriesInstance: any = null;
    let oneilSeriesInstance: any = null;

    const paneHeight = activeView === 'all' ? 72 : 105;

    // ── PANE 1: RS Line vs VNINDEX (with MA50) ─────────────────────────
    if (activeView === 'all' || activeView === 'rs_line') {
      const c1 = containerPane1Ref.current;
      if (c1) {
        const width = c1.clientWidth || 600;
        const chart1 = createChart(c1, {
          ...commonOptions,
          width,
          height: paneHeight,
        });
        chartPane1Ref.current = chart1;
        subCharts.push(chart1);

        const refLineSeries = chart1.addSeries(LineSeries, {
          color: 'rgba(255, 255, 255, 0.15)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });

        const ma50Series = chart1.addSeries(LineSeries, {
          color: '#3b82f6',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: true,
          priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(1) },
          title: 'MA50',
        });

        const rsSeries = chart1.addSeries(LineSeries, {
          color: '#f59e0b',
          lineWidth: 2,
          priceLineVisible: true,
          lastValueVisible: true,
          priceLineColor: '#f59e0b',
          priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(1) },
          title: 'RS',
        });

        feed(() => {
          const { dataset } = latestRef.current;
          const rsLineData: LineData<Time>[] = dataset.rsPoints
            .filter((p) => p.rs !== undefined)
            .map((p) => ({ time: p.time, value: p.rs as number }));
          const ma50LineData: LineData<Time>[] = dataset.rsPoints
            .filter((p) => p.ma50 !== undefined)
            .map((p) => ({ time: p.time, value: p.ma50 as number }));

          // Đường mốc phủ mọi nến để khung này thẳng hàng với biểu đồ chính (đồng bộ theo số thứ tự nến)
          const refBaselineData: LineData<Time>[] = dataset.rsPoints.map((p) => ({ time: p.time, value: 100 }));
          refLineSeries.setData(refBaselineData);
          ma50Series.setData(ma50LineData);
          rsSeries.setData(rsLineData);
        });

        rsSeriesInstance = rsSeries;
        ma50SeriesInstance = ma50Series;
        seriesRsRef.current = rsSeries;
        seriesMa50Ref.current = ma50Series;
      }
    }

    // ── PANE 2: Mansfield RS (Stan Weinstein Histogram) ───────────────
    if (activeView === 'all' || activeView === 'mansfield') {
      const c2 = containerPane2Ref.current;
      if (c2) {
        const width = c2.clientWidth || 600;
        const chart2 = createChart(c2, {
          ...commonOptions,
          width,
          height: paneHeight,
        });
        chartPane2Ref.current = chart2;
        subCharts.push(chart2);

        const zeroRefSeries = chart2.addSeries(LineSeries, {
          color: 'rgba(255, 255, 255, 0.2)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });

        const mansfieldSeries = chart2.addSeries(HistogramSeries, {
          priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(2) },
          priceLineVisible: true,
          lastValueVisible: true,
          priceLineColor: '#2dd4bf',
          title: 'Mansfield',
        });

        feed(() => {
          const { dataset } = latestRef.current;
          const mansfieldData: HistogramData<Time>[] = dataset.mansfieldPoints
            .filter((p) => p.value !== undefined)
            .map((p) => ({ time: p.time, value: p.value as number, color: p.color }));

          const zeroLineData: LineData<Time>[] = dataset.mansfieldPoints.map((p) => ({ time: p.time, value: 0 }));
          zeroRefSeries.setData(zeroLineData);
          mansfieldSeries.setData(mansfieldData);
        });

        mansfieldSeriesInstance = mansfieldSeries;
        seriesMansfieldRef.current = mansfieldSeries;
      }
    }

    // ── PANE 3: RS Score (William O'Neil 1-99) ──────────────────────────
    if (activeView === 'all' || activeView === 'oneil') {
      const c3 = containerPane3Ref.current;
      if (c3) {
        const width = c3.clientWidth || 600;
        const chart3 = createChart(c3, {
          ...commonOptions,
          width,
          height: paneHeight,
          timeScale: {
            ...commonOptions.timeScale,
            visible: true,
          },
        });
        chartPane3Ref.current = chart3;
        subCharts.push(chart3);

        const line80 = chart3.addSeries(LineSeries, {
          color: 'rgba(16, 185, 129, 0.4)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });

        const line70 = chart3.addSeries(LineSeries, {
          color: 'rgba(245, 158, 11, 0.35)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });

        const line50 = chart3.addSeries(LineSeries, {
          color: 'rgba(255, 255, 255, 0.15)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          priceLineVisible: false,
          lastValueVisible: false,
        });

        const oneilSeries = chart3.addSeries(LineSeries, {
          color: '#fbbf24',
          lineWidth: 2,
          priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(0) },
          priceLineVisible: true,
          lastValueVisible: true,
          priceLineColor: '#fbbf24',
          title: 'RS Score',
        });

        feed(() => {
          const { dataset } = latestRef.current;
          const oneilLineData: LineData<Time>[] = dataset.oneilPoints
            .filter((p) => p.score !== undefined)
            .map((p) => ({ time: p.time, value: p.score as number }));
          line80.setData(dataset.oneilPoints.map((p) => ({ time: p.time, value: 80 })));
          line70.setData(dataset.oneilPoints.map((p) => ({ time: p.time, value: 70 })));
          line50.setData(dataset.oneilPoints.map((p) => ({ time: p.time, value: 50 })));
          oneilSeries.setData(oneilLineData);
        });

        oneilSeriesInstance = oneilSeries;
        seriesOneilRef.current = oneilSeries;
      }
    }

    if (subCharts.length === 0) return;
    feedsRef.current = feeds;
    chartsRef.current = subCharts;

    let isDisposed = false;
    let rafId: number | null = null;
    const cleanups: Array<() => void> = [];

    // ── Synchronization: Bidirectional TimeScale with Main Chart ───────
    let isSyncing = false;
    const syncTimeScale = (sourceChart: IChartApi, targets: (IChartApi | null)[]) => {
      const handler = (range: any) => {
        if (isDisposed || isSyncing || !range) return;
        if (feedingRef.current && sourceChart !== mainChart) return;
        isSyncing = true;
        targets.forEach((target) => {
          if (target && target !== sourceChart && !isDisposed) {
            try {
              target.timeScale().setVisibleLogicalRange(range);
            } catch {}
          }
        });
        isSyncing = false;
      };

      try {
        sourceChart.timeScale().subscribeVisibleLogicalRangeChange(handler);
        cleanups.push(() => {
          try {
            sourceChart.timeScale().unsubscribeVisibleLogicalRangeChange(handler);
          } catch {}
        });
      } catch {}
    };

    if (mainChart) {
      syncTimeScale(mainChart, subCharts);
      subCharts.forEach((sc) => syncTimeScale(sc, [mainChart, ...subCharts]));

      // Align initial logical range immediately
      rafId = requestAnimationFrame(() => {
        if (isDisposed) return;
        try {
          const mainRange = mainChart.timeScale().getVisibleLogicalRange();
          if (mainRange) {
            subCharts.forEach((sc) => {
              try {
                sc.timeScale().setVisibleLogicalRange(mainRange);
              } catch {}
            });
          }
        } catch {}
      });
    }

    // ── Synchronization: Crosshair Hover & Marker Dots ───────────────
    const handleCrosshairMove = (param: any) => {
      const { dataset, lookupMaps, onCrosshairChange } = latestRef.current;
      if (isDisposed || !containerWrapperRef.current) return;
      if (!param || !param.time) {
        setCrosshairPos(null);
        if (dataset) {
          setHoverValues({
            rs: dataset.currentRS,
            ma50: dataset.currentMA50,
            mansfield: dataset.currentMansfield,
            oneil: dataset.currentOneilScore,
          });
        }
        if (onCrosshairChange) onCrosshairChange(null);
        return;
      }

      // 1. Get exact snapped bar-center pixel X so marker dots sit squarely on the indicator curve
      let pixelX: number | null = null;
      const refChart = subCharts[0] || mainChart;
      if (refChart) {
        try {
          const snappedX = refChart.timeScale().timeToCoordinate(param.time);
          if (snappedX !== null && !isNaN(snappedX)) {
            pixelX = snappedX;
          }
        } catch {}
      }
      if (pixelX === null && param.point && typeof param.point.x === 'number') {
        pixelX = param.point.x;
      }

      if (pixelX === null || pixelX < 0) {
        setCrosshairPos(null);
        if (onCrosshairChange) onCrosshairChange(null);
        return;
      }

      // 2. Extract values in O(1) from lookupMaps
      const tKey = getTimeKey(param.time);
      const rsVal = lookupMaps.rsMap.get(tKey);
      const ma50Val = lookupMaps.ma50Map.get(tKey);
      const mansfieldVal = lookupMaps.mansfieldMap.get(tKey);
      const oneilVal = lookupMaps.oneilMap.get(tKey);

      setHoverValues({
        rs: rsVal,
        ma50: ma50Val,
        mansfield: mansfieldVal,
        oneil: oneilVal,
      });

      // 3. Compute Y coordinates for all indicator marker dots
      const dots: { id: string; y: number; color: string }[] = [];
      const wrapperRect = containerWrapperRef.current.getBoundingClientRect();

      const computeDot = (
        container: HTMLDivElement | null,
        series: any,
        val: number | undefined,
        id: string,
        color: string
      ) => {
        if (!container || !series || typeof val !== 'number') return;
        try {
          const coord = series.priceToCoordinate(val);
          if (coord !== null && !isNaN(coord)) {
            const cRect = container.getBoundingClientRect();
            const yOffset = cRect.top - wrapperRect.top;
            dots.push({ id, y: yOffset + coord, color });
          }
        } catch {}
      };

      if (activeView === 'all' || activeView === 'rs_line') {
        computeDot(containerPane1Ref.current, seriesRsRef.current, rsVal, 'rs_line', '#f59e0b');
        computeDot(containerPane1Ref.current, seriesMa50Ref.current, ma50Val, 'ma50_line', '#3b82f6');
      }
      if (activeView === 'all' || activeView === 'mansfield') {
        const mColor = (mansfieldVal ?? 0) >= 0 ? '#2dd4bf' : '#f43f5e';
        computeDot(containerPane2Ref.current, seriesMansfieldRef.current, mansfieldVal, 'mansfield_dot', mColor);
      }
      if (activeView === 'all' || activeView === 'oneil') {
        computeDot(containerPane3Ref.current, seriesOneilRef.current, oneilVal, 'oneil_dot', '#fbbf24');
      }

      const dateStr = formatDate(param.time);
      setCrosshairPos({
        x: pixelX,
        dateStr,
        dots,
      });

      if (onCrosshairChange) {
        onCrosshairChange({
          x: pixelX,
          time: param.time,
          dateStr,
          rs: rsVal,
          ma50: ma50Val,
          mansfield: mansfieldVal,
          oneil: oneilVal,
        });
      }
    };

    subCharts.forEach((sc) => {
      try {
        sc.subscribeCrosshairMove(handleCrosshairMove);
        cleanups.push(() => {
          try {
            sc.unsubscribeCrosshairMove(handleCrosshairMove);
          } catch {}
        });
      } catch {}
    });

    if (mainChart) {
      try {
        mainChart.subscribeCrosshairMove(handleCrosshairMove);
        cleanups.push(() => {
          try {
            mainChart.unsubscribeCrosshairMove(handleCrosshairMove);
          } catch {}
        });
      } catch {}
    }

    // Resize Observer for mounted panes
    const firstContainer = containerPane1Ref.current || containerPane2Ref.current || containerPane3Ref.current;
    let resizeObserver: ResizeObserver | null = null;
    if (firstContainer) {
      resizeObserver = new ResizeObserver((entries) => {
        if (isDisposed) return;
        for (const entry of entries) {
          const w = entry.contentRect.width;
          if (w > 0) {
            subCharts.forEach((sc) => {
              if (!isDisposed) {
                try {
                  sc.applyOptions({ width: w });
                } catch {}
              }
            });
            if (mainChart && !isDisposed) {
              try {
                const range = mainChart.timeScale().getVisibleLogicalRange();
                if (range) {
                  subCharts.forEach((sc) => {
                    try {
                      sc.timeScale().setVisibleLogicalRange(range);
                    } catch {}
                  });
                }
              } catch {}
            }
          }
        }
      });
      resizeObserver.observe(firstContainer);
    }

    return () => {
      isDisposed = true;
      feedsRef.current = [];
      chartsRef.current = [];
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      cleanups.forEach((cleanup) => cleanup());
      subCharts.forEach((sc) => {
        try {
          sc.remove();
        } catch {}
      });
      chartPane1Ref.current = null;
      chartPane2Ref.current = null;
      chartPane3Ref.current = null;
    };
  }, [hasData, mainChart, activeView, isCollapsed, latestRef, feedsRef, chartsRef, feedingRef]);

  // Status badges & Consensus Calculation
  const isAboveMA50 = (hoverValues.rs ?? 0) >= (hoverValues.ma50 ?? 0);
  const isMansfieldPositive = (hoverValues.mansfield ?? 0) >= 0;
  const isLeaderOneil = (hoverValues.oneil ?? 50) >= 80;
  const isStrongOneil = (hoverValues.oneil ?? 50) >= 70;
  const isOneilBull = (hoverValues.oneil ?? 50) >= 70;

  const rsFactors = [
    { id: 'rs_line', name: 'RS > MA50', bull: isAboveMA50, desc: isAboveMA50 ? 'VƯỢT MA50' : 'DƯỚI MA50' },
    { id: 'mansfield', name: 'MANSFIELD RS', bull: isMansfieldPositive, desc: isMansfieldPositive ? 'OUTPERFORM' : 'UNDERPERFORM' },
    { id: 'oneil', name: "O'NEIL SCORE", bull: isOneilBull, desc: isLeaderOneil ? 'RS ≥ 80' : isStrongOneil ? 'RS ≥ 70' : 'RS < 70' },
  ].filter((f) => f.id !== 'oneil' || hoverValues.oneil !== undefined); // khung trong ngày không có điểm RS
  const rsBullCount = rsFactors.filter((f) => f.bull).length;

  const rsVerdictText =
    rsBullCount === rsFactors.length
      ? 'SIÊU DẪN DẮT'
      : rsBullCount === 2
      ? 'MẠNH HƠN THỊ TRƯỜNG'
      : rsBullCount === 1
      ? 'PHÂN HOÁ'
      : 'YẾU HƠN THỊ TRƯỜNG';

  const rsVerdictClass =
    rsBullCount === rsFactors.length
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.2)]'
      : rsBullCount === 2
      ? 'bg-teal-500/15 text-teal-300 border-teal-500/40'
      : rsBullCount === 1
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
      : 'bg-rose-500/15 text-rose-300 border-rose-500/40';

  return (
    <div className="w-full border-t border-zinc-800/80 bg-zinc-950 flex flex-col relative shrink-0 select-none">
      {/* ── Top Header Toolbar ────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-3 py-1 bg-zinc-900/90 border-b border-zinc-800/80 text-[11px] font-mono">
        {/* Left: Title + Consensus Badge + Telemetry */}
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <Sparkle className="w-3.5 h-3.5 text-amber-400 shrink-0" weight="fill" />
            <span className="font-bold text-zinc-100 uppercase tracking-wider text-xs">
              {activeView === 'all'
                ? '⚡ SỨC MẠNH GIÁ RS'
                : activeView === 'rs_line'
                ? `⚡ RS LINE VS ${benchLabel}`
                : activeView === 'mansfield'
                ? '⚡ MANSFIELD RS HISTOGRAM'
                : '⚡ O\'NEIL RS SCORE (1-99)'}
            </span>
          </div>

          {/* Consensus Count Badge */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold border tabular-nums ${rsVerdictClass}`}
              title="Đánh giá tổng quan độ đồng thuận của 3 chỉ báo sức mạnh giá RS (RS Line, Mansfield RS, O'Neil Score)"
            >
              ĐỒNG THUẬN: {rsBullCount}/{rsFactors.length} CHỈ BÁO TĂNG • {rsVerdictText}
            </span>

            {/* 3-Factor Signal Matrix Strip (Desktop) */}
            <div className="hidden xl:flex items-center divide-x divide-zinc-800 border border-zinc-800 bg-zinc-950 rounded text-[9.5px] tabular-nums">
              {rsFactors.map((f) => (
                <span
                  key={f.id}
                  className={`px-1.5 py-0.5 font-semibold ${f.bull ? 'text-emerald-400' : 'text-rose-400'}`}
                  title={`${f.name}: ${f.desc}`}
                >
                  {f.name} {f.bull ? '▲' : '▼'}
                </span>
              ))}
            </div>
          </div>

          {/* Quick Telemetry Summary when in single-pane or collapsed */}
          <div className="hidden 2xl:flex items-center gap-2 ml-1 text-[10.5px]">
            {(activeView === 'all' || activeView === 'rs_line') && (
              <span className="text-amber-400 font-bold">
                RS: {hoverValues.rs !== undefined ? hoverValues.rs.toFixed(1) : '--'}
                <span className="text-blue-400 font-normal ml-1">
                  (MA50: {hoverValues.ma50 !== undefined ? hoverValues.ma50.toFixed(1) : '--'})
                </span>
              </span>
            )}
            {(activeView === 'all' || activeView === 'mansfield') && (
              <span className={`font-bold ${isMansfieldPositive ? 'text-teal-400' : 'text-teal-600'}`}>
                Mansfield: {hoverValues.mansfield !== undefined ? `${hoverValues.mansfield > 0 ? '+' : ''}${hoverValues.mansfield.toFixed(2)}` : '--'}
              </span>
            )}
            {(activeView === 'all' || activeView === 'oneil') && (
              <span className="text-yellow-400 font-bold">
                RS Score: {hoverValues.oneil !== undefined ? hoverValues.oneil.toFixed(0) : '--'}
              </span>
            )}
          </div>
        </div>

        {/* Center: View Switcher Pills */}
        <div className="flex items-center gap-1">
          <span className="text-zinc-500 text-[9.5px] uppercase font-bold mr-1 hidden md:inline">Chế độ:</span>
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'rs_line', label: 'RS Line' },
              { id: 'mansfield', label: 'Mansfield' },
              { id: 'oneil', label: 'RS Score' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveView(tab.id);
                setIsCollapsed(false);
              }}
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all ${
                activeView === tab.id
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Right: Minimize & Close Controls */}
        <div className="flex items-center gap-1.5 ml-2">
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded transition-colors cursor-pointer"
            title={isCollapsed ? 'Mở rộng đồ thị RS' : 'Thu gọn đồ thị RS để phóng to chart chính'}
          >
            {isCollapsed ? <CaretDown size={14} /> : <Minus size={14} />}
          </button>
          <button
            onClick={onClose}
            className="p-1 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded transition-colors cursor-pointer"
            title="Đóng Template RS"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* ── Sub-Chart Body ────────────────────────────────────────────── */}
      {isCollapsed ? null : isLoading ? (
        <div className="h-[120px] w-full flex items-center justify-center text-xs font-mono text-zinc-500 animate-pulse">
          Đang đồng bộ nến VN-INDEX và tính toán bộ chỉ báo RS Template...
        </div>
      ) : (
        <div ref={containerWrapperRef} className="flex flex-col divide-y divide-zinc-800/60 relative">
          {/* PANE 1: RS Line vs VNINDEX (with MA50) */}
          {(activeView === 'all' || activeView === 'rs_line') && (
            <div className="w-full flex flex-col bg-zinc-950/60">
              <div className="flex items-center justify-between px-3 py-0.5 text-[10.5px] font-mono bg-zinc-900/40">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                  <span className="font-bold text-zinc-200 text-xs">Đường RS so với {benchLabel}</span>
                  <span className="text-amber-400 font-bold ml-1">
                    RS: {hoverValues.rs !== undefined ? hoverValues.rs.toFixed(1) : '--'}
                  </span>
                  <span className="text-blue-400 font-bold ml-1">
                    MA50: {hoverValues.ma50 !== undefined ? hoverValues.ma50.toFixed(1) : '--'}
                  </span>
                </div>
                <div>
                  <span
                    className={`text-[9.5px] px-2 py-0.2 rounded font-bold border ${
                      isAboveMA50
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                    }`}
                  >
                    {isAboveMA50 ? '▲ VƯỢT MA50 (DẪN DẮT)' : '▼ DƯỚI MA50'}
                  </span>
                </div>
              </div>
              <div ref={containerPane1Ref} className={`w-full ${activeView === 'all' ? 'h-[72px]' : 'h-[105px]'}`} />
            </div>
          )}

          {/* PANE 2: Mansfield RS (Stan Weinstein Histogram) */}
          {(activeView === 'all' || activeView === 'mansfield') && (
            <div className="w-full flex flex-col bg-zinc-950/60">
              <div className="flex items-center justify-between px-3 py-0.5 text-[10.5px] font-mono bg-zinc-900/40">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-teal-400 shrink-0" />
                  <span className="font-bold text-zinc-200 text-xs">Mansfield RS</span>
                  <span className={`font-bold ml-1 ${isMansfieldPositive ? 'text-teal-400' : 'text-teal-600'}`}>
                    Mansfield:{' '}
                    {hoverValues.mansfield !== undefined
                      ? `${hoverValues.mansfield > 0 ? '+' : ''}${hoverValues.mansfield.toFixed(2)}`
                      : '--'}
                  </span>
                </div>
                <div>
                  <span
                    className={`text-[9.5px] px-2 py-0.2 rounded font-bold border ${
                      isMansfieldPositive
                        ? 'bg-teal-500/15 text-teal-300 border-teal-500/30'
                        : 'bg-zinc-800 text-zinc-400 border-zinc-700/50'
                    }`}
                  >
                    {isMansfieldPositive ? `★ OUTPERFORM ${benchLabel}` : `UNDERPERFORM ${benchLabel}`}
                  </span>
                </div>
              </div>
              <div ref={containerPane2Ref} className={`w-full ${activeView === 'all' ? 'h-[72px]' : 'h-[105px]'}`} />
            </div>
          )}

          {/* PANE 3: RS Score (William O'Neil 1-99) */}
          {(activeView === 'all' || activeView === 'oneil') && (
            <div className="w-full flex flex-col bg-zinc-950/60">
              <div className="flex items-center justify-between px-3 py-0.5 text-[10.5px] font-mono bg-zinc-900/40">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-yellow-400 shrink-0" />
                  <span className="font-bold text-zinc-200 text-xs" title="Ước tính từ chênh lệch so với chỉ số. Thứ hạng chính xác trong cả rổ là cột RS ở bộ lọc Minervini.">RS Score (ước tính)</span>
                  <span className="text-yellow-400 font-bold ml-1">
                    Score: {hoverValues.oneil !== undefined ? hoverValues.oneil.toFixed(0) : '--'}
                  </span>
                </div>
                <div>
                  <span
                    className={`text-[9.5px] px-2 py-0.2 rounded font-bold border ${
                      isLeaderOneil
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : (hoverValues.oneil ?? 50) >= 70
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-zinc-800 text-zinc-400 border-zinc-700/50'
                    }`}
                  >
                    {isLeaderOneil
                      ? 'RẤT MẠNH (RS ≥ 80)'
                      : (hoverValues.oneil ?? 50) >= 70
                      ? 'MẠNH (RS ≥ 70)'
                      : hoverValues.oneil === undefined
                      ? 'CHỈ CÓ TỪ KHUNG NGÀY'
                      : 'BÌNH THƯỜNG'}
                  </span>
                </div>
              </div>
              <div ref={containerPane3Ref} className={`w-full ${activeView === 'all' ? 'h-[72px]' : 'h-[105px]'}`} />
            </div>
          )}

          {/* ── SYNCHRONIZED SVG OVERLAY: VERTICAL GUIDELINE & MARKER DOTS ── */}
          {crosshairPos && (
            <>
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none z-30"
                style={{ overflow: 'visible' }}
              >
                {/* Vertical Dashed Guideline */}
                <line
                  x1={crosshairPos.x}
                  y1={0}
                  x2={crosshairPos.x}
                  y2="100%"
                  stroke="rgba(255, 255, 255, 0.38)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />

                {/* Marker Dots on each Indicator */}
                {crosshairPos.dots.map((dot) => (
                  <g key={dot.id}>
                    <circle
                      cx={crosshairPos.x}
                      cy={dot.y}
                      r={4.5}
                      fill={dot.color}
                      opacity={0.28}
                    />
                    <circle
                      cx={crosshairPos.x}
                      cy={dot.y}
                      r={2.75}
                      fill={dot.color}
                      stroke="#ffffff"
                      strokeWidth={1}
                    />
                  </g>
                ))}
              </svg>

              {/* Bottom Date Pill anchored cleanly on the Time Axis Bar */}
              {crosshairPos.dateStr && (
                <div
                  className="absolute bottom-0.5 z-30 pointer-events-none -translate-x-1/2 px-1.5 py-0.5 rounded-sm bg-[#18181b] border border-zinc-600 text-[9.5px] font-mono font-semibold text-zinc-100 tabular-nums whitespace-nowrap"
                  style={{ left: crosshairPos.x }}
                >
                  {crosshairPos.dateStr}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
