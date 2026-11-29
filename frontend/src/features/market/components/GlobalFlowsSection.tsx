'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Globe } from '@phosphor-icons/react';
import {
  BUCKET_GROUPS,
  DEFENSIVE_KEYS,
  RISK_KEYS,
  PRICE_PROXY,
  flowAcceleration,
  type FlowGroup,
  type FlowPeriod,
  type GlobalFlowsResult,
  type PriceTrend,
} from '../utils/globalFlows';

interface FlowHistory {
  dates: string[];
  assets: Record<string, number[]>;
  sectors: Record<string, number[]>;
}

interface FlowResponse {
  data: GlobalFlowsResult;
  history: FlowHistory | null;
  trends: Record<string, PriceTrend>;
  stale: boolean;
}

/** Tự lấy lại dữ liệu khi trang đang mở */
const REFRESH_MS = 3 * 3600_000;
/** Nhóm quá nhỏ (dưới 20 tỷ USD) không đưa vào kết luận vì vài quỹ là đủ làm lệch */
const MIN_AUM = 20e9;

const PERIOD_LABEL: Record<FlowPeriod, string> = { m1: '1 tháng', m3: '3 tháng', ytd: 'Từ đầu năm', y1: '1 năm' };

const PRICE: Record<PriceTrend, { text: string; tone: string }> = {
  UP: { text: 'Giá tăng', tone: 'text-emerald-300' },
  MIXED: { text: 'Giá ngang', tone: 'text-zinc-400' },
  DOWN: { text: 'Giá giảm', tone: 'text-rose-300' },
};

const usd = (v: number) => {
  const sign = v >= 0 ? '+' : '-';
  const a = Math.abs(v);
  if (a < 1e9) return `${sign}${Math.round(a / 1e6).toLocaleString('vi-VN')} tr`;
  const b = a / 1e9;
  return `${sign}${(b >= 10 ? b.toFixed(0) : b.toFixed(1)).replace('.', ',')} tỷ`;
};
const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;
/** % so với tài sản hiện tại: chỉ ý nghĩa với kỳ ngắn (kỳ dài thì tài sản đầu kỳ đã khác xa) */
const showPct = (p: FlowPeriod) => p === 'm1' || p === 'm3';
const flowOf = (g: FlowGroup, p: FlowPeriod, clean: boolean) => (clean ? g.flowsClean[p] : g.flows[p]);
const ratio = (g: FlowGroup, p: FlowPeriod, clean: boolean) => (g.aum > 0 ? flowOf(g, p, clean) / g.aum : 0);

