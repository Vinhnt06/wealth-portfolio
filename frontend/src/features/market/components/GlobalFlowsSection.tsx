'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Globe } from '@phosphor-icons/react';
import type { FlowGroup, FlowPeriod, GlobalFlowsResult } from '../utils/globalFlows';

const PERIOD_LABEL: Record<FlowPeriod, string> = { m1: '1 tháng', m3: '3 tháng', ytd: 'Từ đầu năm', y1: '1 năm' };

const usd = (v: number) => {
  if (Math.abs(v) < 1e9) return `${v >= 0 ? '+' : '-'}${Math.round(Math.abs(v) / 1e6).toLocaleString('vi-VN')} triệu USD`;
  const b = v / 1e9;
  const s = Math.abs(b) >= 10 ? b.toFixed(0) : b.toFixed(1);
  return `${b >= 0 ? '+' : ''}${s.replace('.', ',')} tỷ USD`;
};
const flowOf = (g: FlowGroup, p: FlowPeriod, clean: boolean) => (clean && g.flowsClean ? g.flowsClean[p] : g.flows[p]);
/** % so với tài sản hiện tại: chỉ ý nghĩa với kỳ ngắn (kỳ dài thì tài sản đầu kỳ đã khác xa) */
const showPct = (p: FlowPeriod) => p === 'm1' || p === 'm3';
const pctAum = (g: FlowGroup, p: FlowPeriod, clean: boolean) => (g.aum > 0 ? (flowOf(g, p, clean) / g.aum) * 100 : 0);
const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;

const FlowRows: React.FC<{ groups: FlowGroup[]; period: FlowPeriod; clean: boolean }> = ({ groups, period, clean }) => {
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...groups].sort((a, b) => flowOf(b, period, clean) - flowOf(a, period, clean));
  const max = Math.max(...sorted.map((g) => Math.abs(flowOf(g, period, clean))), 1);
  return (
    <div className="space-y-1">
      {sorted.map((g) => {
        const v = flowOf(g, period, clean);
        const w = (Math.abs(v) / max) * 50;
        const isOpen = open === g.key;
        return (
          <div key={g.key}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : g.key)}
              className="grid w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-zinc-900/70"
            >
              <span className="truncate text-xs text-zinc-200" title={g.label}>{g.label}</span>
              <span className="relative h-3">
                <span className="absolute left-1/2 top-0 h-3 w-px bg-zinc-700" />
                <span
                  className={`absolute top-0 h-3 rounded-sm ${v >= 0 ? 'bg-emerald-500/70' : 'bg-rose-500/70'}`}
                  style={v >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                />
              </span>
              <span className="w-[150px] text-right font-mono text-[11px] tabular-nums">
                <span className={v >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{usd(v)}</span>
                {showPct(period) && <span className="ml-1.5 text-zinc-500">{pct(pctAum(g, period, clean))}</span>}
              </span>
            </button>
            {isOpen && (
              <div className="mx-2 mb-1.5 grid gap-1 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2 text-[11px] sm:grid-cols-2">
                <div>
                  <div className="text-zinc-500">Quỹ hút tiền nhiều nhất (1 tháng)</div>
                  {g.topIn.length ? g.topIn.map((f) => (
                    <div key={f.symbol} className="truncate text-zinc-300">
                      <b className="font-mono text-zinc-100">{f.symbol}</b> {usd(f.flow)} · {f.name}
                      {f.launch && <span className="ml-1 text-amber-300">(quỹ mới/chuyển đổi)</span>}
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
  const [clean, setClean] = useState(true);

  useEffect(() => {
    let alive = true;
    // v=2: dạng dữ liệu có flowsClean/launches; tránh dùng bản cũ còn trong bộ nhớ đệm
    fetch('/api/macro/global-flows?v=2')
      .then((r) => r.json())
      .then((j) => alive && (j.success && j.data?.launches ? setData(j.data) : setFailed(true)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const headline = useMemo(() => {
    if (!data) return null;
    const by = [...data.assets].sort((a, b) => flowOf(b, period, clean) - flowOf(a, period, clean));
    const top = by[0];
    const worst = by[by.length - 1];
    return { top, worst };
  }, [data, period, clean]);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Dòng vốn toàn cầu đang vào đâu</h3>
          <span className="text-[11px] text-zinc-500">qua quỹ ETF niêm yết tại Mỹ</span>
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
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-xs text-zinc-300">
              {PERIOD_LABEL[period]} qua, quỹ ETF tại Mỹ nhận nhiều tiền nhất ở <b className="text-emerald-300">{headline.top.label}</b> (
              {usd(flowOf(headline.top, period, clean))}); bị rút nhiều nhất ở <b className="text-rose-300">{headline.worst.label}</b> (
              {usd(flowOf(headline.worst, period, clean))}
              {showPct(period) ? `, ${pct(pctAum(headline.worst, period, clean))} tài sản` : ''}).
            </p>
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400">
              <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} className="accent-emerald-500" />
              Bỏ quỹ mới, chuyển đổi ({data.launches[period].funds} quỹ, {usd(data.launches[period].flow)})
            </label>
          </div>

          <div className="grid gap-5 xl:grid-cols-5">
            <div className="xl:col-span-3">
              <div className="mb-1 flex justify-between px-2 text-[10px] font-mono uppercase tracking-wide text-zinc-500">
                <span>Loại tài sản</span>
                <span>Tiền ròng{showPct(period) ? ' · % tài sản' : ''}</span>
              </div>
              <FlowRows groups={data.assets} period={period} clean={clean} />
            </div>
            <div className="xl:col-span-2">
              <div className="mb-1 flex justify-between px-2 text-[10px] font-mono uppercase tracking-wide text-zinc-500">
                <span>Ngành cổ phiếu</span>
                <span>Tiền ròng{showPct(period) ? ' · % tài sản' : ''}</span>
              </div>
              <FlowRows groups={data.sectors} period={period} clean={clean} />
            </div>
          </div>

          <p className="text-[10px] text-zinc-500">
            Tiền ròng (nộp vào trừ rút ra) của {data.funds.toLocaleString('vi-VN')} quỹ ETF niêm yết tại Mỹ, không tính quỹ đòn bẩy, quỹ đảo chiều,
            quỹ mở hay quỹ châu Âu, nên không phải toàn bộ dòng vốn thế giới. Một phần tiền vào ETF cổ phiếu Mỹ là tiền chuyển từ quỹ mở sang, không
            phải tiền mới. Quỹ mới/chuyển đổi: ra mắt trong kỳ hoặc nhận tiền từ 40% tài sản trong 1–3 tháng. Dòng tiền thường đi sau giá, không phải
            tín hiệu mua bán. Nguồn: TradingView (không ghi ngày chốt số liệu), lấy lúc {new Date(data.fetchedAt).toLocaleString('vi-VN')}. Bấm một dòng để
            xem quỹ cụ thể.
          </p>
        </>
      )}
    </section>
  );
};
