'use client';

/** Có giữ kỷ luật không: điểm chung, từng quy tắc và chỗ đã phá. */
import React from 'react';
import { brokenRules, checkCycle, disciplineSummary, RULES } from '../utils/discipline';
import type { Cycle } from '../utils/ledger';
import { useJournal } from './JournalProvider';
import { movesOf } from '../utils/stopMove';
import { Card, dmy } from './ui';

export function DisciplineCard({ closed }: { closed: Cycle[] }) {
  const { positions, targetRR, moves } = useJournal();
  const items = [
    ...positions.map((p) => ({ symbol: p.symbol, when: 'đang giữ', checks: checkCycle(p.cycle, targetRR, { price: p.price, stopLoss: p.stopLoss }, p.stopMoves) })),
    ...closed.map((c) => ({ symbol: c.symbol, when: `bán ${dmy(c.closeDate!)}`, checks: checkCycle(c, targetRR, undefined, movesOf(moves, c.symbol, c.openDate, c.closeDate)) })),
  ];
  const { rules, score } = disciplineSummary(items);
  const broken = items.flatMap((i) => brokenRules(i.checks).map((k) => `${i.symbol} (${i.when}): ${RULES[k].broken}`));
  const color = score === null ? 'text-zinc-400' : score >= 90 ? 'text-emerald-400' : score >= 70 ? 'text-amber-300' : 'text-rose-400';

  return (
    <Card title="Kỷ luật" hint="Tính trên mã đang giữ và các vòng đã đóng trong kỳ">
      {score === null ? (
        <p className="text-sm text-zinc-500">Chưa có lệnh để chấm.</p>
      ) : (
        <>
          <p className={`text-2xl font-semibold ${color}`}>
            {Math.round(score)}% <span className="text-xs font-normal text-zinc-500">đúng quy tắc</span>
          </p>
          <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
            {rules.map((r) => (
              <li key={r.key} className="flex justify-between gap-3 border-b border-white/5 py-1">
                <span className="text-zinc-300">{RULES[r.key].label}</span>
                <span className={r.total === 0 ? 'text-zinc-600' : r.passed === r.total ? 'text-emerald-400' : 'text-rose-400'}>
                  {r.total === 0 ? 'chưa có' : `${r.passed}/${r.total}`}
                </span>
              </li>
            ))}
          </ul>
          {broken.length > 0 && (
            <ul className="mt-3 space-y-0.5 text-xs text-rose-300">
              {broken.slice(0, 6).map((b, i) => <li key={i}>✗ {b}</li>)}
              {broken.length > 6 && <li className="text-zinc-500">và {broken.length - 6} chỗ nữa</li>}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
