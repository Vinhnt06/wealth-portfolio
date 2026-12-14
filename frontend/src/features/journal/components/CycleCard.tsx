'use client';

/** Một vòng giao dịch: tóm tắt, mở ra xem từng lần khớp, lý do và bài học. */
import React, { useState } from 'react';
import Link from 'next/link';
import { CaretDown, PencilSimple, Trash } from '@phosphor-icons/react';
import { deleteTrade } from '../data/journalRepo';
import { newIssues, tradeValue, type Cycle } from '../utils/ledger';
import { useJournal } from './JournalProvider';
import { SIDE_TEXT } from './TradeForm';
import { dmy, money, pct, price, qty, today, tone } from './ui';

export function CycleCard({ cycle: c, linkSymbol = true }: { cycle: Cycle; linkSymbol?: boolean }) {
  const { trades, positions, openTrade, reload } = useJournal();
  const [open, setOpen] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const position = c.closeDate ? null : positions.find((p) => p.cycle.id === c.id);
  const total = c.realized + (position?.unrealized ?? 0);

  const remove = async (id: string) => {
    if (confirmId !== id) return setConfirmId(id);
    setConfirmId(null);
    const broken = newIssues(trades, trades.filter((t) => t.id !== id), today());
    if (broken.length) return setError(`Không xoá được: lần bán ngày ${dmy(broken[0].date)} sẽ vượt số cổ phiếu đang giữ.`);
    try {
      await deleteTrade(id);
      setError('');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#141416]">
      <div className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {linkSymbol ? (
              <Link href={`/journal/${c.symbol}`} className="font-mono font-bold text-white hover:text-emerald-300">{c.symbol}</Link>
            ) : (
              <span className="font-mono font-bold text-white">{c.symbol}</span>
            )}
            <span className={`rounded px-1.5 py-0.5 text-[10px] ${c.closeDate ? 'bg-zinc-800 text-zinc-400' : 'bg-sky-500/15 text-sky-300'}`}>
              {c.closeDate ? 'Đã đóng' : `Đang giữ ${qty(c.qtyOpen)}`}
            </span>
            {c.setup && <span className="text-[11px] text-zinc-500">{c.setup}</span>}
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            {dmy(c.openDate)} → {c.closeDate ? dmy(c.closeDate) : 'nay'} · {c.holdingDays} ngày · mua {price(c.avgBuyPrice)}
            {c.sellQty > 0 && ` · bán ${price(c.avgSellPrice)}`}
          </p>
        </div>
        <div className="text-right">
          <p className={`text-sm font-semibold ${tone(total)}`}>{money(total, true)}</p>
          <p className="text-[11px] text-zinc-500">
            {c.closeDate && c.returnPct !== null ? pct(c.returnPct) : c.sellQty > 0 ? `đã chốt ${money(c.realized, true)}` : 'tạm tính'}
            {c.rMultiple !== null && ` · ${c.rMultiple > 0 ? '+' : ''}${c.rMultiple.toFixed(1).replace('.', ',')}R`}
          </p>
        </div>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Chi tiết ${c.symbol}`} className="p-1 text-zinc-500 hover:text-white">
          <CaretDown size={16} className={open ? 'rotate-180' : ''} />
        </button>
      </div>

      {open && (
        <div className="space-y-2 border-t border-white/5 p-3">
          {c.trades.map((t) => {
            const sell = c.sells.find((s) => s.tradeId === t.id);
            return (
              <div key={t.id} className="rounded-lg bg-zinc-900/60 p-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className={`font-semibold ${t.side === 'SELL' ? 'text-rose-400' : 'text-emerald-400'}`}>{SIDE_TEXT[t.side]}</span>
                  <span className="text-zinc-400">{dmy(t.tradeDate)}</span>
                  <span className="text-zinc-200">
                    {qty(t.quantity)} CP{t.side === 'DIV_STOCK' ? '' : t.side === 'DIV_CASH' ? ` × ${qty(Math.round(t.price * 1000))} đ` : ` × ${price(t.price)}`}
                  </span>
                  {t.side !== 'DIV_STOCK' && <span className="hidden text-zinc-500 sm:inline">= {money(tradeValue(t))}</span>}
                  {sell && <span className={tone(sell.pnl)}>{money(sell.pnl, true)} ({pct(sell.pnlPct)})</span>}
                  <span className="ml-auto flex items-center gap-2">
                    <button type="button" aria-label="Sửa lệnh" onClick={() => openTrade({ trade: t })} className="text-zinc-500 hover:text-white"><PencilSimple size={14} /></button>
                    <button type="button" aria-label="Xoá lệnh" onClick={() => remove(t.id)} className={confirmId === t.id ? 'text-[11px] font-semibold text-rose-400' : 'text-zinc-500 hover:text-rose-400'}>
                      {confirmId === t.id ? 'Bấm lần nữa để xoá' : <Trash size={14} />}
                    </button>
                  </span>
                </div>
                {t.reason && <p className="mt-1 whitespace-pre-wrap text-zinc-300">{t.reason}</p>}
                {(t.emotion || t.mistakes.length > 0 || t.followedPlan !== null) && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    {[t.emotion && `Tâm lý: ${t.emotion}`, t.followedPlan !== null && (t.followedPlan ? 'Đúng kế hoạch' : 'Không đúng kế hoạch'), ...t.mistakes].filter(Boolean).join(' · ')}
                  </p>
                )}
                {t.lesson && <p className="mt-1 whitespace-pre-wrap text-amber-200/90">Bài học: {t.lesson}</p>}
              </div>
            );
          })}
          <p className="text-[11px] text-zinc-500">Phí {money(c.fees)} · thuế {money(c.taxes)}{c.dividends > 0 && ` · cổ tức ${money(c.dividends)}`}</p>
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
        </div>
      )}
    </div>
  );
}
