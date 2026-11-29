'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Globe } from '@phosphor-icons/react';
import type { FlowGroup, FlowPeriod, GlobalFlowsResult } from '../utils/globalFlows';

const PERIOD_LABEL: Record<FlowPeriod, string> = { m1: '1 tháng', m3: '3 tháng', ytd: 'Từ đầu năm', y1: '1 năm' };

const usd = (v: number) => {
  if (Math.abs(v) < 1e9) return `${v >= 0 ? '+' : '−'}${Math.round(Math.abs(v) / 1e6).toLocaleString('vi-VN')} triệu USD`;
  const b = v / 1e9;
  const s = Math.abs(b) >= 10 ? b.toFixed(0) : b.toFixed(1);
  return `${b >= 0 ? '+' : ''}${s.replace('.', ',')} tỷ USD`;
};
const pctAum = (g: FlowGroup, p: FlowPeriod) => (g.aum > 0 ? (g.flows[p] / g.aum) * 100 : 0);
const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;

const FlowRows: React.FC<{ groups: FlowGroup[]; period: FlowPeriod }> = ({ groups, period }) => {
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...groups].sort((a, b) => b.flows[period] - a.flows[period]);
  const max = Math.max(...sorted.map((g) => Math.abs(g.flows[period])), 1);
  return (
    <div className="space-y-1">
      {sorted.map((g) => {
        const v = g.flows[period];
        const w = (Math.abs(v) / max) * 50;
        const isOpen = open === g.key;
        return (
          <div key={g.key}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : g.key)}
              className="grid w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-zinc-900/70"
            >
              <span className="truncate text-xs text-zinc-200">{g.label}</span>
              <span className="relative h-3">
                <span className="absolute left-1/2 top-0 h-3 w-px bg-zinc-700" />
                <span
                  className={`absolute top-0 h-3 rounded-sm ${v >= 0 ? 'bg-emerald-500/70' : 'bg-rose-500/70'}`}
                  style={v >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                />
              </span>
              <span className="w-[150px] text-right font-mono text-[11px] tabular-nums">
                <span className={v >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{usd(v)}</span>
                <span className="ml-1.5 text-zinc-500">{pct(pctAum(g, period))}</span>
              </span>
            </button>
            {isOpen && (
              <div className="mx-2 mb-1.5 grid gap-1 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2 text-[11px] sm:grid-cols-2">
                <div>
                  <div className="text-zinc-500">Quỹ hút tiền nhiều nhất (1 tháng)</div>
                  {g.topIn.length ? g.topIn.map((f) => (
                    <div key={f.symbol} className="truncate text-zinc-300">
                      <b className="font-mono text-zinc-100">{f.symbol}</b> {usd(f.flow)} · {f.name}
                    </div>
                  )) : <div className="text-zinc-500">Không có</div>}
                </div>
                <div>
                  <div className="text-zinc-500">Quỹ bị rút nhiều nhất (1 tháng)</div>
                  {g.topOut.length ? g.topOut.map((f) => (
                    <div key={f.symbol} className="truncate text-zinc-300">
                      <b className="font-mono text-zinc-100">{f.symbol}</b> {usd(f.flow)} · {f.name}
                    </div>
                  )) : <div className="text-zinc-500">Không có</div>}
                </div>
                <div className="text-zinc-500 sm:col-span-2">
                  {g.funds.toLocaleString('vi-VN')} quỹ · tổng tài sản {(g.aum / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 0 })} tỷ USD
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

/** Dòng vốn toàn cầu đang vào loại tài sản nào: dòng tiền ròng thật của ETF niêm yết tại Mỹ (utils/globalFlows.ts) */
export const GlobalFlowsSection: React.FC = () => {
  const [data, setData] = useState<GlobalFlowsResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<FlowPeriod>('m1');

  useEffect(() => {
    let alive = true;
    fetch('/api/macro/global-flows')
      .then((r) => r.json())
      .then((j) => alive && (j.success ? setData(j.data) : setFailed(true)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const headline = useMemo(() => {
    if (!data) return null;
    const by = [...data.assets].sort((a, b) => b.flows[period] - a.flows[period]);
    const top = by[0];
    const worst = by[by.length - 1];
    return { top, worst };
  }, [data, period]);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Dòng vốn toàn cầu đang vào đâu</h3>
        </div>
        <div className="flex gap-1">
          {(Object.keys(PERIOD_LABEL) as FlowPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-mono ${period === p ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
            >
              {PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
      </div>

      {failed ? (
        <p className="text-xs text-zinc-400">Chưa lấy được dữ liệu dòng vốn. Thử tải lại trang.</p>
      ) : !data || !headline ? (
        <p className="text-xs text-zinc-500">Đang tổng hợp dòng tiền của các quỹ ETF…</p>
      ) : (
        <>
          <p className="text-xs text-zinc-300">
            {PERIOD_LABEL[period]} qua, tiền vào nhiều nhất là <b className="text-emerald-300">{headline.top.label}</b> ({usd(headline.top.flows[period])}); bị rút
            nhiều nhất là <b className="text-rose-300">{headline.worst.label}</b> ({usd(headline.worst.flows[period])}, {pct(pctAum(headline.worst, period))} tài sản).
          </p>

          <div className="grid gap-5 xl:grid-cols-5">
            <div className="xl:col-span-3">
              <div className="mb-1 flex justify-between px-2 text-[10px] font-mono uppercase tracking-wide text-zinc-500">
                <span>Loại tài sản</span>
                <span>Tiền ròng · % tài sản</span>
              </div>
              <FlowRows groups={data.assets} period={period} />
            </div>
            <div className="xl:col-span-2">
              <div className="mb-1 flex justify-between px-2 text-[10px] font-mono uppercase tracking-wide text-zinc-500">
                <span>Ngành cổ phiếu</span>
                <span>Tiền ròng · % tài sản</span>
              </div>
              <FlowRows groups={data.sectors} period={period} />
            </div>
          </div>

          <p className="text-[10px] text-zinc-500">
            Dòng tiền ròng (tiền nộp vào trừ tiền rút ra) của {data.funds.toLocaleString('vi-VN')} quỹ ETF niêm yết tại Mỹ, không tính quỹ đòn bẩy và
            quỹ đảo chiều. Không gồm quỹ mở và quỹ châu Âu. Nguồn: TradingView, lấy lúc {new Date(data.fetchedAt).toLocaleString('vi-VN')}. Bấm một
            dòng để xem quỹ cụ thể.
          </p>
        </>
      )}
    </section>
  );
};
