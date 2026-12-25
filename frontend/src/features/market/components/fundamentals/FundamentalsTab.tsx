'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { factsOf } from '../../fundamentals/facts';
import { fmt, fmtDong, fmtPct, fmtTy, fmtX } from '../../fundamentals/format';
import { WHOLE_MARKET } from '../../fundamentals/industries';
import { canslim, verdictOf } from '../../fundamentals/insights';
import { rate } from '../../fundamentals/market';
import type { FundamentalsPayload } from '../../fundamentals/payload';
import { gradeOf } from '../../fundamentals/scoring';
import type { MinerviniAnalysisResult } from '../../types/minervini.types';
import { CanslimPanel } from './CanslimPanel';
import { FinancialsPanel } from './FinancialsPanel';
import { MethodPanel } from './MethodPanel';
import { OverviewPanel } from './OverviewPanel';
import { ScorePanel } from './ScorePanel';
import { SectorPanel } from './SectorPanel';
import { GradeScale, Pill, TONE, toneOfGrade } from './ui';
import { ValuationPanel } from './ValuationPanel';

const TABS = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'valuation', label: 'Định giá' },
  { id: 'score', label: 'Bảng điểm' },
  { id: 'canslim', label: 'CANSLIM' },
  { id: 'financials', label: 'Báo cáo tài chính' },
  { id: 'sector', label: 'So với ngành' },
  { id: 'method', label: 'Cách tính' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const MARKET_LABEL = { FAVORABLE: 'Thuận lợi', NEUTRAL: 'Trung tính', UNFAVORABLE: 'Bất lợi' } as const;

/** "16950", "16.950" hoặc "16,95" (nghìn đồng) đều hiểu là 16.950 đồng */
export function parsePrice(text: string): number | null {
  const t = text.trim();
  const n = /^\d{1,3}(\.\d{3})+$/.test(t) ? Number(t.replace(/\./g, '')) : Number(t.replace(',', '.'));
  if (!t || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n < 1000 ? n * 1000 : n);
}

type State = { status: 'loading' } | { status: 'error'; message: string; missing: boolean } | { status: 'ready'; data: FundamentalsPayload };

interface Props {
  symbol: string;
  /** Giá đang khớp, đồng; 0 khi chưa có */
  price: number;
  minervini: MinerviniAnalysisResult | null;
  onSelectSymbol: (symbol: string) => void;
}

/** Đổi mã thì dựng lại từ đầu để không lẫn giá nhập tay và số liệu của mã trước */
export function FundamentalsTab(props: Props) {
  return (
    <div className="-mx-3 sm:mx-0">
      <Loaded key={props.symbol} {...props} />
    </div>
  );
}

function Loaded({ symbol, price, minervini, onSelectSymbol }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/market/fundamentals?symbol=${encodeURIComponent(symbol)}`, { signal: stop.signal })
      .then(async (r) => {
        const json = await r.json();
        setState(json.success ? { status: 'ready', data: json.data } : { status: 'error', message: json.error, missing: r.status === 404 });
      })
      .catch(() => {
        if (!stop.signal.aborted) setState({ status: 'error', message: 'Không tải được báo cáo tài chính. Kiểm tra kết nối mạng rồi thử lại.', missing: false });
      });
    return () => stop.abort();
  }, [symbol, attempt]);

  if (state.status === 'loading')
    return (
      <div className="space-y-4" role="status" aria-label="Đang tải báo cáo tài chính">
        <div className="h-48 animate-pulse rounded-2xl bg-zinc-900/60" />
        <div className="grid gap-4 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-72 animate-pulse rounded-2xl bg-zinc-900/60" />
          ))}
        </div>
      </div>
    );
  if (state.status === 'error')
    return (
      <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-8 text-center">
        <p className="text-sm text-zinc-300">{state.message}</p>
        {!state.missing && (
          <button
            type="button"
            onClick={() => {
              setState({ status: 'loading' });
              setAttempt((n) => n + 1);
            }}
            className="mt-4 rounded-xl bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700"
          >
            Thử lại
          </button>
        )}
      </div>
    );
  return <Report data={state.data} price={price} minervini={minervini} onSelectSymbol={onSelectSymbol} />;
}

function Report({ data, price, minervini, onSelectSymbol }: { data: FundamentalsPayload } & Omit<Props, 'symbol'>) {
  const [tab, setTab] = useState<TabId>('overview');
  const [typed, setTyped] = useState('');
  const marketPrice = price > 0 ? price : data.closePrice;
  const custom = parsePrice(typed);
  const used = custom ?? marketPrice;
  const e = useMemo(() => rate(factsOf(data.compact, used), data.sector, data.ranks, data.peers, data.riskFree), [data, used]);
  const { facts: f, score } = e;
  const verdict = verdictOf(e);
  const grade = gradeOf(score.total);
  const period = data.compact.p.replace(/^(\d{4})Q(\d)$/, 'Q$2/$1');

  const canslimRows = useMemo(() => {
    if (!data.record) return [];
    const high = data.high52;
    const own = minervini?.symbol === data.symbol ? minervini : null;
    const state = own?.marketState?.state;
    return canslim(data.record, e, {
      price: used,
      rsRating: own?.rsRating ?? null,
      fromHigh52: high && used ? Math.min(0, (used / high - 1) * 100) : null,
      volumeRatio: own?.volume && data.volume20 ? own.volume / data.volume20 : null,
      market: state ? { label: MARKET_LABEL[state], ok: state === 'FAVORABLE' ? true : state === 'UNFAVORABLE' ? false : null } : null,
    });
  }, [data, e, minervini, used]);

  const stats: [string, string][] = [
    ['Vốn hoá', fmtTy(f.mcap, true)],
    ['P/E', fmtX(f.pe)],
    ['P/B', fmtX(f.pb, 2)],
    ['EPS 4 quý', fmtDong(f.eps)],
    ['Sổ sách / CP', fmtDong(f.bvps)],
    ['ROE', fmtPct(f.roe[4])],
    ['Suất cổ tức', fmtPct(f.divYield)],
  ];

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-4 sm:p-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(240px,320px)_1fr]">
          <div>
            <div className="flex items-end gap-3">
              <span className="font-mono text-5xl font-black leading-none tabular-nums text-zinc-50">{fmt(score.total)}</span>
              <span className="pb-0.5">
                <span className={`block text-sm font-bold ${TONE[toneOfGrade(grade.grade)].text}`}>
                  Hạng {grade.grade} · {grade.label}
                </span>
                <span className="block text-[11px] text-zinc-500">trên thang 100</span>
              </span>
            </div>
            <div className="mt-4">
              <GradeScale total={score.total} />
            </div>
            <p className="mt-3 text-xs text-zinc-400">
              Xếp <b className="font-mono text-zinc-100">{data.marketRank.pos.toLocaleString('vi-VN')}</b>/{data.marketRank.total.toLocaleString('vi-VN')} doanh nghiệp
              {data.sector !== WHOLE_MARKET && (
                <>
                  , <b className="font-mono text-zinc-100">{data.sectorRank.pos}</b>/{data.sectorRank.total} trong ngành {data.sector}
                </>
              )}
            </p>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap gap-2">
              <Pill tone={verdict.quality.tone}>{verdict.quality.label}</Pill>
              <Pill tone={verdict.price.tone}>{verdict.price.label}</Pill>
            </div>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-300">{verdict.text}</p>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 xl:grid-cols-[1.5fr_repeat(6,1fr)]">
              {stats.map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="truncate text-[11px] text-zinc-500">{k}</dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-zinc-100">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-800/80 pt-4 text-xs text-zinc-400">
              <label className="flex items-center gap-2">
                Tính thử với giá
                <input
                  value={typed}
                  onChange={(ev) => setTyped(ev.target.value)}
                  placeholder={fmtDong(marketPrice)}
                  inputMode="decimal"
                  aria-invalid={typed !== '' && custom === null}
                  className="w-28 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-right font-mono tabular-nums text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-emerald-500 aria-[invalid=true]:border-rose-500"
                />
              </label>
              {typed !== '' &&
                (custom ? (
                  <button type="button" onClick={() => setTyped('')} className="font-semibold text-emerald-400 hover:text-emerald-300">
                    Về giá hiện tại
                  </button>
                ) : (
                  <span className="text-rose-400">Nhập số, ví dụ {fmtDong(marketPrice)}</span>
                ))}
              <span className="text-zinc-500">Số liệu đến {period}. Thứ hạng theo giá đóng cửa gần nhất.</span>
            </div>
          </div>
        </div>
      </section>

      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Phân tích cơ bản">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${tab === t.id ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && <OverviewPanel data={data} e={e} onOpen={setTab} />}
      {tab === 'valuation' && <ValuationPanel data={data} e={e} />}
      {tab === 'score' && <ScorePanel data={data} e={e} />}
      {tab === 'canslim' && (canslimRows.length ? <CanslimPanel rows={canslimRows} /> : <p className="text-sm text-zinc-400">Chưa tải được báo cáo chi tiết để chấm CANSLIM. Hãy thử lại sau ít phút.</p>)}
      {tab === 'financials' && <FinancialsPanel record={data.record} />}
      {tab === 'sector' && <SectorPanel data={data} onSelectSymbol={onSelectSymbol} />}
      {tab === 'method' && <MethodPanel data={data} e={e} />}
    </div>
  );
}
