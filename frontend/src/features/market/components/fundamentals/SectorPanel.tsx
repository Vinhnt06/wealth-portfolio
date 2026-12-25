'use client';

import React, { useMemo, useState } from 'react';
import { fmt, fmtPct, fmtSigned, fmtX } from '../../fundamentals/format';
import type { FundamentalsPayload, PeerRow } from '../../fundamentals/payload';
import { Card, CARD_BG, signTone, TONE, toneOfGrade } from './ui';

type SortKey = 'total' | 'mcap' | 'pe' | 'pb' | 'roe' | 'nm' | 'de' | 'revG' | 'npG' | 'upside';
const COLUMNS: { key: SortKey; label: string; show: (r: PeerRow) => React.ReactNode }[] = [
  { key: 'mcap', label: 'Vốn hoá (tỷ)', show: (r) => fmt(r.mcap, 0) },
  { key: 'pe', label: 'P/E', show: (r) => fmtX(r.pe) },
  { key: 'pb', label: 'P/B', show: (r) => fmtX(r.pb, 2) },
  { key: 'roe', label: 'ROE', show: (r) => fmtPct(r.roe) },
  { key: 'nm', label: 'Biên ròng', show: (r) => fmtPct(r.nm) },
  { key: 'de', label: 'Nợ/vốn chủ', show: (r) => fmtX(r.de, 2) },
  { key: 'revG', label: 'Doanh thu tăng', show: (r) => <span className={signTone(r.revG)}>{fmtSigned(r.revG, 0)}</span> },
  { key: 'npG', label: 'Lợi nhuận tăng', show: (r) => <span className={signTone(r.npG)}>{fmtSigned(r.npG, 0)}</span> },
  { key: 'upside', label: 'Ước tính / giá', show: (r) => <span className={signTone(r.upside)}>{fmtSigned(r.upside, 0)}</span> },
  { key: 'total', label: 'Điểm', show: (r) => <span className={TONE[toneOfGrade(r.grade)].text}>{fmt(r.total)} {r.grade}</span> },
];
/** Các hệ số này càng thấp càng rẻ hoặc càng an toàn: bấm lần đầu thì xếp từ thấp lên */
const LOW_FIRST = new Set<SortKey>(['pe', 'pb', 'de']);

export function SectorPanel({ data, onSelectSymbol }: { data: FundamentalsPayload; onSelectSymbol: (symbol: string) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'mcap', asc: false });
  const rows = useMemo(
    () =>
      [...data.peerRows].sort((a, b) => {
        const [x, y] = [a[sort.key], b[sort.key]];
        if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
        return sort.asc ? x - y : y - x;
      }),
    [data.peerRows, sort]
  );
  const { peers } = data;
  const tiles: [string, string, string][] = [
    ['Doanh thu tăng', fmtSigned(peers.standing.revG.now, 0), `thị trường ${fmtSigned(peers.standing.revG.market, 0)}`],
    ['Lợi nhuận tăng', fmtSigned(peers.standing.npG.now, 0), `thị trường ${fmtSigned(peers.standing.npG.market, 0)}`],
    ['ROE toàn ngành', fmtPct(peers.standing.roe.now), `thị trường ${fmtPct(peers.standing.roe.market)}`],
    ['Số doanh nghiệp tăng lãi', fmtPct(peers.standing.upShare.now, 0), `thị trường ${fmtPct(peers.standing.upShare.market, 0)}`],
  ];
  return (
    <div className="space-y-4">
      <Card title={`Ngành ${data.sector}`} note={`${peers.count} doanh nghiệp. Tăng trưởng là mức giữa của ngành, 4 quý gần nhất so với 4 quý trước đó.`}>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {tiles.map(([label, value, note]) => (
            <div key={label}>
              <div className="text-[11px] text-zinc-400">{label}</div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-zinc-50">{value}</div>
              <div className="text-[11px] text-zinc-500">{note}</div>
            </div>
          ))}
        </div>
      </Card>
      <Card title="So với các doanh nghiệp cùng ngành" note={`${data.symbol} xếp ${data.sectorRank.pos}/${data.sectorRank.total} theo điểm.${data.sectorRank.total > rows.length ? ` Bảng hiện ${rows.length} mã lớn nhất.` : ''} Bấm tên cột để xếp lại, bấm mã để mở.`}>
        <div className="max-h-[560px] overflow-auto pr-2">
          <table className="w-full min-w-[820px] text-xs">
            <thead className={`sticky top-0 z-10 ${CARD_BG}`}>
              <tr className="text-[11px] text-zinc-400">
                <th className={`sticky left-0 ${CARD_BG} pb-2 text-left font-medium`}>Mã</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} className="pb-2 pl-3 text-right font-medium" aria-sort={sort.key === c.key ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className={`whitespace-nowrap hover:text-zinc-100 ${sort.key === c.key ? 'text-zinc-100' : ''}`} onClick={() => setSort((s) => ({ key: c.key, asc: s.key === c.key ? !s.asc : LOW_FIRST.has(c.key) }))}>
                      {c.label}
                      {sort.key === c.key ? (sort.asc ? ' ↑' : ' ↓') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const own = r.s === data.symbol;
                const bg = own ? 'bg-zinc-800' : CARD_BG;
                return (
                  <tr key={r.s} className={`border-t border-zinc-800/70 ${own ? bg : 'hover:bg-zinc-800/40'}`}>
                    <td className={`sticky left-0 py-2 pr-3 ${bg}`}>
                      <button type="button" disabled={own} onClick={() => onSelectSymbol(r.s)} className="text-left">
                        <span className={`font-mono font-bold ${own ? 'text-zinc-50' : 'text-emerald-400 hover:text-emerald-300'}`}>{r.s}</span>
                        <span className="block max-w-[120px] truncate text-[10px] text-zinc-500 sm:max-w-[170px]" title={r.n}>
                          {r.n}
                        </span>
                      </button>
                    </td>
                    {COLUMNS.map((c) => (
                      <td key={c.key} className="py-2 pl-3 text-right font-mono tabular-nums text-zinc-200">
                        {c.show(r)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
