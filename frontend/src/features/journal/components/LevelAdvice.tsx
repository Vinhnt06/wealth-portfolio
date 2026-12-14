'use client';

/** Nhắc trước khi đặt cắt lỗ / mục tiêu: đánh giá mức đang chọn và bài học bạn đã ghi. */
import React from 'react';
import { checkLevels } from '../utils/levelCheck';
import type { Candle } from '../hooks/useMarketData';
import type { Trade } from '../types';
import { useJournal } from './JournalProvider';

/** Bài học của mã này trước, rồi mới nhất; kèm lỗi hay mắc nhất */
function reminders(trades: Trade[], symbol: string) {
  const seen = [...trades].sort((a, b) => Number(b.symbol === symbol) - Number(a.symbol === symbol) || b.tradeDate.localeCompare(a.tradeDate));
  const lessons = seen.filter((t) => t.lesson.trim()).slice(0, 3).map((t) => `${t.symbol}: ${t.lesson.trim()}`);
  const count = new Map<string, number>();
  for (const m of trades.flatMap((t) => t.mistakes)) count.set(m, (count.get(m) ?? 0) + 1);
  const mistakes = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m, n]) => `${m} (${n} lần)`);
  return { lessons, mistakes };
}

interface Props {
  symbol: string;
  bars: Candle[];
  entry: number | null;
  stop: number | null;
  target: number | null;
}

export function LevelAdvice({ symbol, bars, entry, stop, target }: Props) {
  const { trades } = useJournal();
  const notes = checkLevels(bars, entry, stop, target);
  const { lessons, mistakes } = reminders(trades, symbol);

  return (
    <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
      <p className="font-semibold text-amber-300">Nhớ trước khi đặt</p>
      <p className="text-zinc-300">Cắt lỗ đặt ở nơi luận điểm mua bị sai, không đặt theo số tiền muốn mất. Đã đặt thì chỉ dời lên.</p>
      {notes.map((n) => (
        <p key={n.text} className={n.ok ? 'text-emerald-300' : 'text-amber-200'}>{n.ok ? '✓' : '▲'} {n.text}</p>
      ))}
      {lessons.length > 0 && (
        <ul className="space-y-0.5 text-zinc-300">
          {lessons.map((l) => <li key={l}>• {l}</li>)}
        </ul>
      )}
      {mistakes.length > 0 && <p className="text-rose-300">Lỗi bạn hay mắc: {mistakes.join(', ')}</p>}
    </div>
  );
}
