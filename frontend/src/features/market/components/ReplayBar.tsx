'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CandlestickData, IChartApi, Time } from 'lightweight-charts';
import { CaretDown, CaretLeft, CaretRight, CaretUp, FastForward, Pause, Play, X } from '@phosphor-icons/react';
import { confluenceTrendText } from '../utils/confluenceTrend';
import { EXIT_STOP_PCT } from '../utils/exitPlan';
import {
  flipAt,
  nextSignalShown,
  shownForDay,
  statsAt,
  type ReplayTracks,
  type StrategyId,
  type TradeStats,
} from '../utils/replay';

export const REPLAY_MIN_BARS = 30;
const SPEEDS = [1, 2, 5] as const;

const NAMES: Record<StrategyId, { name: string; rule: string }> = {
  supertrend: { name: 'SuperTrend', rule: 'Mua khi SuperTrend đảo lên, bán khi đảo xuống.' },
  confluence: { name: 'Hệ 5 chỉ báo', rule: 'Mua khi hiện TĂNG (khung ngày: đủ cả 3 khung), bán khi hết trạng thái đó.' },
  mcdx: { name: 'MCDX', rule: 'Mua khi Banker từ 10 trở lên (Mạnh), bán khi xuống dưới 10.' },
  minervini: { name: 'Minervini', rule: `Mua khi đủ 8/8 tiêu chí, bán khi đóng cửa dưới MA50 hoặc lỗ ${EXIT_STOP_PCT}%.` },
};

const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;
const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-300');

export function replayDateText(t: Time): string {
  if (typeof t === 'number') {
    return new Date(t * 1000).toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false,
    });
  }
  return String(t).split('-').reverse().join('/');
}

const btn =
  'h-9 min-w-9 px-2 sm:h-8 sm:min-w-8 inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors';

/** Bước 1: chọn ngày bắt đầu, bằng ô ngày hoặc bấm thẳng vào nến trên biểu đồ */
export function ReplayPicker({ candles, lastDay, onStart, onCancel }: {
  candles: CandlestickData<Time>[];
  /** Ngày đã tua lần trước, để thử lại mã khác cùng thời điểm */
  lastDay: string | null;
  onStart: (shown: number) => void;
  onCancel: () => void;
}) {
  const daily = typeof candles[0]?.time === 'string';
  const min = String(candles[REPLAY_MIN_BARS - 1]?.time ?? '');
  const max = String(candles[candles.length - 2]?.time ?? '');
  const yearsAgo = (n: number) => `${Number(max.slice(0, 4)) - n}${max.slice(4)}`;
  const [day, setDay] = useState(() => (lastDay && lastDay >= min && lastDay <= max ? lastDay : daily ? (yearsAgo(1) > min ? yearsAgo(1) : min) : ''));
  const start = (d: string) => onStart(shownForDay(candles, d));

  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-sky-500/30 bg-sky-500/10 text-xs text-zinc-200">
      <span className="font-semibold text-sky-300">Tua lại từ đâu?</span>
      <span className="text-zinc-300">Bấm vào một cây nến{daily ? ', hoặc chọn ngày:' : '.'}</span>
      {daily && (
        <>
          <input
            type="date"
            aria-label="Ngày bắt đầu tua"
            value={day}
            min={min}
            max={max}
            onChange={(e) => setDay(e.target.value)}
            className="h-9 sm:h-8 px-2 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 font-mono text-xs [color-scheme:dark]"
          />
          <button type="button" disabled={!day || day < min || day > max} onClick={() => start(day)} className="h-9 sm:h-8 px-3 rounded-lg bg-sky-500 text-zinc-950 font-bold hover:bg-sky-400 disabled:opacity-40">
            Bắt đầu
          </button>
          {[1, 3, 5].filter((n) => yearsAgo(n) > min).map((n) => (
            <button key={n} type="button" onClick={() => start(yearsAgo(n))} className={btn}>
              {n} năm trước
            </button>
          ))}
        </>
      )}
      <button type="button" onClick={onCancel} aria-label="Đóng chế độ tua lại" className={`${btn} ml-auto`}>
        <X size={14} />
      </button>
    </div>
  );
}

/** Lớp phủ lên vùng nến khi đang chọn điểm bắt đầu: phần sau con trỏ bị làm tối như sẽ bị che */
export function ReplayPickOverlay({ chart, candles, onStart }: {
  chart: IChartApi | null;
  candles: CandlestickData<Time>[];
  onStart: (shown: number) => void;
}) {
  const [x, setX] = useState<number | null>(null);
  const indexAt = (e: React.MouseEvent) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const logical = chart?.timeScale().coordinateToLogical(px);
    if (logical === null || logical === undefined) return null;
    return Math.max(REPLAY_MIN_BARS - 1, Math.min(candles.length - 2, Math.round(logical)));
  };
  return (
    <div
      data-testid="replay-pick"
      className="absolute inset-0 z-[25] cursor-crosshair"
      onMouseMove={(e) => {
        const i = indexAt(e);
        setX(i === null ? null : chart?.timeScale().logicalToCoordinate(i as never) ?? null);
      }}
      onMouseLeave={() => setX(null)}
      onClick={(e) => {
        const i = indexAt(e);
        if (i !== null) onStart(i + 1);
      }}
    >
      {x !== null && <div className="absolute inset-y-0 right-0 bg-zinc-950/70 border-l-2 border-sky-400 pointer-events-none" style={{ left: x }} />}
    </div>
  );
}

