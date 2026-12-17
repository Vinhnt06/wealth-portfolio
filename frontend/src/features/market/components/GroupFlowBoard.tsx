'use client';

/**
 * Bảng dòng tiền theo nhóm (ngành × cỡ vốn hóa) trong Radar nổ vol.
 * Chỉ hiện kết luận và vài số cốt lõi; quy tắc phân loại nằm ở utils/groupFlow.ts.
 */
import React, { useMemo, useState } from 'react';
import { CaretDown, CaretUp, Star } from '@phosphor-icons/react';
import {
  CAP_TIER_LABEL,
  CAP_TIER_RANGE,
  GROUP_STATUS_TEXT,
  type GroupFlow,
  type GroupStatus,
} from '../utils/groupFlow';

type View = GroupFlow['kind'];
type Sort = 'net' | 'change' | 'share';

const VIEWS: { key: View; label: string; hint: string }[] = [
  { key: 'sectorTier', label: 'Ngành × vốn hóa', hint: 'Ví dụ ngân hàng lớn khác ngân hàng nhỏ' },
  { key: 'sector', label: 'Theo ngành', hint: 'Gộp mọi cỡ vốn hóa trong ngành' },
  { key: 'tier', label: 'Theo cỡ vốn hóa', hint: 'Tiền đang chảy vào trụ, vừa hay nhỏ' },
];

const SORTS: { key: Sort; label: string }[] = [
  { key: 'net', label: 'Tiền vào ròng' },
  { key: 'change', label: 'Tăng mạnh nhất' },
  { key: 'share', label: 'Hút tiền nhiều nhất' },
];

const STATUS_CLS: Record<GroupStatus, string> = {
  STRONG_IN: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40',
  IN: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25',
  WEAK_UP: 'text-lime-300 bg-lime-500/10 border-lime-500/25',
  MIXED: 'text-zinc-300 bg-zinc-800/60 border-zinc-700',
  WEAK_DOWN: 'text-orange-300 bg-orange-500/10 border-orange-500/25',
  OUT: 'text-rose-400 bg-rose-500/10 border-rose-500/25',
  STRONG_OUT: 'text-rose-300 bg-rose-500/15 border-rose-500/40',
  WAIT: 'text-zinc-400 bg-zinc-900 border-zinc-800',
};

const PIN_KEY = 'yourfin.radarPinnedGroups';

