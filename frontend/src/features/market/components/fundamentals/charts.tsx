'use client';

import React from 'react';
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Num } from '../../fundamentals/types';

/** Ba màu dữ liệu đã kiểm tra trên nền tối cho người mù màu; xanh lá và đỏ để dành cho nghĩa tốt/xấu */
export const SERIES = { blue: '#3987e5', amber: '#c98500', violet: '#9085e9', muted: '#71717a' } as const;
const AXIS = { fontSize: 10, fill: '#a1a1aa', fontFamily: 'var(--font-mono, monospace)' };
const GRID = '#27272a';

export interface Series {
  key: string;
  label: string;
  color: string;
  type?: 'bar' | 'line';
  stack?: string;
}
type Row = { label: string } & Record<string, string | Num>;

interface TipEntry {
  dataKey?: unknown;
  value?: unknown;
}
function Tip({ active, payload, label, series, format, extra }: { active?: boolean; payload?: readonly TipEntry[]; label?: unknown; series: Series[]; format: (v: Num) => string; extra?: (label: string) => React.ReactNode }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 font-semibold text-zinc-100">{String(label)}</div>
      {series.map((s) => {
        const v = payload.find((p) => p.dataKey === s.key)?.value;
        return (
          <div key={s.key} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-zinc-400">
              <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="font-mono tabular-nums text-zinc-100">{format(typeof v === 'number' ? v : null)}</span>
          </div>
        );
      })}
      {extra?.(String(label))}
    </div>
  );
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
      {series.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <span className={s.type === 'line' ? 'h-0.5 w-3 rounded' : 'h-2 w-2 rounded-sm'} style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/** Số tỷ đồng gọn cho trục: 0, 450, 1,2K, 1,8tr */
export const axisTick = (v: number) => {
  const n = (x: number, d: number) => x.toLocaleString('vi-VN', { maximumFractionDigits: d });
  return Math.abs(v) >= 1e6 ? `${n(v / 1e6, 1)}tr` : Math.abs(v) >= 1000 ? `${n(v / 1000, 1)}K` : n(v, Math.abs(v) < 10 ? 1 : 0);
};

/** Biểu đồ cột hoặc đường theo kỳ, luôn chỉ một trục */
export function PeriodChart({ rows, series, format, tick, height = 180, labels = false, hideX = false, extra, mean }: { rows: Row[]; series: Series[]; format: (v: Num) => string; tick?: (v: number) => string; height?: number; labels?: boolean; hideX?: boolean; extra?: (label: string) => React.ReactNode; mean?: { value: number; label: string } }) {
  const last = new Map<string, string>();
  for (const s of series) if (s.stack) last.set(s.stack, s.key);
  return (
    <div>
      {series.length > 1 && <Legend series={series} />}
      {mean && (
        <div className="mb-2 flex items-center gap-1.5 text-[11px] text-zinc-400">
          <span className="w-4 border-t border-dashed border-zinc-400" />
          {mean.label}
        </div>
      )}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: labels ? 18 : 6, right: 6, bottom: 0, left: 0 }} barGap={2} barCategoryGap="28%" stackOffset="sign">
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} hide={hideX} minTickGap={6} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={46} tickFormatter={(v: number) => ((tick ?? axisTick)(v))} tickCount={4} />
            <Tooltip cursor={{ fill: '#ffffff', fillOpacity: 0.04, stroke: '#52525b' }} content={(p) => <Tip active={p.active} payload={p.payload as readonly TipEntry[]} label={p.label} series={series} format={format} extra={extra} />} />
            <ReferenceLine y={0} stroke="#52525b" />
            {mean && <ReferenceLine y={mean.value} stroke="#a1a1aa" strokeDasharray="4 4" />}
            {series.map((s) =>
              s.type === 'line' ? (
                <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} dot={rows.length <= 14 ? { r: 3, fill: s.color, stroke: '#18181b', strokeWidth: 1.5 } : false} activeDot={{ r: 5, stroke: '#18181b', strokeWidth: 2 }} connectNulls isAnimationActive={false} />
              ) : (
                <Bar key={s.key} dataKey={s.key} fill={s.color} stackId={s.stack} maxBarSize={s.stack ? 34 : 28} radius={!s.stack || last.get(s.stack) === s.key ? [4, 4, 0, 0] : 0} stroke={s.stack ? '#18181b' : undefined} strokeWidth={s.stack ? 1.5 : 0} isAnimationActive={false}>
                  {labels && <LabelList dataKey={s.key} position="top" fill="#d4d4d8" fontSize={10} formatter={(v: unknown) => format(typeof v === 'number' ? v : null)} />}
                </Bar>
              )
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Đường nhỏ 5 kỳ trong thẻ chỉ số */
export function Sparkline({ values, label }: { values: Num[]; label: string }) {
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
  if (pts.length < 2) return <div className="h-8" />;
  const [w, h, pad] = [96, 32, 4];
  const min = Math.min(...pts.map((p) => p.v));
  const span = Math.max(...pts.map((p) => p.v)) - min || 1;
  const x = (i: number) => pad + (i / (values.length - 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - ((v - min) / span) * (h - pad * 2);
  const end = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-24" role="img" aria-label={label}>
      <title>{label}</title>
      <polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(' ')} fill="none" stroke={SERIES.muted} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(end.i)} cy={y(end.v)} r={3.5} fill={SERIES.blue} stroke="#18181b" strokeWidth={1.5} />
    </svg>
  );
}

export function StrengthRadar({ rows, company }: { rows: { label: string; own: number; sector: Num }[]; company: string }) {
  const series: Series[] = [
    { key: 'own', label: company, color: SERIES.blue },
    { key: 'sector', label: 'Mức giữa của ngành', color: SERIES.muted },
  ];
  const one = (v: Num) => (v === null ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
  return (
    <div>
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={rows} outerRadius="68%" margin={{ top: 8, right: 24, bottom: 8, left: 24 }}>
            <PolarGrid stroke="#3f3f46" />
            <PolarAngleAxis dataKey="label" tick={{ fontSize: 10, fill: '#d4d4d8' }} />
            <PolarRadiusAxis domain={[0, 10]} tick={false} axisLine={false} tickCount={5} />
            <Radar dataKey="sector" stroke={SERIES.muted} fill={SERIES.muted} fillOpacity={0.12} strokeWidth={1.5} strokeDasharray="4 3" isAnimationActive={false} />
            <Radar dataKey="own" stroke={SERIES.blue} fill={SERIES.blue} fillOpacity={0.25} strokeWidth={2} dot={{ r: 3, fill: SERIES.blue, fillOpacity: 1 }} isAnimationActive={false} />
            <Tooltip content={(p) => <Tip active={p.active} payload={p.payload as readonly TipEntry[]} label={p.label} series={series} format={one} />} />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <Legend series={series} />
    </div>
  );
}
