'use client';

import React from 'react';
import { DASH, fmt, fmtUnit } from '../../fundamentals/format';
import type { Evaluated } from '../../fundamentals/market';
import type { FundamentalsPayload } from '../../fundamentals/payload';
import { ScoreGroups } from './OverviewPanel';
import { Card, ScoreBar, TONE, toneOfScore } from './ui';

export function ScorePanel({ data, e }: { data: FundamentalsPayload; e: Evaluated }) {
  const { score } = e;
  return (
    <div className="space-y-4">
      <Card title={`${score.criteria.length} tiêu chí, 6 nhóm`} note={`Tổng ${fmt(score.total)} điểm. Riêng chất lượng doanh nghiệp, không tính giá: ${fmt(score.quality)} điểm.`}>
        <ScoreGroups e={e} data={data} />
      </Card>
      <Card title="Bảng chấm điểm" note="Mỗi ô ghi số của doanh nghiệp, dòng dưới là mức giữa của ngành (nhóm Ngành so với toàn thị trường)">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] text-zinc-500">
                <th className="pb-2 font-medium">Tiêu chí</th>
                <th className="pb-2 pl-3 text-right font-medium">Gần nhất</th>
                <th className="hidden pb-2 pl-3 text-right font-medium md:table-cell">Bình quân 5 kỳ</th>
                <th className="pb-2 pl-4 text-right font-medium sm:w-40 sm:text-left">Điểm</th>
                <th className="hidden pb-2 pl-3 text-right font-medium sm:table-cell">Trọng số</th>
                <th className="hidden pb-2 pl-5 font-medium lg:table-cell">Mốc đạt điểm tối đa</th>
              </tr>
            </thead>
            {score.groups.map((g) => (
              <tbody key={g.id}>
                <tr className="border-t border-zinc-700">
                  <th colSpan={6} scope="colgroup" className="pb-1 pt-4 text-left text-xs font-bold text-zinc-100">
                    {g.label} <span className="ml-1 font-mono font-normal text-zinc-400">{fmt(g.score)}/10</span>
                  </th>
                </tr>
                {score.criteria
                  .filter((c) => c.group === g.id)
                  .map((c) => (
                    <tr key={c.id} className="border-t border-zinc-800/60">
                      <td className="py-2 pr-2 text-zinc-300">{c.label}</td>
                      <td className="py-2 pl-3 text-right font-mono tabular-nums">
                        <div className="text-zinc-50">{fmtUnit(c.now, c.unit)}</div>
                        <div className="text-[10px] text-zinc-500">{c.peerNow === null ? DASH : fmtUnit(c.peerNow, c.unit)}</div>
                      </td>
                      <td className="hidden py-2 pl-3 text-right font-mono tabular-nums md:table-cell">
                        <div className="text-zinc-200">{c.avg5 === null ? DASH : fmtUnit(c.avg5, c.unit)}</div>
                        <div className="text-[10px] text-zinc-500">{c.peerAvg5 === null ? '' : fmtUnit(c.peerAvg5, c.unit)}</div>
                      </td>
                      <td className="py-2 pl-4">
                        <span className={`block text-right font-mono font-semibold tabular-nums sm:hidden ${TONE[toneOfScore(c.score)].text}`}>{fmt(c.score)}</span>
                        <ScoreBar score={c.score} className="hidden sm:flex" />
                      </td>
                      <td className="hidden py-2 pl-3 text-right font-mono tabular-nums text-zinc-400 sm:table-cell">{fmt(c.weight)}%</td>
                      <td className="hidden py-2 pl-5 text-zinc-400 lg:table-cell">{c.goal}</td>
                    </tr>
                  ))}
              </tbody>
            ))}
          </table>
        </div>
      </Card>
    </div>
  );
}
