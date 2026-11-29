'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createChart, ColorType, CandlestickSeries, LineSeries, HistogramSeries, type IChartApi, type Time } from 'lightweight-charts';
import { Globe, TrendUp } from '@phosphor-icons/react';
import { useMarketStore, type GlobalAsset } from '../store/marketStore';
import { GLOBAL_KIND_LABEL, GLOBAL_PRESETS } from '../constants/globalAssets';
import { evaluateLongTerm, type Candle, type LtVerdict } from '../utils/shortTermTemplate';
import { ShortTermTemplateCard } from './ShortTermTemplateCard';

interface GlobalData {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  price: number | null;
  updatedAt: string | null;
  candles: Candle[];
}

const RANGES = [
  { key: '6m', label: '6T', days: 182 },
  { key: '1y', label: '1N', days: 365 },
  { key: '2y', label: '2N', days: 730 },
  { key: '5y', label: '5N', days: 1826 },
] as const;

const digits = (p: number) => (p < 1 ? 6 : p < 10 ? 4 : 2);
const num = (v: number, d = 2) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });
const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? '--' : `${v >= 0 ? '+' : ''}${num(v, 1)}%`);
const dateKey = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

const sma = (a: number[], n: number) => a.map((_, i) => (i < n - 1 ? NaN : a.slice(i - n + 1, i + 1).reduce((s, x) => s + x, 0) / n));

const LT: Record<LtVerdict, { text: string; tone: string; note: string }> = {
  STRONG: { text: 'XU HƯỚNG TĂNG MẠNH', tone: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', note: 'MA50 > MA150 > MA200, MA200 đi lên và giá cách đỉnh 52 tuần không quá 10%.' },
  UP: { text: 'XU HƯỚNG TĂNG', tone: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300', note: 'Giá trên MA200 đang đi lên, nhưng chưa đủ cả ba đường trung bình xếp tăng hoặc còn xa đỉnh.' },
  MIXED: { text: 'CHƯA RÕ XU HƯỚNG', tone: 'border-amber-500/40 bg-amber-500/10 text-amber-300', note: 'Giá và MA200 chưa cùng chiều.' },
  DOWN: { text: 'XU HƯỚNG GIẢM', tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300', note: 'Giá dưới MA200 và MA200 đang đi xuống.' },
  NO_DATA: { text: 'CHƯA ĐỦ DỮ LIỆU', tone: 'border-zinc-700 bg-zinc-900/70 text-zinc-400', note: 'Cần ít nhất khoảng 1 năm dữ liệu.' },
};

const Chart: React.FC<{ candles: Candle[]; days: number }> = ({ candles, days }) => {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !candles.length) return;
    const chart = createChart(el, {
      layout: { background: { type: ColorType.Solid, color: '#09090b' }, textColor: '#71717a', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' },
      grid: { vertLines: { color: 'rgba(255,255,255,0.03)' }, horzLines: { color: 'rgba(255,255,255,0.03)' } },
      rightPriceScale: { borderColor: '#27272a' },
      timeScale: { borderColor: '#27272a' },
      autoSize: true,
    });
    chartRef.current = chart;
    const last = candles[candles.length - 1].close;
    const d = digits(last);
    const priceFormat = { type: 'price' as const, precision: d, minMove: 1 / 10 ** d };
    const time = (t: number) => dateKey(t) as Time;

    chart
      .addSeries(CandlestickSeries, { upColor: '#10b981', downColor: '#f43f5e', borderVisible: false, wickUpColor: '#10b981', wickDownColor: '#f43f5e', priceFormat })
      .setData(candles.map((c) => ({ time: time(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));

    const closes = candles.map((c) => c.close);
    for (const [n, color] of [[20, '#38bdf8'], [50, '#f59e0b'], [200, '#a1a1aa']] as const) {
      const m = sma(closes, n);
      chart
        .addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: `MA${n}` })
        .setData(candles.map((c, i) => ({ time: time(c.time), value: m[i] })).filter((p) => Number.isFinite(p.value)));
    }

    if (candles.some((c) => c.volume > 0)) {
      const vol = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'volume', lastValueVisible: false, priceLineVisible: false });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(candles.map((c) => ({ time: time(c.time), value: c.volume, color: c.close >= c.open ? 'rgba(16,185,129,0.35)' : 'rgba(244,63,94,0.35)' })));
    }
    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, [candles]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !candles.length) return;
    const to = candles[candles.length - 1].time;
    chart.timeScale().setVisibleRange({ from: dateKey(Math.max(candles[0].time, to - days * 86400)) as Time, to: dateKey(to) as Time });
  }, [candles, days]);

  return <div ref={ref} className="h-[420px] w-full" />;
};

