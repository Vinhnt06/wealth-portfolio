'use client';

/** Ô giá cắt lỗ / mục tiêu: gõ giá, hoặc kéo thanh trượt % so với giá mua (giá vốn). */
import React from 'react';
import { inputCls, parseNum, pct } from './ui';

const KINDS = {
  stop: { min: -25, max: 0, step: 0.5, quick: [-5, -7, -8, -10], accent: 'accent-rose-500' },
  target: { min: 0, max: 100, step: 1, quick: [10, 20, 30, 50], accent: 'accent-emerald-500' },
} as const;

interface Props {
  kind: keyof typeof KINDS;
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Giá để tính %, nghìn đồng */
  base: number | null;
  baseName: string;
  placeholder?: string;
  /** Đổi khoảng kéo % và các nút nhanh (mặc định theo loại) */
  range?: { min: number; max: number; quick: number[] };
}

export function PercentPrice({ kind, label, value, onChange, base, baseName, placeholder, range }: Props) {
  const k = { ...KINDS[kind], ...range };
  const typed = parseNum(value);
  const change = typed && base ? (typed / base - 1) * 100 : null;
  const set = (p: number) => {
    if (base) onChange(p === 0 ? '' : String(+(base * (1 + p / 100)).toFixed(2)).replace('.', ','));
  };

  return (
    <div>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-zinc-400">{label}</span>
        <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={inputCls} />
      </label>
      <input
        type="range"
        min={k.min}
        max={k.max}
        step={k.step}
        value={Math.min(k.max, Math.max(k.min, change ?? 0))}
        onChange={(e) => set(Number(e.target.value))}
        disabled={!base}
        aria-label={`${label}: phần trăm so với ${baseName}`}
        className={`mt-2 w-full ${k.accent} disabled:opacity-30`}
      />
      <div className="flex flex-wrap gap-1">
        {k.quick.map((p) => (
          <button key={p} type="button" onClick={() => set(p)} disabled={!base} className="rounded-full border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-zinc-600 disabled:opacity-30">
            {pct(p)}
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-zinc-500">
        {!base ? `Nhập ${baseName} để kéo %` : change === null ? 'Chưa đặt' : `${pct(change)} so với ${baseName}`}
      </p>
    </div>
  );
}
