'use client';

/** Danh mục đang giữ, mỗi mã kèm nhận định hôm nay. */
import React from 'react';
import Link from 'next/link';
import type { Position } from '../utils/positions';
import type { SignalLevel } from '../utils/signals';
import { useJournal } from './JournalProvider';
import { money, pct, price, qty, tone } from './ui';

export const LEVEL_STYLE: Record<SignalLevel, { label: string; cls: string }> = {
  ACT: { label: '● Cần xử lý', cls: 'border-rose-500/40 bg-rose-500/10 text-rose-300' },
  WATCH: { label: '▲ Để ý', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  HOLD: { label: '✓ Ổn', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
};

export function SignalBox({ p }: { p: Position }) {
  const s = LEVEL_STYLE[p.signal.level];
  return (
    <div className={`rounded-lg border px-3 py-2 ${s.cls}`}>
      <p className="text-xs font-semibold">{s.label} · {p.signal.headline}</p>
      {p.signal.reasons.map((r) => (
        <p key={r} className="text-[11px] opacity-80">{r}</p>
      ))}
    </div>
  );
}

export function PositionList() {
  const { positions, openTrade, market } = useJournal();
  return (
    <div className="space-y-2">
      {positions.map((p) => (
        <div key={p.symbol} className="grid gap-3 rounded-xl border border-white/10 bg-[#141416] p-3 md:grid-cols-[1.1fr_1.4fr_auto] md:items-center">
          <div>
            <div className="flex items-baseline gap-2">
              <Link href={`/journal/${p.symbol}`} className="font-mono text-base font-bold text-white hover:text-emerald-300">{p.symbol}</Link>
              <span className="text-sm text-zinc-200">{p.hasPrice ? price(p.price) : '—'}</span>
              {p.dayChangePct !== null && <span className={`text-[11px] ${tone(p.dayChangePct)}`}>{pct(p.dayChangePct)}</span>}
              <span className={`ml-auto text-sm font-semibold ${tone(p.unrealized)}`}>{money(p.unrealized, true)} ({pct(p.unrealizedPct)})</span>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {qty(p.cycle.qtyOpen)} CP · vốn {price(p.cycle.avgCost)} · {money(p.marketValue)} ({Math.round(p.weightPct)}%)
              {p.stopLoss ? ` · cắt lỗ ${price(p.stopLoss)}` : ''}{p.target ? ` · mục tiêu ${price(p.target)}` : ''}
            </p>
          </div>
          {market.loading ? <p className="text-xs text-zinc-500">Đang lấy giá…</p> : <SignalBox p={p} />}
          <div className="flex gap-2">
            <button type="button" onClick={() => openTrade({ symbol: p.symbol, side: 'BUY' })} className="flex-1 rounded-lg border border-emerald-500/30 px-3 py-1.5 text-xs text-emerald-300 hover:bg-emerald-500/10">Mua thêm</button>
            <button type="button" onClick={() => openTrade({ symbol: p.symbol, side: 'SELL' })} className="flex-1 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10">Bán</button>
          </div>
        </div>
      ))}
    </div>
  );
}
