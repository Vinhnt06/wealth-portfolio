'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Globe, Target, TrendUp } from '@phosphor-icons/react';
import { useMarketStore, type GlobalAsset } from '../store/marketStore';
import { GLOBAL_KIND_LABEL, GLOBAL_PRESETS } from '../constants/globalAssets';
import { evaluateLongTerm, type Candle, type LtVerdict } from '../utils/shortTermTemplate';
import { ShortTermTemplateCard } from './ShortTermTemplateCard';
import { MarketCandleChart } from './MarketCandleChart';
import { measureGlobalMinervini } from '../utils/globalMinervini';

/** Mã so sánh cho RS: cổ phiếu, chỉ số, hàng hóa so với S&P 500; crypto so với Bitcoin */
function benchmarkFor(a: GlobalAsset): { symbol: string; label: string } | null {
  if (a.kind === 'crypto') return a.symbol === 'BTC-USD' ? { symbol: '^GSPC', label: 'S&P 500' } : { symbol: 'BTC-USD', label: 'Bitcoin' };
  return a.symbol === '^GSPC' ? null : { symbol: '^GSPC', label: 'S&P 500' };
}

interface GlobalData {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  price: number | null;
  updatedAt: string | null;
  candles: Candle[];
}


const digits = (p: number) => (p < 1 ? 6 : p < 10 ? 4 : 2);
const num = (v: number, d = 2) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });
const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? '--' : `${v >= 0 ? '+' : ''}${num(v, 1)}%`);
const dateKey = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);


const LT: Record<LtVerdict, { text: string; tone: string; note: string }> = {
  STRONG: { text: 'XU HƯỚNG TĂNG MẠNH', tone: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', note: 'MA50 > MA150 > MA200, MA200 đi lên và giá cách đỉnh 52 tuần không quá 10%.' },
  UP: { text: 'XU HƯỚNG TĂNG', tone: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300', note: 'Giá trên MA200 đang đi lên, nhưng chưa đủ cả ba đường trung bình xếp tăng hoặc còn xa đỉnh.' },
  MIXED: { text: 'CHƯA RÕ XU HƯỚNG', tone: 'border-amber-500/40 bg-amber-500/10 text-amber-300', note: 'Giá và MA200 chưa cùng chiều.' },
  DOWN: { text: 'XU HƯỚNG GIẢM', tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300', note: 'Giá dưới MA200 và MA200 đang đi xuống.' },
  NO_DATA: { text: 'CHƯA ĐỦ DỮ LIỆU', tone: 'border-zinc-700 bg-zinc-900/70 text-zinc-400', note: 'Cần ít nhất khoảng 1 năm dữ liệu.' },
};


/** Xem và đánh giá tài sản quốc tế: biểu đồ, xu hướng dài hạn, template ngắn hạn */
export const GlobalAssetView: React.FC = () => {
  const asset = useMarketStore((s) => s.globalAsset);
  const openGlobalAsset = useMarketStore((s) => s.openGlobalAsset);
  const [res, setRes] = useState<{ symbol: string; data: GlobalData | null } | null>(null);
  const [bench, setBench] = useState<{ symbol: string; candles: Candle[] } | null>(null);

  const current: GlobalAsset = asset ?? { symbol: 'GC=F', name: 'Vàng', kind: 'commodity' };
  const benchmark = benchmarkFor(current);

  const benchSymbol = benchmark?.symbol ?? null;
  useEffect(() => {
    if (!benchSymbol) return;
    let alive = true;
    fetch(`/api/global/history?symbol=${encodeURIComponent(benchSymbol)}&range=5y`)
      .then((r) => r.json())
      .then((j) => alive && j.success && setBench({ symbol: benchSymbol, candles: j.data.candles }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [benchSymbol]);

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
  const benchCandles = benchmark && bench?.symbol === benchmark.symbol ? bench.candles : null;
  const mm = useMemo(
    () =>
      data
        ? measureGlobalMinervini(data.candles, {
            barsPerYear: current.kind === 'crypto' ? 365 : 252,
            benchmark: benchCandles,
            benchmarkLabel: benchmark?.label,
          })
        : null,
    [data, benchCandles, benchmark?.label, current.kind]
  );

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

        {error ? (
          <div className="p-8 text-center text-xs text-zinc-400">Chưa lấy được dữ liệu của {current.symbol}. Thử lại sau.</div>
        ) : (
          // Biểu đồ đầy đủ như cổ phiếu VN: MA, Bollinger, SuperTrend, Fibo, Volume Profile, RSI, MACD, MCDX, RS…
          <MarketCandleChart
            key={current.symbol}
            global={{ symbol: current.symbol, name: data?.name ?? current.name, exchange: data?.exchange, benchmark }}
          />
        )}
        <div className="px-4 py-2 text-[10px] text-zinc-500 border-t border-zinc-800/80">
          Nguồn: Yahoo Finance{data?.updatedAt ? ` · cập nhật ${new Date(data.updatedAt).toLocaleString('vi-VN')}` : ''}. Có thể trễ so với giá thực.
        </div>
      </section>

      {mm && (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-amber-400" />
              <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-zinc-100">Đo Minervini (Trend Template)</h3>
            </div>
            <span
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono font-bold ${
                mm.passed === 8 ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : mm.passed >= 6 ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-zinc-700 bg-zinc-900/70 text-zinc-300'
              }`}
            >
              ĐẠT {mm.passed}/{mm.measurable}
              {mm.passed === 8 ? ' · ĐỦ CHUẨN STAGE 2' : ''}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {mm.criteria.map((c, i) => (
              <div key={i} className="flex gap-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5">
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-zinc-950 ${
                    c.ok === null ? 'bg-zinc-600' : c.ok ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                >
                  {c.ok === null ? '?' : c.ok ? '✓' : '✕'}
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-zinc-200">
                    {i + 1}. {c.label}
                  </div>
                  <div className="text-[11px] text-zinc-400 tabular-nums">{c.detail}</div>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-zinc-500">
            Chỉ để xem, không đưa vào bộ lọc. Tiêu chí 8 so với {benchmark?.label ?? 'mã so sánh'} thay cho xếp hạng RS trong rổ Việt Nam.
            {current.kind === 'crypto' ? ' Crypto tính 1 năm = 365 nến.' : ''}
          </p>
        </section>
      )}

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
