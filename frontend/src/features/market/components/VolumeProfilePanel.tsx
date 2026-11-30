'use client';

import React, { useEffect, useState } from 'react';
import type { PriceStep } from '../utils/dnseMarket';
import { isMarketTradingSession } from '../utils/marketHours';

const REFRESH_MS = 20_000;
const vol = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(2)}M` : v >= 1_000 ? `${(v / 1_000).toFixed(1)}K` : String(v));

/** Khối lượng khớp theo từng bước giá trong phiên: phần xanh là mua chủ động, đỏ là bán chủ động (DNSE) */
export function VolumeProfilePanel({ symbol }: { symbol: string }) {
  const [data, setData] = useState<{ symbol: string; date: string; steps: PriceStep[] } | null>(null);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/market/volume-profile?symbol=${symbol}`);
        const json = await res.json();
        if (!stop && json.success) setData({ symbol, ...json.data });
      } catch {
        // giữ bản đang có
      }
    };
    load();
    const timer = setInterval(() => {
      if (!document.hidden && isMarketTradingSession()) load();
    }, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [symbol]);

  if (!data || data.symbol !== symbol) return null;
  const max = Math.max(...data.steps.map((s) => s.total));
  const total = data.steps.reduce((a, s) => a + s.total, 0);

  return (
    <div className="mt-4 space-y-2 border-t border-zinc-800/80 pt-3.5 font-mono">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-bold uppercase tracking-wider text-zinc-300">Khớp theo bước giá</span>
        <span className="text-[10px] text-zinc-500">
          DNSE · {data.date.split('-').reverse().slice(0, 2).join('/')} · {vol(total)} CP
        </span>
      </div>
      <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
        {data.steps.map((s) => (
          <div key={s.price} className="grid grid-cols-[48px_minmax(0,1fr)_56px] items-center gap-2 text-[11px]" title={`Mua chủ động ${vol(s.buy)} · Bán chủ động ${vol(s.sell)}`}>
            <span className={s.total === max ? 'font-black text-amber-300' : 'text-zinc-300'}>{(s.price / 1000).toFixed(2)}</span>
            <span className="flex h-3 overflow-hidden rounded-sm bg-zinc-900">
              <span className="bg-emerald-500/70" style={{ width: `${(s.buy / max) * 100}%` }} />
              <span className="bg-rose-500/70" style={{ width: `${(s.sell / max) * 100}%` }} />
              <span className="bg-zinc-600" style={{ width: `${(Math.max(0, s.total - s.buy - s.sell) / max) * 100}%` }} />
            </span>
            <span className="text-right text-zinc-400">{vol(s.total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