/** Xem và đánh giá tài sản quốc tế: biểu đồ, xu hướng dài hạn, template ngắn hạn */
export const GlobalAssetView: React.FC = () => {
  const asset = useMarketStore((s) => s.globalAsset);
  const openGlobalAsset = useMarketStore((s) => s.openGlobalAsset);
  const [res, setRes] = useState<{ symbol: string; data: GlobalData | null } | null>(null);
  const [range, setRange] = useState<(typeof RANGES)[number]['key']>('1y');

  const current: GlobalAsset = asset ?? { symbol: 'GC=F', name: 'Vàng', kind: 'commodity' };

  useEffect(() => {
    let alive = true;
    const symbol = current.symbol;
    fetch(`/api/global/history?symbol=${encodeURIComponent(current.symbol)}&range=5y`)
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (!j.success) return setRes({ symbol, data: null });
        // một nến mỗi ngày, tăng dần
        const byDay = new Map<string, Candle>();
        for (const c of j.data.candles as Candle[]) byDay.set(dateKey(c.time), c);
        setRes({ symbol, data: { ...j.data, candles: [...byDay.values()].sort((a, b) => a.time - b.time) } });
      })
      .catch(() => alive && setRes({ symbol, data: null }));
    return () => {
      alive = false;
    };
  }, [current.symbol]);

  const loaded = res?.symbol === current.symbol ? res : null;
  const data = loaded?.data ?? null;
  const error = loaded !== null && data === null;
  const lt = useMemo(() => (data ? evaluateLongTerm(data.candles) : null), [data]);
  const candles = data?.candles ?? [];
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const price = last?.close ?? null;
  const chg = last && prev ? (last.close / prev.close - 1) * 100 : null;
  const d = price ? digits(price) : 2;
  const fmt = (v: number) => `${num(v, d)}${data?.currency ? ` ${data.currency}` : ''}`;
  const hasVolume = candles.slice(-30).some((c) => c.volume > 0);

  return (
    <div className="space-y-4">
      {/* Chọn nhanh */}
      <div className="flex flex-wrap gap-1.5">
        {GLOBAL_PRESETS.map((p) => (
          <button
            key={p.symbol}
            type="button"
            onClick={() => openGlobalAsset({ symbol: p.symbol, name: p.name, kind: p.kind })}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono transition-colors ${
              p.symbol === current.symbol ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200' : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-white'
            }`}
          >
            {p.name.split(' (')[0]}
          </button>
        ))}
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 p-4 border-b border-zinc-800/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-cyan-400" />
              <span className="font-mono text-sm font-black text-zinc-100">{current.symbol}</span>
              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 text-[9px] font-mono font-bold text-cyan-300">{GLOBAL_KIND_LABEL[current.kind]}</span>
              {data?.exchange && <span className="text-[10px] font-mono text-zinc-500">{data.exchange}</span>}
            </div>
            <div className="mt-0.5 truncate text-xs text-zinc-400">
              {current.name}
              {data?.name && data.name !== current.name ? <span className="text-zinc-500"> · {data.name}</span> : null}
            </div>
          </div>
          {price !== null && (
            <div className="text-right font-mono tabular-nums">
              <div className="text-xl font-black text-zinc-100">{fmt(price)}</div>
              <div className={`text-xs font-bold ${chg !== null && chg >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{pct(chg)} so với phiên trước</div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-2 text-[10px] font-mono text-zinc-500">
          <span className="flex gap-3">
            <span className="text-sky-400">MA20</span>
            <span className="text-amber-400">MA50</span>
            <span className="text-zinc-400">MA200</span>
          </span>
          <span className="flex gap-1">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRange(r.key)}
                className={`rounded px-2 py-0.5 ${range === r.key ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
              >
                {r.label}
              </button>
            ))}
          </span>
        </div>

        {error ? (
          <div className="p-8 text-center text-xs text-zinc-400">Chưa lấy được dữ liệu của {current.symbol}. Thử lại sau.</div>
        ) : !data ? (
          <div className="p-8 text-center text-xs text-zinc-500">Đang tải biểu đồ…</div>
        ) : (
          <Chart candles={candles} days={RANGES.find((r) => r.key === range)!.days} />
        )}
        <div className="px-4 py-2 text-[10px] text-zinc-500 border-t border-zinc-800/80">
          Nguồn: Yahoo Finance{data?.updatedAt ? ` · cập nhật ${new Date(data.updatedAt).toLocaleString('vi-VN')}` : ''}. Có thể trễ so với giá thực.
        </div>
      </section>

      {data && lt && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendUp className="h-4 w-4 text-emerald-400" />
                <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-zinc-100">Xu hướng dài hạn (vài tháng)</h3>
              </div>
              <span className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono font-bold ${LT[lt.verdict].tone}`}>{LT[lt.verdict].text}</span>
            </div>
            <p className="text-xs text-zinc-300">{LT[lt.verdict].note}</p>
            {lt.verdict !== 'NO_DATA' && price !== null && (
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums sm:grid-cols-3">
                {[
                  ['So với MA200', `${pct((price / lt.ma200 - 1) * 100)}`],
                  ['MA200', lt.ma200Rising ? 'đang đi lên' : 'đang đi xuống'],
                  ['Cách đỉnh 52 tuần', pct(lt.fromHigh)],
                  ['1 tháng', pct(lt.perf.m1)],
                  ['3 tháng', pct(lt.perf.m3)],
                  ['1 năm', pct(lt.perf.y1)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-2">
                    <div className="text-[10px] text-zinc-500">{k}</div>
                    <div className="font-bold text-zinc-100">{v}</div>
                  </div>
                ))}
              </div>
            )}
            <p className="text-[10px] text-zinc-500">Tiêu chí đo trên cổ phiếu Việt Nam, chưa kiểm chứng cho tài sản này.</p>
          </section>

          {hasVolume ? (
            <ShortTermTemplateCard candles={candles} fmtPrice={(v) => num(v, d)} untested />
          ) : (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 text-xs text-zinc-400">
              Nguồn không có khối lượng cho {current.symbol} nên không tính được template ngắn hạn.
            </section>
          )}
        </div>
      )}
    </div>
  );
};
