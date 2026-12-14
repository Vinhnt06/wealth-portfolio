'use client';

/** Lời/rủi ro của một kế hoạch: tỷ lệ, cần thắng bao nhiêu %, so với lịch sử, và gợi ý mục tiêu. */
import React from 'react';
import type { Cycle } from '../utils/ledger';
import { breakeven, targetFor } from '../utils/rr';
import { price as fmtPrice } from './ui';

interface Props {
  entry: number | null;
  stop: number | null;
  target: number | null;
  targetRR: number;
  closed: Cycle[];
  setup?: string;
  onSetTarget: (v: string) => void;
}

export function RRHint({ entry, stop, target, targetRR, closed, setup, onSetTarget }: Props) {
  if (!entry || !stop || stop >= entry) return null;
  const rr = target && target > entry ? (target - entry) / (entry - stop) : null;
  const same = setup ? closed.filter((c) => c.setup === setup) : [];
  const history = same.length >= 3 ? same : closed;
  const wins = history.filter((c) => c.realized > 0).length;
  const suggested = targetFor(entry, stop, targetRR);
  const low = rr !== null && rr < targetRR - 0.05;

  return (
    <div className={`rounded-lg border p-3 text-xs ${low ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-zinc-800 bg-zinc-900/60 text-zinc-400'}`}>
      {rr !== null && (
        <p>
          Lời/rủi ro <b className="text-white">1:{fmtPrice(+rr.toFixed(1))}</b> · cần thắng từ <b className="text-white">{Math.ceil(breakeven(rr))}%</b> số lệnh mới hoà vốn
        </p>
      )}
      {history.length >= 3 && (
        <p>
          Lịch sử của bạn{history === same ? ` với “${setup}”` : ''}: thắng <b className="text-white">{wins}/{history.length}</b> ({Math.round((wins / history.length) * 100)}%)
        </p>
      )}
      {(rr === null || low) && (
        <p className="mt-1">
          {low ? `Thấp hơn mức bạn muốn 1:${fmtPrice(targetRR)}. ` : ''}
          <button type="button" className="text-emerald-400 underline" onClick={() => onSetTarget(String(suggested).replace('.', ','))}>
            Đặt mục tiêu {fmtPrice(suggested)} (1:{fmtPrice(targetRR)})
          </button>
        </p>
      )}
    </div>
  );
}
