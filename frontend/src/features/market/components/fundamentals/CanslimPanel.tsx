'use client';

import React from 'react';
import { CheckCircle, MinusCircle, XCircle } from '@phosphor-icons/react';
import type { CanslimRow } from '../../fundamentals/insights';
import { Card } from './ui';

export function CanslimPanel({ rows }: { rows: CanslimRow[] }) {
  const known = rows.filter((r) => r.pass !== null);
  const passed = known.filter((r) => r.pass).length;
  return (
    <Card
      title={`Đạt ${passed}/${known.length} tiêu chí CANSLIM`}
      note={`Bộ lọc của William O'Neil tìm cổ phiếu tăng trưởng đang dẫn đầu, kết hợp báo cáo tài chính với diễn biến giá.${known.length < rows.length ? ` ${rows.length - known.length} tiêu chí chưa có số liệu.` : ''}`}
    >
      <ul className="divide-y divide-zinc-800/70">
        {rows.map((r) => (
          <li key={r.letter} className="grid grid-cols-[2rem_1fr_auto] items-center gap-x-3 gap-y-1 py-3">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-zinc-800 font-mono text-sm font-black text-zinc-100">{r.letter}</span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100">{r.name}</div>
              <div className="text-[11px] text-zinc-400">{r.question}</div>
            </div>
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              {r.pass === null ? <MinusCircle className="h-4 w-4 text-zinc-500" /> : r.pass ? <CheckCircle className="h-4 w-4 text-emerald-400" weight="fill" /> : <XCircle className="h-4 w-4 text-rose-400" weight="fill" />}
              <span className={r.pass === null ? 'text-zinc-500' : r.pass ? 'text-emerald-300' : 'text-rose-300'}>{r.pass === null ? 'Chưa rõ' : r.pass ? 'Đạt' : 'Chưa đạt'}</span>
            </span>
            <div className="col-start-2 col-end-4 flex flex-wrap gap-x-4 text-[11px] text-zinc-500">
              <span>
                Hiện tại <b className="font-mono font-semibold text-zinc-200">{r.value}</b>
              </span>
              <span>Cần {r.goal}</span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
