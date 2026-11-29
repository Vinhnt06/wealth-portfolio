'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Lightning } from '@phosphor-icons/react';
import {
  evaluateShortTerm,
  ST_BREAKOUT_LOOKBACK,
  ST_RSI_MIN,
  ST_STOP_PCT,
  ST_VOLUME_MULT,
  type Candle,
  type StCondition,
  type StStatus,
} from '../utils/shortTermTemplate';

const HEAD: Record<StStatus, { text: string; tone: string }> = {
  SIGNAL: { text: 'CÓ TÍN HIỆU MUA', tone: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  HOLD: { text: 'ĐANG TRONG LỆNH', tone: 'border-sky-500/40 bg-sky-500/10 text-sky-300' },
  WATCH: { text: 'CHỜ TÍN HIỆU', tone: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  NO_TREND: { text: 'KHÔNG GIAO DỊCH NGẮN HẠN', tone: 'border-zinc-700 bg-zinc-900/70 text-zinc-300' },
  NO_DATA: { text: 'CHƯA ĐỦ DỮ LIỆU', tone: 'border-zinc-700 bg-zinc-900/70 text-zinc-400' },
};

const day = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 10).split('-').reverse().join('/');
const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;

export interface ShortTermTemplateCardProps {
  candles: Candle[] | null;
  /** Nến VN-Index (chỉ cho cổ phiếu VN) */
  market?: Candle[] | null;
  fmtPrice: (v: number) => string;
  fmtVolume?: (v: number) => string;
  /** Ghi chú khi áp dụng cho tài sản chưa kiểm chứng */
  untested?: boolean;
}

const defaultVol = (v: number) =>
  v >= 1e6 ? `${(v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr` : `${Math.round(v / 1e3).toLocaleString('vi-VN')} k`;

/** Template giao dịch ngắn hạn: trạng thái hiện tại + điều kiện còn thiếu. Quy tắc và số kiểm chứng: utils/shortTermTemplate.ts */
export const ShortTermTemplateCard: React.FC<ShortTermTemplateCardProps> = ({
  candles,
  market = null,
  fmtPrice,
  fmtVolume = defaultVol,
  untested = false,
}) => {
  const ev = useMemo(() => (candles ? evaluateShortTerm(candles, market) : null), [candles, market]);

  if (!ev) return <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 text-xs text-zinc-500">Đang tính template ngắn hạn…</div>;
  const head = HEAD[ev.status];

  const label = (x: StCondition): { title: string; now: string } => {
    switch (x.key) {
      case 'trend':
        return {
          title: 'Xu hướng tăng: giá > MA50 > MA200',
          now: x.ok ? 'Đạt' : (x.value ?? 0) > (x.need ?? 0) ? 'Giá đã trên, nhưng MA50 còn dưới MA200' : `Giá cần trên ${fmtPrice(x.need ?? 0)}`,
        };
      case 'breakout':
        return { title: `Đóng cửa vượt đỉnh ${ST_BREAKOUT_LOOKBACK} phiên`, now: `Cần trên ${fmtPrice(x.need ?? 0)}` };
      case 'rsi':
        return { title: `RSI14 trên ${ST_RSI_MIN}`, now: `Hiện ${(x.value ?? 0).toFixed(0)}` };
      case 'volume':
        return { title: `Khối lượng ≥ ${ST_VOLUME_MULT.toLocaleString('vi-VN')} lần TB20`, now: `${fmtVolume(x.value ?? 0)} / cần ${fmtVolume(x.need ?? 0)}` };
      case 'market':
        return { title: 'VN-Index trên MA200', now: `${(x.value ?? 0).toLocaleString('vi-VN', { maximumFractionDigits: 0 })} / MA200 ${(x.need ?? 0).toLocaleString('vi-VN', { maximumFractionDigits: 0 })}` };
    }
  };

  let summary = '';
  if (ev.status === 'SIGNAL') {
    summary = `Đủ điều kiện phiên ${day(ev.time)}. Mua ở phiên kế tiếp; cắt lỗ nếu thủng giá mua ${ST_STOP_PCT}%, bán khi đóng cửa dưới MA20.`;
  } else if (ev.status === 'HOLD' && ev.open) {
    summary = `Lệnh mua ${day(ev.open.entryTime)} giá ${fmtPrice(ev.open.entry)}, hiện ${pct(ev.open.pct)}. Cắt lỗ ${fmtPrice(ev.open.stop)}; bán khi đóng cửa dưới MA20 (${fmtPrice(ev.ma20)}).`;
  } else if (ev.status === 'WATCH') {
    const miss = ev.conditions.filter((c) => !c.ok).length;
    summary = `Còn thiếu ${miss} điều kiện. Chỉ mua khi đủ tất cả trong cùng một phiên.`;
  } else if (ev.status === 'NO_TREND') {
    summary = 'Mã chưa ở xu hướng tăng nên template ngắn hạn không áp dụng.';
  } else {
    summary = 'Cần ít nhất 220 phiên giao dịch.';
  }

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lightning className="h-4 w-4 text-amber-400" />
          <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-zinc-100">Giao dịch ngắn hạn (vài tuần)</h3>
        </div>
        <span className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono font-bold ${head.tone}`}>{head.text}</span>
      </div>

      <p className="text-xs text-zinc-300">{summary}</p>

      {ev.status !== 'NO_DATA' && ev.status !== 'HOLD' && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {ev.conditions.map((c) => {
            const t = label(c);
            return (
              <div key={c.key} className="flex gap-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5">
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-zinc-950 ${c.ok ? 'bg-emerald-400' : 'bg-rose-400'}`}
                >
                  {c.ok ? '✓' : '✕'}
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-zinc-200">{t.title}</div>
                  <div className="text-[11px] text-zinc-400 tabular-nums">{t.now}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[10px] text-zinc-500">
        {untested
          ? 'Quy tắc đo trên cổ phiếu Việt Nam, chưa kiểm chứng cho tài sản này. '
          : 'Kiểm chứng 2017–2026 trên 153 mã: khoảng 4/10 lệnh thắng, lãi TB +18%, lỗ TB −6%, giữ khoảng 17 phiên. '}
        Không chốt lời cố định; để lệnh thắng chạy tới khi thủng MA20.
      </p>
    </section>
  );
};

