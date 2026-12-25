'use client';

import React from 'react';
import { ArrowDown, ArrowUp, CheckCircle, Warning, WarningOctagon } from '@phosphor-icons/react';
import { growth, type PeerStats } from '../../fundamentals/facts';
import { DASH, fmt, fmtPct, fmtSigned, fmtTy, fmtX } from '../../fundamentals/format';
import { explain, flagsOf, topDrivers, type Flag } from '../../fundamentals/insights';
import type { Evaluated } from '../../fundamentals/market';
import type { FundamentalsPayload } from '../../fundamentals/payload';
import { contribution, type Criterion, type GroupId } from '../../fundamentals/scoring';
import type { CompanyRecord, Num } from '../../fundamentals/types';
import { PeriodChart, SERIES, Sparkline, StrengthRadar } from './charts';
import { Card, Pill, ScoreBar, signTone } from './ui';
import { FairValueScale } from './ValuationPanel';

const RADAR_LABEL: Record<GroupId, string> = { industry: 'Ngành', scale: 'Quy mô', liquidity: 'Thanh toán', profit: 'Hiệu quả', capital: 'Cơ cấu vốn', value: 'Định giá' };
const FLAG_ICON: Record<Flag['tone'], React.ReactNode> = {
  bad: <WarningOctagon className="h-4 w-4 text-rose-400" weight="fill" />,
  warn: <Warning className="h-4 w-4 text-amber-400" weight="fill" />,
  good: <CheckCircle className="h-4 w-4 text-emerald-400" weight="fill" />,
};

function Driver({ x, peers }: { x: Criterion; peers: PeerStats }) {
  const v = contribution(x);
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-zinc-200">{x.label}</div>
        <div className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">{explain(x, peers)}</div>
      </div>
      <div className="shrink-0 text-right">
        <div className={`font-mono text-xs font-bold tabular-nums ${signTone(v)}`}>{fmtSigned(v).replace('%', '')} điểm</div>
        <div className="mt-0.5 font-mono text-[10px] text-zinc-500">{fmt(x.score)}/10</div>
      </div>
    </li>
  );
}

interface Kpi {
  label: string;
  value: string;
  sector: string;
  trend: Num[];
  delta?: Num;
}

function kpis(e: Evaluated, peers: PeerStats): Kpi[] {
  const { facts: f } = e;
  const { c } = f;
  const m = peers.med;
  const base: Kpi[] = [
    { label: c.k === 'NH' ? 'Tổng thu nhập 4 quý' : 'Doanh thu 4 quý', value: fmtTy(c.rev[4], true), sector: `tăng ${fmtPct(m.revG, 0)}`, trend: c.rev, delta: f.revG },
    { label: 'Lợi nhuận 4 quý', value: fmtTy(c.np[4], true), sector: `tăng ${fmtPct(m.npG, 0)}`, trend: c.np, delta: f.npG },
    { label: 'ROE', value: fmtPct(f.roe[4]), sector: fmtPct(m.roe), trend: f.roe },
    { label: 'ROA', value: fmtPct(f.roa[4]), sector: fmtPct(m.roa), trend: f.roa },
  ];
  if (c.k === 'NH')
    return [
      ...base,
      { label: 'Biên lãi thuần (NIM)', value: fmtPct(c.b?.nim, 2), sector: fmtPct(m.nim, 2), trend: [] },
      { label: 'Chi phí / thu nhập (CIR)', value: fmtPct(c.b?.cir), sector: fmtPct(m.cir), trend: [] },
      { label: 'Tỷ lệ nợ xấu', value: fmtPct(c.b?.npl, 2), sector: fmtPct(m.npl, 2), trend: [] },
      { label: 'Dự phòng / nợ xấu', value: fmtPct(c.b?.llr, 0), sector: fmtPct(m.llr, 0), trend: [] },
    ];
  return [
    ...base,
    { label: 'Biên lợi nhuận gộp', value: fmtPct(f.gm[4]), sector: fmtPct(m.gm), trend: f.gm },
    { label: 'Biên lợi nhuận ròng', value: fmtPct(f.nm[4]), sector: fmtPct(m.nm), trend: f.nm },
    { label: 'Nợ phải trả / vốn chủ', value: fmtX(f.de[4], 2), sector: fmtX(m.de, 2), trend: f.de },
    { label: 'Thanh toán hiện hành', value: fmtX(c.cur[4], 2), sector: fmtX(m.cur, 2), trend: c.cur },
  ];
}

