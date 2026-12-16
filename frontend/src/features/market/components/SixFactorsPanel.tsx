'use client';

import React, { useEffect, useState } from 'react';
import type { Factor, Light, Step } from '../utils/sixFactors';

interface Data {
  factors: Factor[];
  steps: Step[];
  asOf: string | null;
}

const LIGHT: Record<'GREEN' | 'AMBER' | 'RED', { dot: string; text: string; name: string }> = {
  GREEN: { dot: 'bg-emerald-400', text: 'text-emerald-300', name: 'Xanh' },
  AMBER: { dot: 'bg-amber-400', text: 'text-amber-300', name: 'Vàng' },
  RED: { dot: 'bg-rose-400', text: 'text-rose-300', name: 'Đỏ' },
};
const lightOf = (l: Light) => (l ? LIGHT[l] : { dot: 'bg-zinc-600', text: 'text-zinc-400', name: 'Chưa rõ' });

const STORE_KEY = 'yourfin.deployCapital';
const money = (v: number) => `${Math.round(v).toLocaleString('vi-VN')} đ`;

/** 6 biến số thị trường và giải ngân 30/30/40 */
export const SixFactorsPanel: React.FC = () => {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [capital, setCapital] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch('/api/macro/six-factors')
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (j.success) setData(j.data);
        else setFailed(true);
        try {
          setCapital(Number(localStorage.getItem(STORE_KEY)) || 0);
        } catch {
          // trình duyệt chặn lưu trữ thì bắt đầu từ 0
        }
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const changeCapital = (text: string) => {
    const v = Number(text.replace(/\D/g, '').slice(0, 15));
    setCapital(v);
    try {
      localStorage.setItem(STORE_KEY, String(v));
    } catch {
      // không lưu được thì chỉ giữ trong phiên này
    }
  };

  if (failed || !data) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-2.5 text-xs text-zinc-400">
        {failed ? 'Chưa tải được 6 biến số. Thử tải lại trang.' : 'Đang tải 6 biến số…'}
      </div>
    );
  }

  const openPct = data.steps.reduce((t, s) => t + (s.status === 'OPEN' ? s.pct : 0), 0);

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-100">
          6 biến số và giải ngân 3 bước: {openPct ? `được giải ngân tới ${openPct}% vốn` : 'chưa giải ngân'}
        </h3>
        {data.asOf && <span className="text-[11px] text-zinc-500">Phiên {data.asOf.split('-').reverse().join('/')}</span>}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {data.factors.map((x) => {
          const l = lightOf(x.light);
          return (
            <div key={x.key} className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-100">{x.label}</span>
                <span className={`inline-flex items-center gap-1.5 font-semibold ${l.text}`}>
                  <span className={`h-2 w-2 rounded-full ${l.dot}`} />
                  {l.name}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-zinc-400 tabular-nums">{x.value}</div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-3 text-xs text-zinc-300">
        <label htmlFor="deploy-capital">Vốn dành cho cổ phiếu</label>
        <input
          id="deploy-capital"
          inputMode="numeric"
          value={capital ? capital.toLocaleString('vi-VN') : ''}
          onChange={(e) => changeCapital(e.target.value)}
          placeholder="Ví dụ 100.000.000"
          className="w-44 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-right tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
        />
        <span>đ</span>
      </div>

      <ol className="grid gap-2 md:grid-cols-3">
        {data.steps.map((s, i) => (
          <li key={s.title} className={`rounded-lg border px-3 py-2 ${s.status === 'OPEN' ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-zinc-800 bg-zinc-900/50'}`}>
            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
              <span className="text-zinc-100">
                Bước {i + 1}: {s.title}
              </span>
              <span className={s.status === 'OPEN' ? 'text-emerald-300' : 'text-zinc-400'}>{s.status === 'OPEN' ? 'Mở' : s.status === 'WAIT' ? 'Chờ' : 'Chưa rõ'}</span>
            </div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-zinc-200">
              {s.pct}%{capital > 0 && ` · ${money((capital * s.pct) / 100)}`}
            </div>
            {s.missing.length > 0 && <div className="mt-1 text-[11px] text-amber-200/90">Còn chờ: {s.missing.join(', ')}</div>}
          </li>
        ))}
      </ol>

      <p className="text-[10px] text-zinc-500">Khung tham khảo theo VPBankS Research, không phải khuyến nghị đầu tư.</p>
    </section>
  );
};