const toCandles = (rows: unknown): Candle[] =>
  (Array.isArray(rows) ? rows : [])
    .map((r: Candle) => ({ time: Number(r.time), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume) }))
    .filter((r) => r.close > 0 && Number.isFinite(r.time))
    .sort((a, b) => a.time - b.time);

/** Bản cho cổ phiếu Việt Nam: tự tải nến của mã và VN-Index */
export const StockShortTermPanel: React.FC<{ symbol: string }> = ({ symbol }) => {
  const [res, setRes] = useState<{ symbol: string; candles: Candle[] | null; market: Candle[] | null; failed: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    const get = (s: string) =>
      fetch(`/api/market/history?symbol=${encodeURIComponent(s)}&resolution=1D&days=700`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => (j.success ? toCandles(j.data) : Promise.reject()));
    Promise.all([get(symbol), get('VNINDEX').catch(() => null)])
      .then(([c, m]) => alive && setRes({ symbol, candles: c, market: m, failed: false }))
      .catch(() => alive && setRes({ symbol, candles: null, market: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [symbol]);

  // Kết quả của mã cũ trong lúc tải mã mới coi như đang tải
  const cur = res?.symbol === symbol ? res : null;
  if (cur?.failed) return <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 text-xs text-zinc-400">Chưa tải được nến để tính template ngắn hạn.</div>;
  // Nến VN tính theo nghìn đồng
  return <ShortTermTemplateCard candles={cur?.candles ?? null} market={cur?.market ?? null} fmtPrice={(v) => Math.round(v * 1000).toLocaleString('vi-VN')} />;
};
