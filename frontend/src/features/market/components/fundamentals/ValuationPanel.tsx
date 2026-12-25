'use client';

import React from 'react';
import { mean } from '../../fundamentals/facts';
import { DASH, fmt, fmtDong, fmtPct, fmtSigned, fmtX } from '../../fundamentals/format';
import type { Evaluated } from '../../fundamentals/market';
import type { FundamentalsPayload } from '../../fundamentals/payload';
import type { Num } from '../../fundamentals/types';
import type { Valuation } from '../../fundamentals/valuation';
import { PeriodChart, SERIES } from './charts';
import { Card, Pill, signTone } from './ui';

/** Thước giá: khoảng ước tính, giá trị ước tính và thị giá trên cùng một trục */
export function FairValueScale({ v, price }: { v: Valuation; price: number }) {
  if (!v.fair || v.low === null || v.high === null) return null;
  const points = [v.low, v.high, v.fair, price];
  const max = Math.max(...points) * 1.12;
  const min = Math.max(0, Math.min(...points) * 0.8);
  const at = (x: number) => `${((x - min) / (max - min)) * 100}%`;
  return (
    <div className="mt-5">
      <div className="relative h-2 rounded-full bg-zinc-800">
        <span className="absolute h-full rounded-full bg-sky-500/40" style={{ left: at(v.low), width: `calc(${at(v.high)} - ${at(v.low)})` }} />
        <span className="absolute -top-1 h-4 w-1 -translate-x-1/2 rounded bg-sky-400 ring-2 ring-zinc-900" style={{ left: at(v.fair) }} />
        <span className="absolute -top-1 h-4 w-1 -translate-x-1/2 rounded bg-zinc-50 ring-2 ring-zinc-900" style={{ left: at(price) }} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <span className="flex items-center gap-1.5 text-zinc-400">
          <span className="h-3 w-1 rounded bg-sky-400" />
          Ước tính <b className="font-mono tabular-nums text-zinc-100">{fmtDong(v.fair)}</b>
        </span>
        <span className="flex items-center gap-1.5 text-zinc-400">
          <span className="h-3 w-1 rounded bg-zinc-50" />
          Thị giá <b className="font-mono tabular-nums text-zinc-100">{fmtDong(price)}</b>
        </span>
        <span className="col-span-2 flex items-center gap-1.5 text-zinc-400">
          <span className="h-2 w-3 rounded-sm bg-sky-500/40" />
          Khoảng giữa các cách tính <b className="font-mono tabular-nums text-zinc-100">{fmtDong(v.low)} – {fmtDong(v.high)}</b>
        </span>
      </div>
    </div>
  );
}

function Methods({ v, price }: { v: Valuation; price: Num }) {
  const max = Math.max(price ?? 0, ...v.methods.filter((m) => m.used).map((m) => m.value ?? 0)) * 1.08 || 1;
  return (
    <ul className="space-y-3">
      {v.methods.map((m) => {
        const gap = m.value && price ? (m.value / price - 1) * 100 : null;
        const over = (m.value ?? 0) > max;
        return (
          <li key={m.id} className={m.used ? '' : 'opacity-60'}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
              <span className="text-zinc-200">
                {m.label}
                {!m.used && <span className="ml-2 text-[11px] text-zinc-400">không dùng: {m.note}</span>}
              </span>
              <span className="font-mono tabular-nums text-zinc-100">
                {fmtDong(m.value)}
                {m.value && gap !== null ? <span className={`ml-2 inline-block w-14 text-right ${m.used ? signTone(gap) : 'text-zinc-500'}`}>{fmtSigned(gap, 0)}</span> : null}
              </span>
            </div>
            <div className="relative mt-1.5 h-2 rounded-r bg-zinc-800/60" title={m.value ? `${m.label}: ${fmtDong(m.value)} đồng` : undefined}>
              {m.value && <span className={`absolute h-full rounded-r ${m.used ? '' : 'bg-zinc-600'}`} style={{ width: `${over ? 100 : (m.value / max) * 100}%`, background: m.used ? SERIES.blue : undefined }} />}
              {price ? <span className="absolute -top-1 h-4 w-0.5 bg-zinc-50" style={{ left: `${(price / max) * 100}%` }} /> : null}
            </div>
          </li>
        );
      })}
      {price ? (
        <li className="flex items-center gap-2 text-[11px] text-zinc-400">
          <span className="h-3 w-0.5 bg-zinc-50" />
          Vạch trắng là thị giá {fmtDong(price)}
        </li>
      ) : null}
    </ul>
  );
}

