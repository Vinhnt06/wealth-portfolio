'use client';

/**
 * Dời cắt lỗ để bảo toàn vốn / lợi nhuận: về hoà vốn, khoá lời, bám đỉnh.
 * Chỉ khuyến khích dời LÊN; dời xuống phải xác nhận và bị tính là phá kỷ luật.
 */
import React, { useMemo, useState } from 'react';
import { ArrowRight, ShieldCheck } from '@phosphor-icons/react';
import { addStopMove, deleteStopMove, savePlan } from '../data/journalRepo';
import { checkNewStop, pnlAtStop, stopOptions, tickSize, type StopOptionKey } from '../utils/stopMove';
import type { Position } from '../utils/positions';
import { useJournal } from './JournalProvider';
import { PercentPrice } from './PercentPrice';
import { btnGhost, btnPrimary, dmy, inputCls, money, parseNum, pct, price as fmt, today, tone } from './ui';

const text = (v: number) => String(v).replace('.', ',');
/** Lệch không quá một bước giá thì coi là hoà vốn, đồng */
const flat = (avgCost: number, qty: number, exchange?: string) => tickSize(avgCost, exchange) * qty * 1000;

/** Trạng thái của một mức cắt lỗ: còn chịu lỗ, hoà vốn hay đã khoá lời */
function StopState({ stop, position, sellRate, exchange }: { stop: number | null; position: Position; sellRate: number; exchange?: string }) {
  const { avgCost, qtyOpen } = position.cycle;
  if (stop === null) return <span className="text-amber-300">Chưa đặt cắt lỗ</span>;
  const pnl = pnlAtStop(stop, avgCost, qtyOpen, sellRate);
  const p = (stop * (1 - sellRate) / avgCost - 1) * 100;
  if (Math.abs(pnl) <= flat(avgCost, qtyOpen, exchange)) return <span className="text-sky-300">Hoà vốn: chạm thì không lỗ</span>;
  return pnl > 0
    ? <span className="text-emerald-400">Đã khoá lời tối thiểu {money(pnl, true)} ({pct(p)})</span>
    : <span className="text-rose-400">Chạm thì lỗ {money(pnl, true)} ({pct(p)})</span>;
}