function FlipTag({ flip }: { flip: 'BUY' | 'SELL' }) {
  return (
    <span className={`shrink-0 px-1.5 rounded font-bold ${flip === 'BUY' ? 'bg-emerald-500 text-zinc-950' : 'bg-rose-500 text-white'}`}>
      {flip === 'BUY' ? 'MUA' : 'BÁN'}
    </span>
  );
}

function StatText({ s, full }: { s: TradeStats; full?: boolean }) {
  if (s.closed === 0 && s.openPct === null) return <span className="text-zinc-500">chưa có lệnh</span>;
  return (
    <span className="text-zinc-300">
      {s.closed > 0 && (
        <>
          thắng <strong className="text-zinc-100">{s.wins}/{s.closed}</strong>
          {full && <> ({Math.round((s.wins / s.closed) * 100)}%)</>}
          {full && <> · TB <strong className={tone(s.avgPct)}>{pct(s.avgPct)}</strong>/lệnh</>}
        </>
      )}
      {!full && s.closed > 0 && ' · '}
      {!full && <>tổng <strong className={tone(s.totalPct)}>{pct(s.totalPct)}</strong></>}
    </span>
  );
}

export function ReplayBar({ candles, start, shown, tracks, costPct, showOutsideNote, onSeek, onRepick, onExit }: {
  /** Toàn bộ nến; chỉ được đọc tới `shown − 1`, trừ việc tìm vị trí tín hiệu kế */
  candles: CandlestickData<Time>[];
  /** Số nến hiện lúc bắt đầu tua */
  start: number;
  shown: number;
  tracks: ReplayTracks | null;
  costPct: number;
  /** Trang có các thẻ khác bên ngoài biểu đồ vẫn đọc số liệu hôm nay */
  showOutsideNote: boolean;
  onSeek: (shown: number) => void;
  onRepick: () => void;
  onExit: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  // Màn hình hẹp thì thu gọn sẵn, nếu không bảng đẩy nến ra khỏi tầm mắt
  const [open, setOpen] = useState(() => window.innerWidth >= 640);
  const total = candles.length;
  const atEnd = shown >= total;
  const running = playing && !atEnd;

  // Hẹn từng nến một: nến trước vẽ xong mới tính giờ cho nến sau, máy chậm không bị dồn
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => onSeek(shown + 1), 1000 / speed);
    return () => clearTimeout(id);
  }, [running, shown, speed, onSeek]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el && /^(input|textarea|select)$/i.test(el.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      setPlaying(false);
      onSeek(shown + (e.key === 'ArrowRight' ? 1 : -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, onSeek]);

  const i = shown - 1;
  const nextSignal = useMemo(() => (tracks ? nextSignalShown(tracks.strategies, shown, total) : null), [tracks, shown, total]);
  const hold = shown > start ? (candles[i].close / candles[start].open - 1) * 100 : null;

  const rows = tracks?.strategies.map((t) => {
    const mv = t.id === 'minervini' ? tracks.minervini?.[i] : null;
    const cf = t.id === 'confluence' ? tracks.confluence[i] : null;
    const state =
      t.id === 'supertrend' ? (t.on[i] === null ? 'thiếu dữ liệu' : t.on[i] ? 'Tăng' : 'Giảm')
      : t.id === 'confluence' ? (cf ? confluenceTrendText(cf).label : 'thiếu dữ liệu')
      : t.id === 'mcdx' ? `Banker ${tracks.banker[i].toFixed(1).replace('.', ',')}/20`
      : mv ? (mv.rs === null ? `${mv.score}/7 · chưa có RS` : `${mv.score}/8 · RS ${mv.rs}`) : 'thiếu dữ liệu';
    return {
      id: t.id,
      state,
      detail: mv && mv.failed.length ? `Chưa đạt: ${mv.failed.join('; ')}` : undefined,
      on: t.on[i],
      flip: flipAt(t.on, i),
      // Tín hiệu ở nến bắt đầu được mua ở nến kế, nên tính là "từ lúc tua"
      since: statsAt(candles, t.trades, shown, costPct, start - 1),
      before: statsAt(candles, t.trades, shown, costPct, 0, start - 1),
    };
  });

  const seek = (n: number) => {
    setPlaying(false);
    onSeek(n);
  };

  return (
    <div className="shrink-0 border-b border-sky-500/30 bg-[#0d1420] text-xs text-zinc-200" data-testid="replay-bar">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5">
        <button type="button" onClick={onRepick} title="Chọn lại ngày bắt đầu" className="h-9 sm:h-8 px-2.5 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-200 font-mono font-bold hover:bg-sky-500/25">
          {replayDateText(candles[i].time)}
        </button>
        <button type="button" onClick={() => seek(shown - 1)} disabled={shown <= REPLAY_MIN_BARS} title="Lùi 1 nến (phím ←)" aria-label="Lùi 1 nến" className={btn}>
          <CaretLeft size={15} weight="bold" />
        </button>
        <button type="button" onClick={() => setPlaying(!running)} disabled={atEnd} title={running ? 'Dừng' : 'Tự chạy'} aria-label={running ? 'Dừng' : 'Tự chạy'} className={btn}>
          {running ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
        </button>
        <button type="button" onClick={() => seek(shown + 1)} disabled={atEnd} title="Tiến 1 nến (phím →)" aria-label="Tiến 1 nến" className="h-9 sm:h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-sky-500 text-zinc-950 font-bold hover:bg-sky-400 disabled:opacity-40">
          Tiến <CaretRight size={14} weight="bold" />
        </button>
        <button type="button" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} title="Tốc độ tự chạy (nến mỗi giây)" className={`${btn} font-mono`}>
          {speed}×
        </button>
        {tracks && (
          <button type="button" onClick={() => nextSignal && seek(nextSignal)} disabled={!nextSignal} title="Nhảy tới nến có tín hiệu mua hoặc bán kế tiếp" className={btn}>
            <FastForward size={14} weight="fill" /> Tín hiệu kế
          </button>
        )}
        {atEnd && <span className="text-zinc-400">Đã tới nến mới nhất</span>}
        <div className="ml-auto flex items-center gap-1.5">
          {tracks && (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={btn}>
              Độ chính xác {open ? <CaretUp size={12} /> : <CaretDown size={12} />}
            </button>
          )}
          <button type="button" onClick={onExit} title="Thoát, trở về giá hiện tại" className={btn}>
            <X size={14} /> Thoát
          </button>
        </div>
      </div>

      {!tracks && <p className="px-3 pb-2 text-zinc-400">Bảng đo độ chính xác chỉ có ở khung ngày trở lên.</p>}

      {rows && !open && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 pb-2">
          {rows.map((r) => (
            <span key={r.id} className="inline-flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${r.on ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
              <span className={r.on ? 'text-zinc-100' : 'text-zinc-400'}>
                {NAMES[r.id].name}
                {r.id === 'minervini' && ` ${r.state.split(' ')[0]}`}
              </span>
              {r.flip && <FlipTag flip={r.flip} />}
            </span>
          ))}
        </div>
      )}

      {rows && open && (
        <div className="px-3 pb-2">
          <div className="hidden sm:grid grid-cols-[104px_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-3 pb-1 text-[11px] text-zinc-500">
            <span>Chiến lược</span>
            <span>Ngày đang xem</span>
            <span>Từ lúc tua</span>
            <span>Lịch sử trước đó</span>
          </div>
          {rows.map((r) => (
            <div
              key={r.id}
              data-testid={`replay-row-${r.id}`}
              className="grid grid-cols-2 sm:grid-cols-[104px_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-3 gap-y-0.5 items-center py-1.5 sm:py-1 border-t border-zinc-800/80"
            >
              <span className="font-semibold text-zinc-100 cursor-help" title={NAMES[r.id].rule}>{NAMES[r.id].name}</span>
              <span className="flex items-center gap-1.5 min-w-0 justify-end sm:justify-start" title={r.detail}>
                <span className={`truncate ${r.on === null ? 'text-zinc-500' : r.on ? 'text-emerald-300' : 'text-zinc-400'}`}>{r.state}</span>
                {r.flip && <FlipTag flip={r.flip} />}
                {r.since.openPct !== null && <span className={`shrink-0 font-mono ${tone(r.since.openPct)}`}>giữ {pct(r.since.openPct)}</span>}
              </span>
              <span className="col-span-2 sm:col-span-1"><span className="sm:hidden text-zinc-500">Từ lúc tua: </span><StatText s={r.since} /></span>
              <span className="col-span-2 sm:col-span-1"><span className="sm:hidden text-zinc-500">Trước đó: </span><StatText s={r.before} full /></span>
            </div>
          ))}
          <p className="pt-1.5 border-t border-zinc-800/80 text-[11px] text-zinc-400">
            Mua rồi giữ từ lúc tua: {hold === null ? '—' : <strong className={tone(hold)}>{pct(hold)}</strong>}
            {' · '}Mua, bán ở giá mở cửa nến sau tín hiệu, trừ phí {String(costPct).replace('.', ',')}%.
            {showOutsideNote && ' Các thẻ ngoài biểu đồ vẫn là số hôm nay.'}
          </p>
        </div>
      )}
    </div>
  );
}
