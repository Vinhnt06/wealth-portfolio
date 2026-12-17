'use client';

/** Đặt / sửa cắt lỗ, mục tiêu và luận điểm của vị thế đang giữ. */
import React, { useState } from 'react';
import { addStopMove, savePlan, setTradeLevels } from '../data/journalRepo';
import type { Position } from '../utils/positions';
import type { SymbolPlan } from '../types';
import { useJournal } from './JournalProvider';
import { LevelAdvice } from './LevelAdvice';
import { PercentPrice } from './PercentPrice';
import { RRHint } from './RRHint';
import { btnPrimary, Field, inputCls, parseNum, today } from './ui';

export function PlanForm({ position, plan, onSaved }: { position: Position; plan: SymbolPlan | undefined; onSaved?: () => void }) {
  const { reload, ledger, targetRR, market } = useJournal();
  const text = (v: number | null) => (v ? String(v).replace('.', ',') : '');
  const [stop, setStop] = useState(text(position.stopLoss));
  const [target, setTarget] = useState(text(position.target));
  const [note, setNote] = useState(plan?.note ?? '');
  const [state, setState] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const sl = parseNum(stop);
    const tp = parseNum(target);
    if ((stop.trim() && (!sl || sl <= 0)) || (target.trim() && (!tp || tp <= 0))) return setState('Giá không hợp lệ.');
    setState('Đang lưu…');
    try {
      await savePlan({ symbol: position.symbol, stopLoss: sl, target: tp, note: note.trim() });
      // Đổi một cắt lỗ đã có thì ghi vào lịch sử dời
      if (sl && position.stopLoss && Math.abs(sl - position.stopLoss) >= 0.001) {
        await addStopMove({ symbol: position.symbol, date: today(), fromStop: position.stopLoss, toStop: sl, reason: sl < position.stopLoss ? 'Dời xuống · sửa kế hoạch' : 'Sửa kế hoạch', note: '' }).catch(() => undefined);
      }
      const { cycle } = position;
      const first = cycle.trades.find((t) => t.side === 'BUY');
      if (first) {
        await setTradeLevels(first.id, {
          stopLoss: cycle.initialStop === null && sl && sl < cycle.avgBuyPrice ? sl : undefined,
          target: cycle.initialTarget === null && tp && tp > cycle.avgBuyPrice ? tp : undefined,
        });
      }
      await reload();
      setState('Đã lưu');
      onSaved?.();
    } catch (err) {
      setState((err as Error).message);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <PercentPrice
          kind="stop"
          label="Cắt lỗ"
          value={stop}
          onChange={setStop}
          base={position.cycle.avgCost}
          baseName="giá vốn"
          // Giá đã lên thì kéo được cắt lỗ lên trên giá vốn để khoá lời
          range={position.price > position.cycle.avgCost ? { min: -25, max: Math.floor(((position.price / position.cycle.avgCost - 1) * 100 - 0.5) * 2) / 2, quick: [-5, -7, -8, -10] } : undefined}
        />
        <PercentPrice kind="target" label="Mục tiêu" value={target} onChange={setTarget} base={position.cycle.avgCost} baseName="giá vốn" />
      </div>
      <RRHint entry={position.cycle.avgCost} stop={parseNum(stop)} target={parseNum(target)} targetRR={targetRR} closed={ledger.closed} setup={position.cycle.setup} onSetTarget={setTarget} />
      <LevelAdvice symbol={position.symbol} bars={market.prices[position.symbol] ?? []} entry={position.cycle.avgCost} stop={parseNum(stop)} target={parseNum(target)} />
      <Field label="Luận điểm / điều cần theo dõi">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={inputCls} />
      </Field>
      <div className="flex items-center gap-3">
        <button type="submit" className={btnPrimary}>Lưu kế hoạch</button>
        <span role="status" className="text-xs text-zinc-400">{state}</span>
      </div>
    </form>
  );
}