export function StopMover({ position, onDone }: { position: Position; onDone?: () => void }) {
  const { plans, market, reload, sellRate } = useJournal();
  const { cycle, price, stopLoss: current, stopMoves } = position;
  const exchange = market.meta[position.symbol]?.exchange;
  const options = useMemo(
    () => stopOptions({
      avgCost: cycle.avgCost, price, stop: current, initialStop: cycle.initialStop, openDate: cycle.openDate,
      bars: market.prices[position.symbol] ?? [], stLine: position.stLine, sellRate, exchange,
    }),
    [cycle, price, current, market.prices, position.symbol, position.stLine, sellRate, exchange],
  );

  const [value, setValue] = useState('');
  const [picked, setPicked] = useState<StopOptionKey | null>(null);
  const [note, setNote] = useState('');
  const [confirmLoosen, setConfirmLoosen] = useState(false);
  const [state, setState] = useState('');

  const next = parseNum(value);
  const check = checkNewStop(next, current, price);
  const option = options.find((o) => o.key === picked && o.stop === next);
  const reason = option?.label ?? 'Tự đặt';
  const last = stopMoves[stopMoves.length - 1];

  const pick = (key: StopOptionKey, stop: number) => {
    setPicked(key);
    setValue(text(stop));
    setConfirmLoosen(false);
  };

  const save = async () => {
    if (check.error || next === null || (check.loosen && !confirmLoosen)) return;
    setState('Đang lưu…');
    try {
      const plan = plans.find((p) => p.symbol === position.symbol);
      await savePlan({ symbol: position.symbol, stopLoss: next, target: position.target, note: plan?.note ?? '' });
      await addStopMove({ symbol: position.symbol, date: today(), fromStop: current, toStop: next, reason: check.loosen ? `Dời xuống · ${reason}` : reason, note: note.trim() });
      await reload();
      setValue('');
      setPicked(null);
      setNote('');
      setState('Đã dời cắt lỗ');
      onDone?.();
    } catch (e) {
      setState((e as Error).message);
    }
  };

  /** Hoàn tác lần dời gần nhất: trả cắt lỗ về mức cũ */
  const undo = async () => {
    if (!last) return;
    setState('Đang hoàn tác…');
    try {
      const plan = plans.find((p) => p.symbol === position.symbol);
      await savePlan({ symbol: position.symbol, stopLoss: last.fromStop, target: position.target, note: plan?.note ?? '' });
      await deleteStopMove(last.id);
      await reload();
      setState('Đã hoàn tác');
    } catch (e) {
      setState((e as Error).message);
    }
  };

  const tick = tickSize(price, exchange);
  const pricePct = cycle.avgCost > 0 ? (price / cycle.avgCost - 1) * 100 : 0;
  const lowPct = current ? (current / cycle.avgCost - 1) * 100 : -10;
  const inProfit = price > cycle.avgCost;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-zinc-900/60 p-2.5">
          <p className="text-[11px] text-zinc-500">Cắt lỗ hiện tại</p>
          <p className="text-base font-semibold text-white">{current ? fmt(current) : '—'}</p>
        </div>
        <div className="rounded-lg bg-zinc-900/60 p-2.5">
          <p className="text-[11px] text-zinc-500">Giá hiện tại</p>
          <p className={`text-base font-semibold ${tone(price - cycle.avgCost)}`}>{fmt(price)}</p>
          <p className="text-[11px] text-zinc-500">vốn {fmt(cycle.avgCost)} · {pct(pricePct)}</p>
        </div>
        <div className="rounded-lg bg-zinc-900/60 p-2.5">
          <p className="text-[11px] text-zinc-500">Nếu chạm cắt lỗ</p>
          <p className="text-[12px] font-medium leading-snug"><StopState stop={current} position={position} sellRate={sellRate} exchange={exchange} /></p>
        </div>
      </div>

      {!inProfit && (
        <p className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400">
          Giá chưa vượt giá vốn nên chưa dời về hoà vốn được. Cắt lỗ chỉ dời lên khi giá đi đúng hướng; đừng dời xuống để “chờ hồi”.
        </p>
      )}

      {options.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium text-zinc-400">Chọn mức dời lên</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((o) => {
              const pnl = pnlAtStop(o.stop, cycle.avgCost, cycle.qtyOpen, sellRate);
              const on = picked === o.key && next === o.stop;
              return (
                <button
                  key={o.key}
                  type="button"
                  onClick={() => pick(o.key, o.stop)}
                  aria-pressed={on}
                  className={`rounded-lg border p-2.5 text-left transition-colors ${on ? 'border-emerald-500/70 bg-emerald-500/10' : 'border-zinc-800 hover:border-zinc-600'}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-100">{o.label}</span>
                    <span className="font-mono text-sm font-semibold text-white">{fmt(o.stop)}</span>
                  </div>
                  <p className={`text-[11px] ${pnl >= 0 ? 'text-emerald-400' : 'text-rose-300'}`}>
                    {Math.abs(pnl) <= flat(cycle.avgCost, cycle.qtyOpen, exchange) ? 'Hoà vốn' : pnl > 0 ? `Khoá lời ${money(pnl, true)}` : `Lỗ tối đa ${money(pnl, true)}`}
                    <span className="text-zinc-500"> · cách giá {pct((o.stop / price - 1) * 100)}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">{o.hint}</p>
                  {o.tight && <p className="mt-0.5 text-[11px] text-amber-300">▲ Sát giá hơn một phiên dao động, dễ bị quét</p>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <PercentPrice
        kind="stop"
        label="Hoặc tự nhập giá cắt lỗ mới"
        value={value}
        onChange={(v) => { setValue(v); setPicked(null); setConfirmLoosen(false); }}
        base={cycle.avgCost}
        baseName="giá vốn"
        placeholder={current ? `cao hơn ${fmt(current)}` : ''}
        range={{
          min: Math.floor(Math.min(lowPct, pricePct - 1)),
          max: Math.max(0.5, Math.floor((pricePct - (tick / cycle.avgCost) * 100) * 2) / 2),
          quick: [2, 5, 10, 20].filter((q) => q < pricePct && q > lowPct),
        }}
      />

      {next !== null && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-xs">
          {check.error ? (
            <p className="text-amber-300">▲ {check.error}</p>
          ) : (
            <>
              <p className="flex flex-wrap items-center gap-1.5 text-zinc-300">
                Cắt lỗ <b className="text-white">{current ? fmt(current) : 'chưa có'}</b>
                <ArrowRight size={12} />
                <b className="text-white">{fmt(next)}</b>
                <span className="text-zinc-500">· cách giá {pct((next / price - 1) * 100)}</span>
              </p>
              <p className="mt-1"><StopState stop={next} position={position} sellRate={sellRate} exchange={exchange} /></p>
              {check.loosen && (
                <label className="mt-2 flex items-start gap-2 text-rose-300">
                  <input type="checkbox" checked={confirmLoosen} onChange={(e) => setConfirmLoosen(e.target.checked)} className="mt-0.5 accent-rose-500" />
                  Đây là nới cắt lỗ xuống thấp hơn mức cũ. Tôi hiểu việc này bị tính là phá kỷ luật.
                </label>
              )}
            </>
          )}
        </div>
      )}

      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (không bắt buộc): vì sao dời" className={inputCls} />

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} onClick={save} disabled={!!check.error || (check.loosen && !confirmLoosen)}>
          <ShieldCheck size={16} weight="bold" /> {next !== null && !check.error ? `Dời cắt lỗ về ${fmt(next)}` : 'Dời cắt lỗ'}
        </button>
        <span role="status" className="text-xs text-zinc-400">{state}</span>
      </div>

      {stopMoves.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">Các lần đã dời ({stopMoves.length})</p>
            <button type="button" className={`${btnGhost} px-2 py-1 text-[11px]`} onClick={undo}>Hoàn tác lần gần nhất</button>
          </div>
          <ol className="space-y-1">
            {[...stopMoves].reverse().map((m) => {
              const down = m.fromStop !== null && m.toStop < m.fromStop;
              const pnl = pnlAtStop(m.toStop, cycle.avgCost, cycle.qtyOpen, sellRate);
              return (
                <li key={m.id} className="flex flex-wrap items-baseline gap-x-2 rounded-md bg-zinc-900/40 px-2.5 py-1.5 text-[11px] text-zinc-400">
                  <span className="text-zinc-500">{dmy(m.date)}</span>
                  <span className="font-mono text-zinc-300">{m.fromStop ? fmt(m.fromStop) : '—'} → <b className={down ? 'text-rose-400' : 'text-white'}>{fmt(m.toStop)}</b></span>
                  <span>{m.reason}</span>
                  <span className={pnl >= 0 ? 'text-emerald-400' : 'text-rose-300'}>{pnl >= 0 ? `khoá ${money(pnl, true)}` : `rủi ro ${money(pnl, true)}`}</span>
                  {m.note && <span className="w-full text-zinc-500">“{m.note}”</span>}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