function OwnHistory({ data, kind, now }: { data: FundamentalsPayload; kind: 'pe' | 'pb'; now: Num }) {
  const points = data.history.filter((h) => h[kind] !== null);
  const title = kind === 'pe' ? 'P/E so với chính cổ phiếu này' : 'P/B so với chính cổ phiếu này';
  if (points.length < 12) return <Card title={title}><p className="text-xs text-zinc-400">{data.partial ? 'Nguồn số liệu đang chậm nên chưa lấy được phần này. Mở lại mã sau ít phút.' : 'Chưa đủ 12 tháng số liệu để so sánh.'}</p></Card>;
  const values = points.map((h) => h[kind] as number);
  // P/E tăng vọt khi lợi nhuận gần 0: cắt bớt để phần còn lại đọc được
  const sorted = [...values].sort((a, b) => a - b);
  const cap = sorted[Math.floor((sorted.length - 1) * 0.5)] * 4;
  const avg = mean(values.filter((x) => x <= cap)) ?? 0;
  const digits = kind === 'pe' ? 1 : 2;
  const cheaperThan = now === null ? null : (values.filter((x) => x > now).length / values.length) * 100;
  const rows = points.map((h) => ({ label: `${h.d.slice(5, 7)}/${h.d.slice(2, 4)}`, [kind]: Math.min(h[kind] as number, cap) }));
  return (
    <Card
      title={title}
      note={
        now === null
          ? 'Hiện không có P/E vì 4 quý gần nhất lỗ.'
          : `Hiện ${fmtX(now, digits)}, bình quân 5 năm ${fmtX(avg, digits)}. Thấp hơn ${fmt(cheaperThan, 0)}% số tháng trong 5 năm qua.`
      }
    >
      <PeriodChart rows={rows} series={[{ key: kind, label: kind === 'pe' ? 'P/E' : 'P/B', color: SERIES.blue, type: 'line' }]} format={(x) => fmtX(x, digits)} tick={(x) => fmt(x, kind === 'pe' ? 0 : 1)} height={190} mean={{ value: avg, label: 'Bình quân 5 năm' }} />
    </Card>
  );
}

export function ValuationPanel({ data, e }: { data: FundamentalsPayload; e: Evaluated }) {
  const { valuation: v, facts: f } = e;
  const m = data.peers.med;
  const fcfYield = f.fcf[4] !== null && f.mcap ? (f.fcf[4] / f.mcap) * 100 : null;
  const rows: [string, string, string, string][] = [
    ['P/E', fmtX(f.pe), fmtX(m.pe), 'Giá gấp mấy lần lợi nhuận một năm'],
    ['P/B', fmtX(f.pb, 2), fmtX(m.pb, 2), 'Giá gấp mấy lần giá trị sổ sách'],
    ...(f.c.k === 'CT' ? ([['EV/EBITDA', fmtX(f.evEbitda), fmtX(m.evEbitda), 'Giá cả doanh nghiệp, tính cả nợ, so với lợi nhuận trước khấu hao']] as [string, string, string, string][]) : []),
    ['PEG', fmt(v.peg, 2), DASH, 'P/E chia tốc độ tăng lợi nhuận, dưới 1 là rẻ so với tăng trưởng'],
    ['Suất cổ tức tiền mặt', fmtPct(f.divYield), fmtPct(m.divYield), 'Cổ tức đã trả trong 4 quý so với vốn hoá'],
    ...(f.c.k === 'CT'
      ? ([
          ['Dòng tiền tự do / vốn hoá', fmtPct(fcfYield), DASH, 'Tiền còn lại sau đầu tư so với vốn hoá'],
          ['Tiền thu về / lợi nhuận', fmtX(f.cfoNp, 2), fmtX(m.cfoNp, 2), 'Dòng tiền kinh doanh so với lợi nhuận, 3 kỳ gần đây'],
        ] as [string, string, string, string][])
      : []),
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card title="Giá trị ước tính" aside={v.fair ? <Pill tone={v.confidence === 'cao' ? 'good' : v.confidence === 'trung bình' ? 'warn' : 'bad'}>Tin cậy {v.confidence}</Pill> : undefined}>
          {v.fair ? (
            <>
              <div className="font-mono text-3xl font-black tabular-nums text-zinc-50">{fmtDong(v.fair)}</div>
              {f.price ? (
                <p className="mt-1 text-xs text-zinc-400">
                  <span className={`font-mono font-bold ${signTone(v.upside)}`}>{fmtSigned(v.upside, 0)}</span> so với thị giá {fmtDong(f.price)}
                </p>
              ) : null}
              {f.price ? <FairValueScale v={v} price={f.price} /> : null}
              <p className="mt-4 border-t border-zinc-800/80 pt-4 text-xs leading-relaxed text-zinc-400">
                Đây là mức giữa của {v.usedCount} cách tính, dựa trên báo cáo đã công bố. Đây không phải giá mục tiêu và không cho biết khi nào giá sẽ về mức đó.
                {v.normalized && ' Lợi nhuận 4 quý cao bất thường nên phần định giá chỉ dùng mức giữa lợi nhuận này và bình quân 3 năm.'}
              </p>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-zinc-400">Chưa đủ hai cách tính cho kết quả, thường vì doanh nghiệp đang lỗ hoặc vốn chủ âm.</p>
          )}
        </Card>
        <Card title="Kết quả của từng cách" note="Đồng mỗi cổ phiếu, kèm chênh lệch so với thị giá">
          <Methods v={v} price={f.price} />
        </Card>
      </div>
      <Card title="Các hệ số giá" note={`So với mức giữa của ngành ${data.sector}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] text-zinc-500">
                <th className="pb-2 font-medium">Hệ số</th>
                <th className="pb-2 text-right font-medium">{data.symbol}</th>
                <th className="pb-2 text-right font-medium">Ngành</th>
                <th className="hidden pb-2 pl-6 font-medium sm:table-cell">Ý nghĩa</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, own, sector, hint]) => (
                <tr key={k} className="border-t border-zinc-800/70">
                  <td className="py-2 text-zinc-200">{k}</td>
                  <td className="py-2 text-right font-mono font-semibold tabular-nums text-zinc-50">{own}</td>
                  <td className="py-2 text-right font-mono tabular-nums text-zinc-400">{sector}</td>
                  <td className="hidden py-2 pl-6 text-zinc-400 sm:table-cell">{hint}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <OwnHistory data={data} kind="pe" now={f.pe} />
        <OwnHistory data={data} kind="pb" now={f.pb} />
      </div>
    </div>
  );
}
