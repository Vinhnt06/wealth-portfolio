'use client';

/** Danh mục đang giữ, mỗi mã kèm nhận định hôm nay. */
import React, { useState } from 'react';
import Link from 'next/link';
import type { Position } from '../utils/positions';
import type { SignalLevel } from '../utils/signals';
import { useJournal } from './JournalProvider';
import { brokenRules, checkCycle, RULES } from '../utils/discipline';
import { PlanForm } from './PlanForm';
import { StopMover } from './StopMover';
import { TargetBar } from './TargetBar';
import { Modal, money, pct, price, qty, tone } from './ui';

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

function Discipline({ broken }: { broken: (keyof typeof RULES)[] | null }) {
  if (!broken) return null;
  return broken.length === 0 ? (
    <p className="text-[11px] text-emerald-400 md:col-span-3">✓ Đang đúng kỷ luật</p>
  ) : (
    <p className="text-[11px] text-rose-300 md:col-span-3">✗ Phá kỷ luật: {broken.map((k) => RULES[k].broken).join(' · ')}</p>
  );
}

export function PositionList() {
  const { positions, plans, openTrade, market, targetRR } = useJournal();
  const [planFor, setPlanFor] = useState<string | null>(null);
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const editing = positions.find((p) => p.symbol === planFor);
  const moving = positions.find((p) => p.symbol === moveFor);
  const small = 'flex-1 whitespace-nowrap rounded-lg border border-zinc-800 px-3 py-1.5 text-center text-xs text-zinc-300 hover:border-zinc-600 hover:text-white';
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
            </p>
          </div>
          {market.loading ? <p className="text-xs text-zinc-500">Đang lấy giá…</p> : <SignalBox p={p} />}
          <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <button type="button" onClick={() => openTrade({ symbol: p.symbol, side: 'BUY' })} className="flex-1 rounded-lg border border-emerald-500/30 px-3 py-1.5 text-xs text-emerald-300 hover:bg-emerald-500/10">Mua thêm</button>
            <button type="button" onClick={() => openTrade({ symbol: p.symbol, side: 'SELL' })} className="flex-1 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10">Bán</button>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMoveFor(p.symbol)} className={`${small} border-sky-500/30 text-sky-300`}>Dời cắt lỗ ↑</button>
            <button type="button" onClick={() => setPlanFor(p.symbol)} className={small}>Cắt lỗ / mục tiêu</button>
            {p.cycle.trades.length === 1 ? (
              <button type="button" onClick={() => openTrade({ trade: p.cycle.trades[0] })} className={small}>Sửa lệnh</button>
            ) : (
              <Link href={`/journal/${p.symbol}`} className={small}>Sửa lệnh</Link>
            )}
          </div>
          </div>
          {p.stopLoss || p.target ? (
            <div className="md:col-span-3">
              <TargetBar avgCost={p.cycle.avgCost} price={p.price} stop={p.stopLoss} target={p.target} />
            </div>
          ) : (
            <button type="button" onClick={() => setPlanFor(p.symbol)} className="rounded-lg border border-dashed border-amber-500/40 px-3 py-2 text-left text-xs text-amber-300 hover:bg-amber-500/10 md:col-span-3">
              ▲ Chưa đặt cắt lỗ và mục tiêu — bấm để đặt, mới thấy được tiến trình và R:R
            </button>
          )}
          <Discipline broken={market.loading ? null : brokenRules(checkCycle(p.cycle, targetRR, { price: p.price, stopLoss: p.stopLoss }, p.stopMoves))} />
        </div>
      ))}
      {moving && (
        <Modal title={`Dời cắt lỗ · ${moving.symbol}`} onClose={() => setMoveFor(null)}>
          <StopMover position={moving} onDone={() => setMoveFor(null)} />
        </Modal>
      )}
      {editing && (
        <Modal title={`Cắt lỗ / mục tiêu · ${editing.symbol}`} onClose={() => setPlanFor(null)}>
          <p className="mb-3 text-xs text-zinc-400">Giá vốn {price(editing.cycle.avgCost)} · giá hiện tại {editing.hasPrice ? price(editing.price) : '—'}</p>
          <PlanForm position={editing} plan={plans.find((x) => x.symbol === editing.symbol)} onSaved={() => setPlanFor(null)} />
        </Modal>
      )}
    </div>
  );
}
