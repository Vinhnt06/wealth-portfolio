'use client';

/** Thành phần giao diện và định dạng số dùng chung cho nhật ký. */
import React, { useEffect } from 'react';
import { X } from '@phosphor-icons/react';

const nf = (d: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: d });

/** Đồng → "1,25 tỷ" / "12,5 tr" / "850.000" */
export function money(v: number, signed = false): string {
  const a = Math.abs(v);
  const body = a >= 1e9 ? `${nf(2).format(a / 1e9)}\u00a0tỷ` : a >= 1e6 ? `${nf(1).format(a / 1e6)}\u00a0tr` : nf(0).format(a);
  const sign = v < 0 ? '−' : signed && v > 0 ? '+' : '';
  return sign + body;
}
export const vnd = (v: number) => `${nf(0).format(v)} đ`;
/** Giá, nghìn đồng */
export const price = (v: number) => nf(2).format(v);
export const qty = (v: number) => nf(0).format(v);
export const pct = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(d).format(Math.abs(v))}%`;
export const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
export const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-300');

/** "25,4" | "25.4" | "1.000" → số; rỗng hoặc sai → null */
export function parseNum(s: string): number | null {
  let t = s.trim().replace(/\s/g, '');
  if (!t) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export const inputCls =
  'w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-emerald-500/60';
export const btnPrimary =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-black hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50';
export const btnGhost =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-2 text-sm text-zinc-300 hover:border-zinc-600 hover:text-white';

export function Card({ title, hint, action, children, className = '' }: { title?: string; hint?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-white/10 bg-[#18181b] p-4 md:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            {title && <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>}
            {hint && <p className="mt-0.5 text-[11px] text-zinc-500">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, valueCls = 'text-white' }: { label: string; value: string; sub?: React.ReactNode; valueCls?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#18181b] p-4">
      <p className="text-[11px] text-zinc-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight ${valueCls}`}>{value}</p>
      {sub && <p className="mt-1 text-[11px] text-zinc-500">{sub}</p>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-8 text-center text-sm text-zinc-500">{children}</p>;
}

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-zinc-400">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-zinc-500">{hint}</span>}
    </label>
  );
}

export function Chips({ options, value, onChange }: { options: string[]; value: string[]; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          aria-pressed={value.includes(o)}
          className={`rounded-full border px-2.5 py-1 text-xs ${value.includes(o) ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300' : 'border-zinc-800 text-zinc-400 hover:border-zinc-600'}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/70 p-3 md:p-8" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#121214] p-4 md:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="text-zinc-500 hover:text-white">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