const nf = (v: number, d = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const signed = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(Math.abs(v), d)}`;
const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-300');
/** Tỷ đồng → "1,25 nghìn tỷ" / "320 tỷ" */
const bn = (v: number, sign = false) => {
  const a = Math.abs(v);
  const body = a >= 1000 ? `${nf(a / 1000, 2)} nghìn tỷ` : `${nf(a, 0)} tỷ`;
  return (v < 0 ? '−' : sign && v > 0 ? '+' : '') + body;
};

function loadPins(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const v = JSON.parse(localStorage.getItem(PIN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface Props {
  groups: GroupFlow[];
  universe: number;
  sessionProgressPct: number;
  isTradingSession: boolean;
  onInspect: (symbol: string) => void;
}

export const GroupFlowBoard: React.FC<Props> = ({ groups, universe, sessionProgressPct, isTradingSession, onInspect }) => {
  const [view, setView] = useState<View>('sectorTier');
  const [sort, setSort] = useState<Sort>('net');
  const [open, setOpen] = useState<string | null>(null);
  const [pins, setPins] = useState<string[]>(loadPins);

  const togglePin = (key: string) =>
    setPins((cur) => {
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      localStorage.setItem(PIN_KEY, JSON.stringify(next));
      return next;
    });

  const list = useMemo(() => {
    const score = (g: GroupFlow) => (sort === 'net' ? g.netFlowB : sort === 'change' ? g.changePct : g.relShare);
    return groups
      .filter((g) => g.kind === view)
      .sort((a, b) => Number(pins.includes(b.key)) - Number(pins.includes(a.key)) || score(b) - score(a));
  }, [groups, view, sort, pins]);

  // Kết luận nhanh: nhóm hút tiền mạnh nhất và rút tiền mạnh nhất (ngành × vốn hóa)
  const headline = useMemo(() => {
    const st = groups.filter((g) => g.kind === 'sectorTier' && g.status !== 'WAIT');
    const best = [...st].filter((g) => g.netFlowB > 0).sort((a, b) => b.netFlowB * b.relShare - a.netFlowB * a.relShare)[0];
    const worst = [...st].filter((g) => g.netFlowB < 0).sort((a, b) => a.netFlowB * a.relShare - b.netFlowB * b.relShare)[0];
    return { best, worst };
  }, [groups]);

  const early = isTradingSession && groups.some((g) => g.status === 'WAIT');

  if (groups.length === 0) return null;

  return (
    <div className="rounded-2xl bg-zinc-950/90 border border-zinc-800/80 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-zinc-100">Dòng tiền theo nhóm</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Nhóm nào đang hút tiền và tăng mạnh, tính từ các mã nổ vol và biến động giá trong phiên
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-mono">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              onClick={() => { setView(v.key); setOpen(null); }}
              title={v.hint}
              className={`px-3 py-1.5 rounded-lg transition-all ${view === v.key ? 'bg-zinc-800 text-zinc-100 font-bold' : 'text-zinc-400 hover:text-zinc-200'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {early ? (
        <p className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400">
          Phiên mới qua {sessionProgressPct}%: số liệu còn quá sớm để kết luận nhóm nào hút tiền. Các số bên dưới chỉ để tham khảo.
        </p>
      ) : (
        (headline.best || headline.worst) && (
          <div className="grid gap-2 sm:grid-cols-2 text-xs">
            {headline.best && (
              <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-zinc-300">
                <span className="text-emerald-300 font-semibold">Tiền vào nhiều nhất:</span>{' '}
                <b className="text-white">{headline.best.label}</b> ({bn(headline.best.netFlowB, true)}, {signed(headline.best.changePct)}%)
              </p>
            )}
            {headline.worst && (
              <p className="rounded-xl border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-zinc-300">
                <span className="text-rose-300 font-semibold">Tiền ra nhiều nhất:</span>{' '}
                <b className="text-white">{headline.worst.label}</b> ({bn(headline.worst.netFlowB, true)}, {signed(headline.worst.changePct)}%)
              </p>
            )}
          </div>
        )
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-zinc-500">Xếp theo</span>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 font-mono">
          {SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => setSort(s.key)}
              className={`px-2.5 py-1 rounded-lg transition-all ${sort === s.key ? 'bg-zinc-800 text-amber-400 font-bold' : 'text-zinc-400 hover:text-zinc-200'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <span className="text-zinc-600 hidden md:inline">
          Vốn hóa: lớn {CAP_TIER_RANGE.LARGE} · vừa {CAP_TIER_RANGE.MID} · nhỏ {CAP_TIER_RANGE.SMALL}
        </span>
      </div>

      <div className="space-y-2">
        {list.map((g) => {
          const pinned = pins.includes(g.key);
          const expanded = open === g.key;
          const wait = g.status === 'WAIT';
          return (
            <div key={g.key} className={`rounded-xl border bg-zinc-900/40 ${pinned ? 'border-amber-500/40' : 'border-zinc-800/80'}`}>
              <div className="p-3 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      onClick={() => togglePin(g.key)}
                      aria-pressed={pinned}
                      aria-label={pinned ? `Bỏ theo dõi ${g.label}` : `Theo dõi ${g.label}`}
                      className={`shrink-0 ${pinned ? 'text-amber-400' : 'text-zinc-600 hover:text-zinc-300'}`}
                    >
                      <Star className="w-4 h-4" weight={pinned ? 'fill' : 'regular'} />
                    </button>
                    <h3 className="text-sm font-bold text-zinc-100 truncate">{g.label}</h3>
                    <span className="text-[11px] font-mono text-zinc-500 shrink-0">{g.n} mã</span>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${STATUS_CLS[g.status]}`}>
                    {GROUP_STATUS_TEXT[g.status]}
                  </span>
                </div>

                <div className={`grid grid-cols-2 md:grid-cols-4 gap-2 ${wait ? 'opacity-60' : ''}`}>
                  <Cell label="Giá bình quân" value={`${signed(g.changePct, 2)}%`} cls={tone(g.changePct)} sub={`${g.up}/${g.n} mã tăng · ${g.down} giảm`} />
                  <Cell label="Tiền vào ròng (ước tính)" value={bn(g.netFlowB, true)} cls={tone(g.netFlowB)} sub={`GTGD ${bn(g.valueB)}`} />
                  <Cell
                    label="Hút tiền so với mọi khi"
                    value={`${nf(g.relShare, 2)}×`}
                    cls={g.relShare >= 1.2 ? 'text-amber-400' : g.relShare >= 1 ? 'text-zinc-100' : 'text-zinc-400'}
                    sub={`${nf(g.shareNowPct)}% thanh khoản (thường ${nf(g.shareNormalPct)}%)`}
                  />
                  <Cell
                    label="Nổ vol đang tăng"
                    value={`${g.surgeUp} mã`}
                    cls={g.surgeUp > 0 ? 'text-emerald-400' : 'text-zinc-400'}
                    sub={g.perf1M !== null ? `Đã đi 1 tuần ${signed(g.perf1W ?? 0)}% · 1 tháng ${signed(g.perf1M)}%` : undefined}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                    <span className="text-zinc-500">{g.netFlowB >= 0 ? 'Dẫn dắt:' : 'Bị bán nhiều:'}</span>
                    {g.leaders.length === 0 && <span className="text-zinc-600">—</span>}
                    {g.leaders.map((m) => (
                      <button
                        key={m.symbol}
                        onClick={() => onInspect(m.symbol)}
                        className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 hover:border-amber-500/50 text-zinc-200"
                        title={`Soi ${m.symbol}`}
                      >
                        {m.symbol} <span className={tone(m.changePct)}>{signed(m.changePct)}%</span>
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setOpen(expanded ? null : g.key)}
                    aria-expanded={expanded}
                    className="flex items-center gap-1 text-[11px] font-mono text-zinc-400 hover:text-zinc-100"
                  >
                    {expanded ? 'Thu gọn' : `Xem ${g.n} mã`}
                    {expanded ? <CaretUp className="w-3 h-3" /> : <CaretDown className="w-3 h-3" />}
                  </button>
                </div>
              </div>

              {expanded && (
                <div className="border-t border-zinc-800/80 px-3 sm:px-4 py-2 overflow-x-auto">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="text-zinc-500 text-left">
                        <th className="py-1.5 pr-3 font-normal">Mã</th>
                        {view !== 'sectorTier' && <th className="py-1.5 pr-3 font-normal">Vốn hóa</th>}
                        <th className="py-1.5 pr-3 font-normal text-right">Giá</th>
                        <th className="py-1.5 pr-3 font-normal text-right">GTGD</th>
                        <th className="py-1.5 font-normal text-right">Độ nổ vol</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.members.map((m) => (
                        <tr key={m.symbol} className="border-t border-zinc-800/50">
                          <td className="py-1.5 pr-3">
                            <button onClick={() => onInspect(m.symbol)} className="font-bold text-zinc-100 hover:text-amber-400">{m.symbol}</button>
                          </td>
                          {view !== 'sectorTier' && <td className="py-1.5 pr-3 text-zinc-400">{CAP_TIER_LABEL[m.tier]}</td>}
                          <td className={`py-1.5 pr-3 text-right ${tone(m.changePct)}`}>{signed(m.changePct, 2)}%</td>
                          <td className="py-1.5 pr-3 text-right text-zinc-300">{bn(m.valueB)}</td>
                          <td className={`py-1.5 text-right ${m.rVol >= 2 ? 'text-amber-400 font-bold' : m.rVol >= 1.3 ? 'text-emerald-400' : 'text-zinc-400'}`}>{nf(m.rVol, 2)}×</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-zinc-500">
        Tính trên {universe} mã thanh khoản chuẩn (không phải toàn bộ mã trên sàn). Tiền vào ròng là ước tính: GTGD các mã tăng trừ GTGD các mã giảm.
        Nhóm dưới 3 mã không được hiển thị.
      </p>
    </div>
  );
};

function Cell({ label, value, sub, cls = 'text-zinc-100' }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-lg bg-zinc-950/70 border border-zinc-800/60 p-2.5">
      <p className="text-[10px] text-zinc-500 leading-tight">{label}</p>
      <p className={`mt-0.5 text-base font-mono font-black ${cls}`}>{value}</p>
      {sub && <p className="text-[10px] text-zinc-500 leading-snug">{sub}</p>}
    </div>
  );
}
