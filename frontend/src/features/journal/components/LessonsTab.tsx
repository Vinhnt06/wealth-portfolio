'use client';

/** Học từ lịch sử: thói quen nào đang làm ra tiền, thói quen nào làm mất tiền, và ghi chép đã viết. */
import React, { useState } from 'react';
import Link from 'next/link';
import { groupBy, mistakesOf, tradeStats, type GroupRow } from '../utils/stats';
import { sortTrades } from '../utils/ledger';
import { periodBounds, within, type Period } from '../utils/period';
import { DisciplineCard } from './DisciplineCard';
import { useJournal } from './JournalProvider';
import { RRCard } from './RRCard';
import { SIDE_TEXT } from './TradeForm';
import { Card, dmy, Empty, inputCls, money, pct, price, tone } from './ui';

function GroupTable({ title, rows, empty }: { title: string; rows: GroupRow[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.pnl)));
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-zinc-500">
              <th className="py-1 font-medium">Nhãn</th>
              <th className="py-1 text-right font-medium">Vòng</th>
              <th className="py-1 text-right font-medium">Thắng</th>
              <th className="py-1 text-right font-medium">TB</th>
              <th className="py-1 text-right font-medium">Lãi/lỗ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-white/5">
                <td className="py-1.5 pr-2 text-zinc-200">
                  {r.key}
                  <span aria-hidden className="mt-1 block h-1 rounded-full" style={{ width: `${(Math.abs(r.pnl) / max) * 100}%`, background: r.pnl >= 0 ? '#10b981' : '#f43f5e' }} />
                </td>
                <td className="py-1.5 text-right text-zinc-400">{r.count}</td>
                <td className="py-1.5 text-right text-zinc-400">{Math.round(r.winRate)}%</td>
                <td className={`py-1.5 text-right ${tone(r.avgPct)}`}>{pct(r.avgPct)}</td>
                <td className={`py-1.5 text-right font-semibold ${tone(r.pnl)}`}>{money(r.pnl, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function LessonsTab({ period }: { period: Period | null }) {
  const { ledger, trades } = useJournal();
  const [find, setFind] = useState('');
  const bounds = periodBounds(period);
  const closed = ledger.closed.filter((c) => within(c.closeDate!, bounds));
  const s = tradeStats(closed);
  const notes = sortTrades(trades)
    .reverse()
    .filter((t) => within(t.tradeDate, bounds))
    .filter((t) => t.lesson || t.reason)
    .filter((t) => !find || `${t.symbol} ${t.reason} ${t.lesson} ${t.mistakes.join(' ')} ${t.emotion} ${t.setup}`.toLowerCase().includes(find.toLowerCase()));

  const insights: string[] = [];
  if (s.count >= 5) {
    if (s.avgHoldLoss > s.avgHoldWin * 1.3 && s.count > s.wins && s.wins > 0)
      insights.push(`Bạn giữ lệnh lỗ lâu hơn lệnh lãi (${Math.round(s.avgHoldLoss)} so với ${Math.round(s.avgHoldWin)} ngày).`);
    if (s.payoff !== null && s.payoff < 1) insights.push(`Lệnh lỗ trung bình (${pct(s.avgLossPct)}) lớn hơn lệnh lãi trung bình (${pct(s.avgWinPct)}).`);
    const worst = groupBy(closed, mistakesOf).filter((r) => r.pnl < 0).pop();
    if (worst) insights.push(`Lỗi tốn tiền nhất: “${worst.key}”, ${worst.count} lần, ${money(worst.pnl, true)}.`);
    const best = groupBy(closed, (c) => [c.setup])[0];
    if (best && best.pnl > 0) insights.push(`Kiểu vào lệnh hiệu quả nhất: “${best.key}” (${money(best.pnl, true)}, thắng ${Math.round(best.winRate)}%).`);
  }

  return (
    <div className="space-y-4">
      <DisciplineCard closed={closed} />
      <RRCard closed={closed} />
      <Card title="Điều rút ra từ số liệu" hint={`Tính trên ${s.count} vòng đã đóng`}>
        {s.count < 5 ? (
          <p className="text-sm text-zinc-500">Cần ít nhất 5 vòng đã đóng để nhận xét (hiện có {s.count}).</p>
        ) : insights.length === 0 ? (
          <p className="text-sm text-zinc-500">Chưa thấy thói quen xấu nào nổi bật.</p>
        ) : (
          <ul className="space-y-1.5 text-sm text-zinc-200">
            {insights.map((i) => <li key={i}>• {i}</li>)}
          </ul>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <GroupTable title="Theo kiểu vào lệnh" rows={groupBy(closed, (c) => [c.setup])} empty="Chọn “Kiểu vào lệnh” khi ghi lệnh mua." />
        <GroupTable title="Theo tâm lý lúc mua" rows={groupBy(closed, (c) => [c.emotion])} empty="Chọn “Tâm lý” khi ghi lệnh mua." />
        <GroupTable title="Theo lỗi mắc phải" rows={groupBy(closed, mistakesOf)} empty="Chưa đánh dấu lỗi nào." />
      </div>
      <Card title="Sổ ghi chép" action={<input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Tìm mã, từ khoá, lỗi…" className={`${inputCls} !w-56 !py-1.5`} />}>
        {notes.length === 0 ? (
          <Empty>Không có ghi chép phù hợp.</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {notes.map((t) => (
              <li key={t.id} className="py-2.5 text-xs">
                <p className="text-zinc-500">
                  <Link href={`/journal/${t.symbol}`} className="font-mono font-bold text-zinc-100 hover:text-emerald-300">{t.symbol}</Link> · {SIDE_TEXT[t.side]} {dmy(t.tradeDate)}
                  {(t.side === 'BUY' || t.side === 'SELL') && ` · giá ${price(t.price)}`}
                  {t.mistakes.length > 0 && <span className="text-rose-400"> · {t.mistakes.join(', ')}</span>}
                </p>
                {t.reason && <p className="mt-1 whitespace-pre-wrap text-zinc-300">{t.reason}</p>}
                {t.lesson && <p className="mt-1 whitespace-pre-wrap text-amber-200/90">Bài học: {t.lesson}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