function QuarterStrip({ record }: { record: CompanyRecord }) {
  const six = record.quarters.slice(-6).reverse();
  const before = (p: { y: number; q: number }) => record.quarters.find((x) => x.y === p.y - 1 && x.q === p.q);
  const change = (now: Num, was: Num | undefined) => (was != null && was <= 0 && now !== null ? (now > 0 ? 'từ lỗ sang lãi' : 'vẫn lỗ') : fmtSigned(growth(now, was), 0));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-xs">
        <thead>
          <tr className="text-left text-[11px] text-zinc-500">
            <th className="pb-2 font-medium">Quý</th>
            <th className="pb-2 text-right font-medium">{record.kind === 'NH' ? 'Thu nhập' : 'Doanh thu'}</th>
            <th className="pb-2 text-right font-medium">so cùng kỳ</th>
            <th className="pb-2 text-right font-medium">Lợi nhuận</th>
            <th className="pb-2 text-right font-medium">so cùng kỳ</th>
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {six.map((p) => {
            const was = before(p);
            return (
              <tr key={p.e} className="border-t border-zinc-800/70">
                <td className="py-2 text-zinc-300">{`Q${p.q}/${p.y}`}</td>
                <td className="py-2 text-right text-zinc-200">{fmtTy(p.rev)}</td>
                <td className={`py-2 text-right ${signTone(growth(p.rev, was?.rev))}`}>{change(p.rev, was?.rev)}</td>
                <td className={`py-2 text-right ${(p.np ?? 0) < 0 ? 'text-rose-400' : 'text-zinc-200'}`}>{fmtTy(p.np)}</td>
                <td className={`py-2 text-right ${signTone(growth(p.np, was?.np))}`}>{change(p.np, was?.np)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function OverviewPanel({ data, e, onOpen }: { data: FundamentalsPayload; e: Evaluated; onOpen: (tab: 'valuation' | 'score' | 'financials') => void }) {
  const { peers, record } = data;
  const { valuation: v, facts: f, score } = e;
  const drivers = topDrivers(score.criteria);
  const flags = record ? flagsOf(record, e) : [];
  const five = [...f.c.ys.map((y) => (y ? String(y) : '')), '4 quý'];
  const rows = five.map((label, i) => ({ label, rev: f.c.rev[i], np: f.c.np[i] })).filter((r) => r.label);
  const growthNote = (key: 'rev' | 'np') => {
    const list = f.c[key];
    const Note = (label: string) => {
      const i = five.indexOf(label);
      const g = i === 4 ? (key === 'rev' ? f.revG : f.npG) : i > 0 ? growth(list[i], list[i - 1]) : null;
      return g === null ? null : <div className={`mt-1 font-mono ${signTone(g)}`}>{fmtSigned(g, 0)} so với một năm trước</div>;
    };
    return Note;
  };
  const more = 'mt-4 text-xs font-semibold text-emerald-400 hover:text-emerald-300';

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Giá so với giá trị ước tính" note={v.fair ? `Lấy mức giữa của ${v.usedCount} cách tính` : undefined} aside={v.fair ? <Pill tone={v.confidence === 'cao' ? 'good' : v.confidence === 'trung bình' ? 'warn' : 'bad'}>Tin cậy {v.confidence}</Pill> : undefined}>
          {v.fair && f.price ? (
            <>
              <div className="flex items-baseline gap-2">
                <span className={`font-mono text-3xl font-black tabular-nums ${signTone(v.upside)}`}>{fmtSigned(v.upside, 0)}</span>
                <span className="text-xs text-zinc-400">{(v.upside ?? 0) >= 0 ? 'giá trị cao hơn thị giá' : 'giá trị thấp hơn thị giá'}</span>
              </div>
              <FairValueScale v={v} price={f.price} />
              <dl className="mt-4 space-y-2 border-t border-zinc-800/80 pt-4 text-xs">
                {[
                  ['P/E', fmtX(f.pe), fmtX(peers.med.pe)],
                  ['P/B', fmtX(f.pb, 2), fmtX(peers.med.pb, 2)],
                  ...(f.evEbitda !== null ? [['EV/EBITDA', fmtX(f.evEbitda), fmtX(peers.med.evEbitda)]] : []),
                  ['Suất cổ tức tiền mặt', fmtPct(f.divYield), fmtPct(peers.med.divYield)],
                ].map(([k, own, sector]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <dt className="text-zinc-400">{k}</dt>
                    <dd className="font-mono tabular-nums text-zinc-100">
                      {own} <span className="text-zinc-500">ngành {sector}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-zinc-400">Chưa đủ số liệu để ước tính giá trị: doanh nghiệp đang lỗ, vốn chủ âm hoặc chưa có giá giao dịch.</p>
          )}
          <button type="button" className={more} onClick={() => onOpen('valuation')}>
            Xem từng cách định giá
          </button>
        </Card>

        <Card title="Hồ sơ sức mạnh" note={`6 nhóm, thang 10, so với mức giữa của ${peers.count} doanh nghiệp cùng ngành`}>
          <StrengthRadar company={data.symbol} rows={score.groups.map((g) => ({ label: RADAR_LABEL[g.id], own: g.score, sector: data.sectorScore.groups[g.id] ?? null }))} />
          <button type="button" className={more} onClick={() => onOpen('score')}>
            Xem từng tiêu chí
          </button>
        </Card>

        <Card title="Điểm cộng và điểm trừ lớn nhất" note="So với mức trung bình 5/10 của từng tiêu chí">
          {(
            [
              ['Điểm cộng', drivers.plus, <ArrowUp key="u" className="h-3.5 w-3.5 text-emerald-400" weight="bold" />],
              ['Điểm trừ', drivers.minus, <ArrowDown key="d" className="h-3.5 w-3.5 text-rose-400" weight="bold" />],
            ] as const
          ).map(([title, list, icon]) => (
            <div key={title} className="mb-3 last:mb-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
                {icon}
                {title}
              </div>
              {list.length ? (
                <ul className="divide-y divide-zinc-800/70">
                  {list.map((x) => (
                    <Driver key={x.id} x={x} peers={peers} />
                  ))}
                </ul>
              ) : (
                <p className="py-2 text-xs text-zinc-500">Không có.</p>
              )}
            </div>
          ))}
        </Card>
      </div>

      {flags.length > 0 && (
        <Card title="Điều cần để ý trong báo cáo">
          <ul className="grid gap-3 md:grid-cols-2">
            {flags.map((x) => (
              <li key={x.title} className="flex gap-2.5">
                <span className="mt-0.5 shrink-0">{FLAG_ICON[x.tone]}</span>
                <div>
                  <div className="text-xs font-semibold text-zinc-100">{x.title}</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">{x.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Chỉ số chính" note={`Đường nhỏ: ${five.find(Boolean)} đến 4 quý gần nhất`}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
          {kpis(e, peers).map((k) => (
            <div key={k.label} className="min-w-0">
              <div className="truncate text-[11px] text-zinc-400" title={k.label}>
                {k.label}
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono text-lg font-bold tabular-nums text-zinc-50">{k.value}</span>
                {k.delta != null && <span className={`font-mono text-[11px] tabular-nums ${signTone(k.delta)}`}>{fmtSigned(k.delta, 0)}</span>}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">Ngành {k.sector}</div>
              {k.trend.length > 0 && <Sparkline values={k.trend} label={`${k.label}: ${k.trend.map((x) => fmt(x)).join(', ')}`} />}
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={f.c.k === 'NH' ? 'Thu nhập và lợi nhuận' : 'Doanh thu và lợi nhuận'} note="Tỷ đồng">
          <div className="text-[11px] text-zinc-400">{f.c.k === 'NH' ? 'Tổng thu nhập hoạt động' : 'Doanh thu thuần'}</div>
          <PeriodChart rows={rows} series={[{ key: 'rev', label: 'Doanh thu', color: SERIES.blue }]} format={(x) => fmtTy(x)} height={150} labels extra={growthNote('rev')} />
          <div className="mt-3 text-[11px] text-zinc-400">Lợi nhuận sau thuế của cổ đông công ty mẹ</div>
          <PeriodChart rows={rows} series={[{ key: 'np', label: 'Lợi nhuận', color: SERIES.amber }]} format={(x) => fmtTy(x)} height={150} labels extra={growthNote('np')} />
        </Card>
        <Card title="6 quý gần nhất" note="Tỷ đồng, so với cùng quý năm trước">
          {record?.quarters.length ? <QuarterStrip record={record} /> : <p className="text-xs text-zinc-400">Doanh nghiệp không công bố báo cáo quý.</p>}
          <button type="button" className={more} onClick={() => onOpen('financials')}>
            Xem toàn bộ báo cáo
          </button>
        </Card>
      </div>
    </div>
  );
}

export function ScoreGroups({ e, data }: { e: Evaluated; data: FundamentalsPayload }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {e.score.groups.map((g) => (
        <div key={g.id} className="rounded-xl border border-zinc-800/80 bg-zinc-950/40 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-200">{g.label}</span>
            <span className="font-mono text-[10px] text-zinc-500">{fmt(g.weight, 0)}% tổng điểm</span>
          </div>
          <ScoreBar score={g.score} className="mt-2 flex" />
          <div className="mt-1 text-[11px] text-zinc-500">Mức giữa của ngành {data.sectorScore.groups[g.id] == null ? DASH : fmt(data.sectorScore.groups[g.id])}</div>
        </div>
      ))}
    </div>
  );
}
