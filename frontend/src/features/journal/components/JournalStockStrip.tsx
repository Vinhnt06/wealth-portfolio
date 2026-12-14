'use client';

/** Trên trang một mã: nhắc bạn đã giao dịch mã này thế nào. Chỉ hiện khi đã có lệnh cho mã đó. */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { loadJournal } from '../data/journalRepo';
import { buildLedger } from '../utils/ledger';
import type { Trade } from '../types';
import { money, pct, price, qty, today, tone } from './ui';

export function JournalStockStrip({ symbol, livePrice }: { symbol: string; /** nghìn đồng */ livePrice: number | null }) {
  const [state, setState] = useState<{ symbol: string; trades: Trade[] } | null>(null);

  useEffect(() => {
    let stop = false;
    (async () => {
      const journal = await loadJournal();
      if (!stop) setState({ symbol, trades: journal.trades.filter((t) => t.symbol === symbol) });
    })().catch(() => {});
    return () => {
      stop = true;
    };
  }, [symbol]);

  if (!state || state.symbol !== symbol || state.trades.length === 0) return null;
  const ledger = buildLedger(state.trades, today());
  const open = ledger.open[0];
  const realized = ledger.cycles.reduce((s, c) => s + c.realized, 0);
  const openPct = open && livePrice && open.costOpen > 0 ? ((open.qtyOpen * livePrice * 1000) / open.costOpen - 1) * 100 : null;

  return (
    <Link href={`/journal/${symbol}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-white/10 bg-[#141416] px-4 py-2 text-xs text-zinc-400 hover:border-emerald-500/40">
      <span className="font-semibold text-zinc-100">Nhật ký của bạn</span>
      {open ? (
        <span>
          Đang giữ {qty(open.qtyOpen)} CP · vốn {price(open.avgCost)}
          {openPct !== null && <b className={`ml-1.5 ${tone(openPct)}`}>{pct(openPct)}</b>}
        </span>
      ) : (
        <span>Không còn giữ</span>
      )}
      <span>
        Đã chốt <b className={tone(realized)}>{money(realized, true)}</b> · {ledger.closed.length} vòng đã đóng
      </span>
      <span className="ml-auto text-emerald-400">Xem lịch sử →</span>
    </Link>
  );
}
