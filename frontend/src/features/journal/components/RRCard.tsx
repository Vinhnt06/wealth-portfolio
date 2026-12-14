'use client';

/** Kỷ luật lời/rủi ro trên các vòng đã đóng, so với mức R:R bạn muốn. */
import React from 'react';
import type { Cycle } from '../utils/ledger';
import { rrStats } from '../utils/rr';
import { useJournal } from './JournalProvider';
import { Card, Chips, price as fmt, tone } from './ui';

const r = (v: number) => `${v > 0 ? '+' : ''}${fmt(+v.toFixed(2))}R`;

function Cell({ label, value, sub, cls = 'text-white' }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-lg bg-zinc-900/60 p-3">
      <p className="text-[11px] text-zinc-500">{label}</p>
      <p className={`mt-0.5 text-lg font-semibold ${cls}`}>{value}</p>
      {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
    </div>
  );
}

export function RRCard({ closed }: { closed: Cycle[] }) {
  const { targetRR, setTargetRR } = useJournal();
  const s = rrStats(closed);
  const options = ['1,5', '2', '2,5', '3'];
  const ratio = (v: number | null) => (v === null ? '—' : `1:${fmt(+v.toFixed(1))}`);

  let verdict = '';
  if (s.count >= 5 && s.avgR !== null) {
    if (s.avgR <= 0) verdict = `Cách giao dịch hiện tại đang lỗ kỳ vọng: trung bình ${r(s.avgR)} mỗi lệnh.`;
    else if (s.realRR !== null && s.realRR < targetRR) verdict = `Có lãi kỳ vọng ${r(s.avgR)} mỗi lệnh, nhưng lời thực tế ${ratio(s.realRR)} còn thấp hơn mức bạn muốn ${ratio(targetRR)}.`;
    else verdict = `Đang đúng hướng: trung bình ${r(s.avgR)} mỗi lệnh.`;
  }

  return (
    <Card title="Lời / rủi ro (R)" hint={`1R = số tiền chịu mất khi chạm cắt lỗ đặt lần đầu. Tính trên ${s.count} vòng đã đóng có cắt lỗ.`}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
        R:R bạn muốn đạt
        <Chips options={options.map((o) => `1:${o}`)} value={[`1:${fmt(targetRR)}`]} onChange={(v) => setTargetRR(Number(v.slice(2).replace(',', '.')))} />
      </div>
      {s.count === 0 ? (
        <p className="text-sm text-zinc-500">Đặt cắt lỗ và mục tiêu khi mua; bán xong một vòng là có số liệu.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            <Cell label="R:R lúc đặt kế hoạch" value={ratio(s.plannedRR)} />
            <Cell label="R:R thực tế" value={ratio(s.realRR)} sub={`lãi TB ${s.avgWinR === null ? '—' : r(s.avgWinR)} · lỗ TB ${s.avgLossR === null ? '—' : r(s.avgLossR)}`} />
            <Cell label="Trung bình mỗi lệnh" value={s.avgR === null ? '—' : r(s.avgR)} cls={tone(s.avgR ?? 0)} />
            <Cell label="Tỷ lệ thắng" value={s.winRate === null ? '—' : `${Math.round(s.winRate)}%`} sub={s.breakevenWinRate === null ? undefined : `cần từ ${Math.ceil(s.breakevenWinRate)}% để hoà vốn`} />
            <Cell label="Đạt mục tiêu" value={s.targetCount ? `${s.targetHits}/${s.targetCount}` : '—'} />
            <Cell label="Lỗ quá 1R" value={`${s.overLoss} lần`} sub="không cắt đúng điểm" cls={s.overLoss ? 'text-rose-400' : 'text-white'} />
          </div>
          <p className="mt-3 text-sm text-zinc-200">{verdict || 'Cần ít nhất 5 vòng để kết luận.'}</p>
        </>
      )}
      {s.noStop > 0 && <p className="mt-2 text-[11px] text-amber-300">{s.noStop} vòng không đặt cắt lỗ nên không tính được R.</p>}
    </Card>
  );
}
