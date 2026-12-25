'use client';

import React from 'react';
import type { Tone } from '../../fundamentals/insights';
import { GRADES, type Grade } from '../../fundamentals/scoring';

export const TONE: Record<Tone, { text: string; soft: string; dot: string }> = {
  good: { text: 'text-emerald-400', soft: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300', dot: 'bg-emerald-400' },
  warn: { text: 'text-amber-400', soft: 'bg-amber-500/10 border-amber-500/25 text-amber-300', dot: 'bg-amber-400' },
  bad: { text: 'text-rose-400', soft: 'bg-rose-500/10 border-rose-500/25 text-rose-300', dot: 'bg-rose-400' },
  none: { text: 'text-zinc-300', soft: 'bg-zinc-800/60 border-zinc-700 text-zinc-300', dot: 'bg-zinc-500' },
};
const GRADE_TONE: Record<Grade, Tone> = { A: 'good', B: 'good', C: 'warn', D: 'bad', E: 'bad' };
export const toneOfGrade = (g: Grade): Tone => GRADE_TONE[g];
/** Điểm 0–10 của một tiêu chí hoặc nhóm */
export const toneOfScore = (s: number): Tone => (s >= 6.5 ? 'good' : s >= 4 ? 'warn' : 'bad');
export const signTone = (v: number | null | undefined): string => (v == null || v === 0 ? 'text-zinc-300' : v > 0 ? 'text-emerald-400' : 'text-rose-400');

/** Nền thẻ là màu đặc để cột dính khi cuộn ngang che được nội dung phía sau */
export const CARD_BG = 'bg-[#111113]';

export function Card({ title, note, aside, children, className = '' }: { title?: string; note?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-zinc-800/80 ${CARD_BG} p-4 [color-scheme:dark] sm:p-5 ${className}`}>
      {title && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-zinc-100">{title}</h3>
            {note && <p className="mt-1 text-xs leading-relaxed text-zinc-400">{note}</p>}
          </div>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${TONE[tone].soft}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE[tone].dot}`} />
      {children}
    </span>
  );
}

/** Thanh điểm 0–10 kèm con số */
export function ScoreBar({ score, className = 'flex' }: { score: number; className?: string }) {
  return (
    <span className={`items-center gap-2 ${className}`}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
        <span className={`block h-full rounded-full ${TONE[toneOfScore(score)].dot}`} style={{ width: `${Math.max(2, score * 10)}%` }} />
      </span>
      <span className="w-8 text-right font-mono text-xs font-semibold tabular-nums text-zinc-200">{score.toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</span>
    </span>
  );
}

/** Thang E → A với vị trí của điểm tổng */
export function GradeScale({ total }: { total: number }) {
  const steps = [...GRADES].reverse();
  return (
    <div className="w-full" role="img" aria-label={`${Math.round(total)} trên 100 điểm`}>
      <div className="relative flex h-2 gap-0.5">
        {steps.map((g, i) => {
          const to = steps[i + 1]?.from ?? 100;
          const active = total >= g.from && (total < to || i === steps.length - 1);
          return <span key={g.grade} className={`h-full rounded-sm ${active ? TONE[toneOfGrade(g.grade)].dot : 'bg-zinc-800'}`} style={{ width: `${to - g.from}%` }} />;
        })}
        <span className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded bg-zinc-50 ring-2 ring-zinc-950" style={{ left: `${Math.min(99, Math.max(1, total))}%` }} />
      </div>
      <div className="mt-1.5 flex gap-0.5 font-mono text-[10px] text-zinc-500">
        {steps.map((g, i) => (
          <span key={g.grade} style={{ width: `${(steps[i + 1]?.from ?? 100) - g.from}%` }}>
            {g.grade}
            {i > 0 && <span className="ml-1 text-zinc-600">{g.from}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${value === o.id ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
