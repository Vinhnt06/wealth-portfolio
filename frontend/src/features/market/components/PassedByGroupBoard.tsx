'use client';

import React, { useMemo, useState } from 'react';
import { ArrowRight } from '@phosphor-icons/react';
import { buildPassedByGroup, type PassInput, type PassGroupKind, type PassedGroup } from '../utils/passedByGroup';
import { CAP_TIER_LABEL, CAP_TIER_RANGE } from '../utils/groupFlow';

type View = PassGroupKind;

const VIEWS: { key: View; label: string; hint: string }[] = [
  { key: 'sector', label: 'Theo ngành', hint: 'Gộp mọi cỡ vốn hóa trong cùng ngành' },
  { key: 'sectorTier', label: 'Ngành × vốn hóa', hint: 'Tách mỗi ngành thành vốn hóa lớn, vừa, nhỏ' },
  { key: 'tier', label: 'Theo cỡ vốn hóa', hint: 'So cả thị trường theo cỡ vốn hóa' },
];

const DEFAULT_SHOWN = 6;
const MAX_CHIPS = 8;

interface Props {
  items: PassInput[];
  onInspect: (symbol: string) => void;
  /** Lọc bảng cổ phiếu theo ngành */
  onFilterSector: (sector: string) => void;
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1).replace('.', ',')}`;

export const PassedByGroupBoard: React.FC<Props> = ({ items, onInspect, onFilterSector }) => {
  const [view, setView] = useState<View>('sector');
  const [showAll, setShowAll] = useState(false);

  const data = useMemo(() => buildPassedByGroup(items), [items]);

  const list = useMemo(() => data.groups.filter((g) => g.kind === view), [data, view]);
  const withPassed = useMemo(() => list.filter((g) => g.passed > 0 || g.kind === 'tier'), [list]);
  const shown = showAll ? withPassed : withPassed.slice(0, DEFAULT_SHOWN);
  const maxPassed = Math.max(1, ...withPassed.map((g) => g.passed));
  const hiddenCount = withPassed.length - shown.length;
  const emptyCount = list.length - withPassed.length;

  const topSector = useMemo(() => data.groups.find((g) => g.kind === 'sector' && g.passed > 0), [data]);
  const topSectorTier = useMemo(() => data.groups.find((g) => g.kind === 'sectorTier' && g.passed > 0), [data]);

  if (data.universe === 0) return null;

  return (
    <div className="rounded-2xl bg-zinc-950/90 border border-zinc-800/80 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base sm:text-lg font-bold text-zinc-100">Nhóm nào đang có nhiều mã đạt chuẩn nhất</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            {data.totalPassed} mã đạt 8/8 trên {data.universe} mã đủ thanh khoản
            {data.totalNear > 0 ? `, thêm ${data.totalNear} mã gần đạt (7/8)` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-mono">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              onClick={() => { setView(v.key); setShowAll(false); }}
              title={v.hint}
              className={`px-3 py-1.5 rounded-lg transition-all ${view === v.key ? 'bg-zinc-800 text-zinc-100 font-bold' : 'text-zinc-400 hover:text-zinc-200'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {data.totalPassed === 0 ? (
        <p className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400">
          Chưa có mã nào đạt đủ 8/8 tiêu chí. Các nhóm bên dưới xếp theo số mã gần đạt.
        </p>
      ) : (
        topSector && (
          <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-xs text-zinc-300">
            <span className="text-emerald-300 font-semibold">Nhiều mã đạt chuẩn nhất:</span>{' '}
            <b className="text-white">{topSector.label}</b> ({topSector.passed}/{topSector.total} mã, {topSector.passedPct}%)
            {topSectorTier ? (
              <>
                {' · '}
                {topSectorTier.sector === topSector.sector ? 'tập trung ở' : 'chia theo cỡ vốn hóa, nhiều nhất là'}{' '}
                <b className="text-white">{topSectorTier.label}</b> ({topSectorTier.passed}/{topSectorTier.total} mã)
              </>
            ) : null}
          </p>
        )
      )}

      <div className="space-y-2">
        {shown.map((g) => (
          <GroupRow key={g.key} g={g} maxPassed={maxPassed} onInspect={onInspect} onFilterSector={onFilterSector} />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>
          Vốn hóa: lớn {CAP_TIER_RANGE.LARGE} · vừa {CAP_TIER_RANGE.MID} · nhỏ {CAP_TIER_RANGE.SMALL}. Nhóm dưới 3 mã không được hiển thị
          {emptyCount > 0 ? `; ${emptyCount} nhóm chưa có mã nào đạt chuẩn.` : '.'}
        </span>
        {hiddenCount > 0 || showAll ? (
          <button onClick={() => setShowAll((s) => !s)} className="text-amber-400 hover:text-amber-300 font-semibold">
            {showAll ? 'Thu gọn' : `Xem thêm ${hiddenCount} nhóm`}
          </button>
        ) : null}
      </div>
    </div>
  );
};

const GroupRow: React.FC<{
  g: PassedGroup;
  maxPassed: number;
  onInspect: (s: string) => void;
  onFilterSector: (s: string) => void;
}> = ({ g, maxPassed, onInspect, onFilterSector }) => {
  const barPct = g.passed > 0 ? Math.max(4, Math.round((g.passed / maxPassed) * 100)) : 0;
  const chips = g.members.slice(0, MAX_CHIPS);
  const more = g.members.length - chips.length;
  const split = g.tierSplit
    ? (['LARGE', 'MID', 'SMALL'] as const)
        .filter((t) => g.tierSplit![t] > 0)
        .map((t) => `${CAP_TIER_LABEL[t].replace('vốn hóa ', '')} ${g.tierSplit![t]}`)
        .join(' · ')
    : '';

  return (
    <div className={`rounded-xl border bg-zinc-900/40 px-3 py-3 ${g.leading ? 'border-emerald-500/30' : 'border-zinc-800/80'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-sm text-zinc-100 truncate">{g.label}</span>
          {g.leading && (
            <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              Dẫn đầu xu hướng
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs font-mono text-zinc-400">
          <span>
            <b className="text-zinc-100">{g.passed}</b>/{g.total} mã đạt ({g.passedPct}%)
          </span>
          {g.passed > 0 && <span>RS TB <b className="text-zinc-100">{g.avgRs}</b></span>}
        </div>
      </div>

      <div className="mt-2 h-1.5 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
        <div className="h-full rounded-full bg-emerald-400/80" style={{ width: `${barPct}%` }} />
      </div>

      {(chips.length > 0 || g.near > 0 || split) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          {chips.map((m) => (
            <button
              key={m.symbol}
              onClick={() => onInspect(m.symbol)}
              title={`RS ${m.rsRating} · vốn hóa ${Math.round(m.mktCapT).toLocaleString('vi-VN')} tỷ`}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-200 hover:border-amber-400/60 hover:text-amber-300"
            >
              {m.symbol} <span className={m.changePct > 0 ? 'text-emerald-300' : m.changePct < 0 ? 'text-rose-300' : 'text-zinc-400'}>{signed(m.changePct)}%</span>
            </button>
          ))}
          {more > 0 && <span className="text-zinc-500">+{more} mã</span>}
          {g.near > 0 && <span className="text-zinc-500">· {g.near} mã gần đạt (7/8)</span>}
          {split && <span className="text-zinc-500">· vốn hóa: {split}</span>}
        </div>
      )}

      {g.sector && g.passed > 0 && (
        <button
          onClick={() => onFilterSector(g.sector as string)}
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 hover:text-amber-300"
        >
          Lọc riêng ngành này trong bảng <ArrowRight className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};
