'use client';

/** Thanh tiến trình: cắt lỗ — giá vốn — mục tiêu, chấm trắng là giá hiện tại. */
import React from 'react';
import { levels } from '../utils/rr';
import { pct, price as fmtPrice, tone } from './ui';

interface Props {
  avgCost: number;
  price: number;
  stop: number | null;
  target: number | null;
}

export function TargetBar({ avgCost, price, stop, target }: Props) {
  if (stop === null && target === null) return null;
  const l = levels(avgCost, price, stop, target);
  const lo = Math.min(stop ?? avgCost * 0.93, price, avgCost);
  const hi = Math.max(target ?? avgCost * 1.14, price, avgCost);
  const at = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  const span = (a: number, b: number) => ({ left: `${at(Math.min(a, b))}%`, width: `${Math.abs(at(b) - at(a))}%` });

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-[11px]">
        <span className={tone(price - avgCost)}>
          {l.progress === null
            ? ''
            : l.progress >= 0 ? `Đã đi ${Math.round(l.progress)}% tới mục tiêu` : `Đã đi ${Math.round(-l.progress)}% tới cắt lỗ`}
          {l.locked && stop !== null && <span className="text-sky-300">{l.progress !== null ? ' · ' : ''}🛡 Đã khoá {stop - avgCost < avgCost * 0.003 ? 'hoà vốn' : `lời ${pct((stop / avgCost - 1) * 100)}`}</span>}
        </span>
        <span className="text-zinc-400">
          {l.rr !== null && <>R:R <b className="text-white">1:{fmtPrice(+l.rr.toFixed(1))}</b></>}
          {l.rNow !== null && <> · đang <b className={tone(l.rNow)}>{l.rNow > 0 ? '+' : ''}{fmtPrice(+l.rNow.toFixed(1))}R</b></>}
          {l.breakevenWinRate !== null && <> · hoà vốn khi thắng {Math.ceil(l.breakevenWinRate)}%</>}
        </span>
      </div>
      <div
        className="relative h-2 rounded-full bg-zinc-800"
        role="img"
        aria-label={`Giá ${fmtPrice(price)}, giá vốn ${fmtPrice(avgCost)}${stop !== null ? `, cắt lỗ ${fmtPrice(stop)}` : ''}${target !== null ? `, mục tiêu ${fmtPrice(target)}` : ''}`}
      >
        {stop !== null && stop < avgCost && <span className="absolute inset-y-0 rounded-l-full bg-rose-500/20" style={span(stop, avgCost)} />}
        {stop !== null && stop >= avgCost && <span className="absolute inset-y-0 bg-sky-400/40" style={span(avgCost, stop)} />}
        {target !== null && target > avgCost && <span className="absolute inset-y-0 rounded-r-full bg-emerald-500/20" style={span(avgCost, target)} />}
        <span className={`absolute inset-y-0 ${price >= avgCost ? 'bg-emerald-500' : 'bg-rose-500'}`} style={span(avgCost, price)} />
        <span className="absolute -inset-y-0.5 w-0.5 bg-zinc-400" style={{ left: `${at(avgCost)}%` }} />
        {stop !== null && <span className={`absolute -inset-y-1 w-0.5 ${stop >= avgCost ? 'bg-sky-300' : 'bg-rose-400'}`} style={{ left: `${at(stop)}%` }} />}
        <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-zinc-900 bg-white" style={{ left: `${at(price)}%` }} />
      </div>
      <div className="mt-1 flex justify-between gap-3 text-[11px] text-zinc-500">
        <span>{stop !== null ? `${stop >= avgCost ? 'Bảo vệ lời' : 'Cắt lỗ'} ${fmtPrice(stop)}${l.toStopPct !== null && l.toStopPct < 0 ? ` (cách ${pct(l.toStopPct)})` : ''}` : 'Chưa đặt cắt lỗ'}</span>
        <span className="text-right">{target !== null ? `Mục tiêu ${fmtPrice(target)}${l.toTargetPct !== null && l.toTargetPct > 0 ? ` (còn ${pct(l.toTargetPct)})` : ''}` : 'Chưa đặt mục tiêu'}</span>
      </div>
    </div>
  );
}