const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  if (values.length < 5) return null;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 0);
  const span = max - min || 1;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * 100).toFixed(1)},${(15 - ((v - min) / span) * 14).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 100 16" preserveAspectRatio="none" className="mt-1 h-4 w-full text-zinc-300" aria-hidden>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

/** Ô màu: càng đậm là tiền vào (xanh) hoặc rút (đỏ) càng mạnh so với quy mô nhóm */
const Tile: React.FC<{
  g: FlowGroup;
  period: FlowPeriod;
  clean: boolean;
  scale: number;
  trend?: PriceTrend;
  history?: number[];
  active: boolean;
  onClick: () => void;
}> = ({ g, period, clean, scale, trend, history, active, onClick }) => {
  const v = flowOf(g, period, clean);
  const strength = Math.min(1, Math.abs(ratio(g, period, clean)) / scale);
  const alpha = 0.07 + strength * 0.38;
  const acc = flowAcceleration(g);
  const accShown = period === 'm1' && Math.abs(acc) >= Math.max(0.2e9, 0.002 * g.aum);
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ backgroundColor: v >= 0 ? `rgba(16,185,129,${alpha})` : `rgba(244,63,94,${alpha})` }}
      className={`rounded-xl border p-2.5 text-left transition-colors ${active ? 'border-zinc-200' : 'border-white/5 hover:border-white/25'}`}
    >
      <div className="min-h-[2lh] text-[11px] font-medium leading-tight text-zinc-100">{g.label}</div>
      <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
        <span className="text-base font-bold leading-tight text-white">{showPct(period) ? pct(ratio(g, period, clean) * 100) : usd(v)}</span>
        {accShown && (
          <span title={`So với trung bình 2 tháng trước: ${usd(acc)} USD`} className={`text-xs ${acc > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
            {acc > 0 ? '▲' : '▼'}
          </span>
        )}
      </div>
      <div className="font-mono text-[10px] tabular-nums text-zinc-300">{showPct(period) ? `${usd(v)} USD` : 'USD'}</div>
      <div className={`h-[15px] text-[10px] ${trend ? PRICE[trend].tone : ''}`} title={trend ? `Xu hướng giá vài tháng của quỹ ${PRICE_PROXY[g.key]}` : undefined}>
        {trend ? PRICE[trend].text : ''}
      </div>
      {period === 'm1' && history && <Sparkline values={history} />}
    </button>
  );
};

const FundList: React.FC<{ g: FlowGroup }> = ({ g }) => (
  <div className="grid gap-3 rounded-xl border border-zinc-700 bg-zinc-900/70 p-3 text-[11px] sm:grid-cols-2">
    {(
      [
        [`${g.label}: quỹ hút tiền (1 tháng)`, g.topIn],
        ['Quỹ bị rút (1 tháng)', g.topOut],
      ] as const
    ).map(([title, funds]) => (
      <div key={title} className="min-w-0">
        <div className="text-zinc-500">{title}</div>
        {funds.length ? (
          funds.map((f) => (
            <div key={f.symbol} className="truncate text-zinc-300" title={f.name}>
              <b className="font-mono text-zinc-100">{f.symbol}</b> {usd(f.flow)} USD · {f.name}
              {f.launch && <span className="ml-1 text-amber-300">(mới)</span>}
            </div>
          ))
        ) : (
          <div className="text-zinc-500">Không có</div>
        )}
      </div>
    ))}
  </div>
);

/** Dòng vốn toàn cầu theo loại tài sản: dòng tiền ròng thật của ETF niêm yết tại Mỹ (utils/globalFlows.ts) */
export const GlobalFlowsSection: React.FC = () => {
  const [res, setRes] = useState<FlowResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<FlowPeriod>('m1');
  const [clean, setClean] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let loadedAt = 0;
    const load = () => {
      loadedAt = Date.now();
      // v=5: nhóm tài sản mới; tránh dùng bản cũ còn trong bộ nhớ đệm
      fetch('/api/macro/global-flows?v=5')
        .then((r) => r.json())
        .then((j) => {
          if (!alive) return;
          if (!(j.success && j.data?.launches)) return setFailed(true);
          setFailed(false);
          setRes({ data: j.data, history: j.history ?? null, trends: j.trends ?? {}, stale: Boolean(j.stale) });
        })
        .catch(() => alive && setFailed(true));
    };
    // Tự lấy lại khi dữ liệu đã cũ (kiểm tra mỗi 10 phút và khi quay lại tab)
    const refreshIfOld = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt >= REFRESH_MS) load();
    };
    load();
    const timer = setInterval(refreshIfOld, 10 * 60_000);
    document.addEventListener('visibilitychange', refreshIfOld);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfOld);
    };
  }, []);

  const view = useMemo(() => {
    if (!res) return null;
    const { data, trends } = res;
    const byKey = new Map(data.assets.map((g) => [g.key, g]));
    // BĐS đã là một loại tài sản riêng nên không lặp lại trong hàng ngành
    const sectors = data.sectors.filter((g) => g.key !== 'Real estate').sort((a, b) => ratio(b, period, clean) - ratio(a, period, clean));
    const scale = Math.max(...[...data.assets, ...sectors].filter((g) => g.aum >= MIN_AUM).map((g) => Math.abs(ratio(g, period, clean))), 0.001);
    const basket = (keys: string[]) => {
      const gs = keys.map((k) => byKey.get(k)).filter((g): g is FlowGroup => Boolean(g));
      const flow = gs.reduce((s, g) => s + flowOf(g, period, clean), 0);
      const aum = gs.reduce((s, g) => s + g.aum, 0);
      return { flow, share: aum > 0 ? flow / aum : 0 };
    };
    const big = [...data.assets, ...sectors.map((g) => ({ ...g, label: `Ngành ${g.label.toLowerCase()}` }))].filter((g) => g.aum >= MIN_AUM);
    const speed = (g: FlowGroup) => flowAcceleration(g) / g.aum;
    return {
      byKey,
      sectors,
      scale,
      safe: basket(DEFENSIVE_KEYS),
      risk: basket(RISK_KEYS),
      both: big.filter((g) => trends[g.key] === 'UP' && g.pace.m1 > 0 && flowAcceleration(g) > 0).sort((a, b) => speed(b) - speed(a)),
      weak: big.filter((g) => trends[g.key] === 'DOWN' && g.pace.m1 < 0).sort((a, b) => a.pace.m1 / a.aum - b.pace.m1 / b.aum),
    };
  }, [res, period, clean]);

  const opened = open && res ? [...res.data.assets, ...res.data.sectors].find((g) => g.key === open) ?? null : null;
  const gaugeMax = view ? Math.max(Math.abs(view.safe.share), Math.abs(view.risk.share), 0.001) : 1;

  const tiles = (groups: FlowGroup[]) =>
    view &&
    res &&
    groups.map((g) => (
      <Tile
        key={g.key}
        g={g}
        period={period}
        clean={clean}
        scale={view.scale}
        trend={res.trends[g.key]}
        history={res.history?.assets[g.key] ?? res.history?.sectors[g.key]}
        active={open === g.key}
        onClick={() => setOpen(open === g.key ? null : g.key)}
      />
    ));

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Dòng vốn toàn cầu</h3>
          {res && (
            <span className="text-[11px] text-zinc-500">
              {res.stale
                ? `số lưu ngày ${new Date(res.data.fetchedAt).toLocaleDateString('vi-VN')}`
                : `tự cập nhật · ${new Date(res.data.fetchedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`}
            </span>
          )}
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

      {!res || !view ? (
        <p className="text-xs text-zinc-500">{failed ? 'Chưa lấy được dữ liệu dòng vốn. Thử tải lại trang.' : 'Đang lấy dòng tiền các quỹ ETF…'}</p>
      ) : (
        <>
          {/* Trú ẩn hay chấp nhận rủi ro */}
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
            <div className="text-xs font-semibold text-zinc-100">
              {view.safe.share > view.risk.share ? '🛡️ Tiền nghiêng' : '🚀 Tiền nghiêng'}
              {/* chênh dưới 0,5 điểm % thì coi là nhẹ */}
              {Math.abs(view.safe.share - view.risk.share) < 0.005 ? ' nhẹ' : ''} về {view.safe.share > view.risk.share ? 'phòng thủ' : 'rủi ro'}
            </div>
            {(
              [
                ['Phòng thủ', 'Tín phiếu, TP Chính phủ, TP chống lạm phát, vàng, cổ phiếu phòng thủ', view.safe, 'bg-sky-400'],
                ['Rủi ro', 'Cổ phiếu, crypto, trái phiếu lợi suất cao', view.risk, 'bg-amber-400'],
              ] as const
            ).map(([name, hint, b, color]) => (
              <div key={name} title={hint} className="grid grid-cols-[72px_minmax(0,1fr)_130px] items-center gap-2 text-[11px]">
                <span className="text-zinc-300">{name}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-zinc-800">
                  <span className={`block h-full rounded-full ${b.share >= 0 ? color : 'bg-rose-500'}`} style={{ width: `${(Math.abs(b.share) / gaugeMax) * 100}%` }} />
                </span>
                <span className="text-right font-mono tabular-nums text-zinc-200">
                  {showPct(period) ? `${pct(b.share * 100)} · ` : ''}
                  {usd(b.flow)}
                </span>
              </div>
            ))}
          </div>

          {/* Dòng tiền và giá cùng chiều (1 tháng) */}
          <div className="grid gap-2 md:grid-cols-2">
            {(
              [
                ['Vào nhanh + giá tăng', view.both, 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'],
                ['Rút + giá giảm', view.weak, 'border-rose-500/30 bg-rose-500/10 text-rose-200'],
              ] as const
            ).map(([title, list, tone]) => (
              <div key={title} className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-zinc-400">{title}</span>
                {list.length ? (
                  list.map((g) => (
                    <button key={g.key} type="button" onClick={() => setOpen(g.key)} className={`rounded-full border px-2.5 py-0.5 text-[11px] ${tone}`}>
                      {g.label}
                    </button>
                  ))
                ) : (
                  <span className="text-[11px] text-zinc-600">không có</span>
                )}
              </div>
            ))}
          </div>

          {opened && <FundList g={opened} />}

          {BUCKET_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="mb-1.5 text-[10px] font-mono uppercase tracking-wide text-zinc-500">{group.title}</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
                {tiles(
                  group.keys
                    .map((k) => view.byKey.get(k))
                    .filter((g): g is FlowGroup => Boolean(g))
                    .sort((a, b) => ratio(b, period, clean) - ratio(a, period, clean))
                )}
              </div>
            </div>
          ))}

          <div>
            <div className="mb-1.5 text-[10px] font-mono uppercase tracking-wide text-zinc-500">Ngành cổ phiếu</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{tiles(view.sectors)}</div>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-2 text-[10px] text-zinc-500">
            <details className="max-w-3xl">
              <summary className="cursor-pointer">Chỉ gồm ETF niêm yết tại Mỹ · tham khảo, không phải khuyến nghị · Cách đọc</summary>
              <p className="mt-1">
                Số lớn là tiền ròng (nộp vào trừ rút ra) so với tổng tài sản của nhóm; màu càng đậm càng mạnh. ▲▼: tháng gần nhất nhiều hay ít hơn trung bình
                2 tháng trước. Nhãn giá: xu hướng vài tháng của một quỹ đại diện. Không gồm quỹ mở và quỹ châu Âu; một phần tiền vào ETF cổ phiếu Mỹ là tiền
                chuyển từ quỹ mở sang. Dòng tiền thường đi sau giá và chưa được kiểm chứng là dự báo được giá. Nguồn: TradingView, Yahoo Finance.
              </p>
            </details>
            <label className="flex cursor-pointer items-center gap-1.5" title="Quỹ ra mắt trong kỳ hoặc nhận tiền từ 40% tài sản trong 1–3 tháng">
              <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} className="accent-emerald-500" />
              Bỏ quỹ mới ({res.data.launches[period].funds})
            </label>
          </div>
        </>
      )}
    </section>
  );
};
