'use client';

import React from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { PHASE_LABEL, ROTATION_GROUPS, type RegimeFactor, type RotationPhase, type RotationResult } from '../utils/rotationCycle';
import type { CyclePhaseKey } from '../utils/cyclePhase';

const COLOR: Record<RotationPhase, string> = {
  P1: '#38bdf8',
  P2: '#f59e0b',
  P3: '#f97316',
  P4: '#f43f5e',
  NONE: '#3f3f46',
};
const STEPS: RotationPhase[] = ['P1', 'P2', 'P3', 'P4'];
/** Vòng tròn vĩ mô (đồng hồ đầu tư) tương ứng với pha của cẩm nang */
const WHEEL_TO_ROTATION: Record<CyclePhaseKey, RotationPhase> = { recovery: 'P1', expansion: 'P2', late: 'P3', recession: 'P4' };

const FACTOR_LABEL: Record<RegimeFactor['key'], string> = {
  liquidity: 'Thanh khoản NHNN',
  rates: 'Lãi suất',
  fx: 'Tỷ giá & DXY',
  credit: 'Tín dụng & trái phiếu DN',
};

const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;

/** Chu kỳ theo dòng tiền xoay tua giữa các nhóm ngành (cẩm nang 2020–2026), kèm yếu tố vĩ mô — xem utils/rotationCycle.ts */
/** Dữ liệu do vòng tròn vĩ mô tải một lần rồi truyền xuống (dùng chung với phần nhóm ngành) */
export const RotationCyclePanel: React.FC<{
  data: { rotation: RotationResult; factors: RegimeFactor[] } | null;
  failed?: boolean;
  wheelPhase?: CyclePhaseKey;
  wheelPhaseName?: string;
}> = ({ data, failed = false, wheelPhase, wheelPhaseName }) => {

  if (!data) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-950/95 p-4 text-xs text-zinc-500">
        {failed ? 'Chưa lấy được dữ liệu chu kỳ xoay tua.' : 'Đang tính chu kỳ dòng tiền xoay tua…'}
      </div>
    );
  }

  const { rotation: r, factors } = data;
  const known = factors.filter((f) => f.score !== null);
  const total = known.reduce((s, f) => s + (f.score ?? 0), 0);
  const agree = wheelPhase ? WHEEL_TO_ROTATION[wheelPhase] === r.phase : null;
  const maxRs = Math.max(...r.groups.map((g) => Math.abs(g.rs)), 1);

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-950/95 p-4 sm:p-5">
      {/* Kết luận */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ArrowsClockwise className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Chu kỳ theo dòng tiền xoay tua</h3>
        </div>
        <span className="rounded-lg px-3 py-1 text-xs font-bold text-zinc-950" style={{ backgroundColor: COLOR[r.phase] === '#3f3f46' ? '#a1a1aa' : COLOR[r.phase] }}>
          {PHASE_LABEL[r.phase]}
        </span>
      </div>
      {r.phase === 'P4' && (
        <p className="-mt-2 text-[11px] text-zinc-400">
          Xác định theo giá: VN-Index dưới MA200 đang đi xuống và cả 3 nhóm cùng giảm. Đo 2017–2026, lúc này thường đã gần đáy (VN-Index
          trung bình +9,9% sau 6 tháng), không phải tín hiệu bán.
        </p>
      )}

      {/* 4 pha theo thứ tự */}
      <div className="grid grid-cols-4 gap-1.5">
        {STEPS.map((p) => (
          <div
            key={p}
            className={`rounded-lg border px-2 py-1.5 text-center text-[10px] leading-tight ${p === r.phase ? 'border-white/60 text-white' : 'border-zinc-800 text-zinc-500'}`}
            style={p === r.phase ? { backgroundColor: `${COLOR[p]}33` } : undefined}
          >
            <div className="font-bold" style={{ color: COLOR[p] }}>
              {p.replace('P', 'Pha ')}
            </div>
            <div>{p === 'P4' ? 'Không nhóm dẫn' : ROTATION_GROUPS[p as 'P1'].hint.split(': ')[1]}</div>
          </div>
        ))}
      </div>

      {/* 24 tháng gần nhất */}
      <div>
        <div className="flex h-4 overflow-hidden rounded">
          {r.timeline.map((t) => (
            <div key={t.month} title={`${t.month.split('-').reverse().join('/')}: ${PHASE_LABEL[t.phase]}`} className="flex-1 border-r border-zinc-950" style={{ backgroundColor: COLOR[t.phase] }} />
          ))}
        </div>
        <div className="mt-0.5 flex justify-between text-[9px] font-mono text-zinc-500">
          <span>{r.timeline[0]?.month.split('-').reverse().join('/')}</span>
          <span>24 tháng gần nhất</span>
          <span>{r.timeline[r.timeline.length - 1]?.month.split('-').reverse().join('/')}</span>
        </div>
      </div>

      {/* 3 nhóm dẫn dắt */}
      <div className="space-y-1.5">
        {r.groups.map((g) => {
          const w = (Math.abs(g.rs) / maxRs) * 50;
          return (
            <div key={g.key} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-3 text-[11px]">
              <div className="min-w-0">
                <div className="truncate text-zinc-200">
                  <b style={{ color: COLOR[g.key] }}>{g.key.replace('P', 'Pha ')}</b> {ROTATION_GROUPS[g.key].label}
                </div>
                <div className="truncate font-mono text-[10px] text-zinc-500">
                  Mạnh nhất: {g.leaders.map((l) => `${l.symbol} ${pct(l.ret)}`).join(' · ')}
                </div>
              </div>
              <span className="relative h-3" title="Hơn/kém VN-Index 3 tháng">
                <span className="absolute left-1/2 top-0 h-3 w-px bg-zinc-700" />
                <span
                  className={`absolute top-0 h-3 rounded-sm ${g.rs >= 0 ? 'bg-emerald-500/70' : 'bg-rose-500/70'}`}
                  style={g.rs >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                />
              </span>
              <span className="w-[200px] whitespace-nowrap text-right font-mono tabular-nums">
                <span className={g.rs >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{pct(g.rs)}</span>
                <span className="text-zinc-500"> vs VNI · </span>
                <span title="1 tháng gần nhất hơn/kém VN-Index" className={g.rsShort >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {g.rsShort >= 0 ? '▲' : '▼'}
                </span>
                <span className="text-zinc-400"> {Math.round(g.above50)}% &gt;MA50</span>
              </span>
            </div>
          );
        })}
        <div className="text-[10px] text-zinc-500">
          VN-Index {r.vni.close.toLocaleString('vi-VN', { maximumFractionDigits: 0 })} {r.vni.close >= r.vni.ma200 ? 'trên' : 'dưới'} MA200 (
          {r.vni.ma200.toLocaleString('vi-VN', { maximumFractionDigits: 0 })}, {r.vni.ma200Rising ? 'đi lên' : 'đi xuống'}), 3 tháng {pct(r.vni.ret)}.
        </div>
      </div>

      {/* Yếu tố vĩ mô (Module 1 của cẩm nang) */}
      <div className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-zinc-100">Yếu tố vĩ mô</span>
          <span className={`font-mono font-bold ${total > 0 ? 'text-emerald-300' : total < 0 ? 'text-rose-300' : 'text-zinc-300'}`}>
            {total > 0 ? 'Thuận' : total < 0 ? 'Nghịch' : 'Trung tính'} ({total > 0 ? '+' : ''}
            {total}/{known.length})
          </span>
        </div>
        {factors.map((f) => (
          <div key={f.key} className="grid grid-cols-[20px_120px_minmax(0,1fr)] items-center gap-2 text-[11px]">
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold text-zinc-950 ${
                f.score === null ? 'bg-zinc-700' : f.score > 0 ? 'bg-emerald-400' : f.score < 0 ? 'bg-rose-400' : 'bg-zinc-400'
              }`}
            >
              {f.score === null ? '?' : f.score > 0 ? '+' : f.score < 0 ? '−' : '0'}
            </span>
            <span className="text-zinc-300">{FACTOR_LABEL[f.key]}</span>
            <span className="truncate text-zinc-500" title={f.value}>
              {f.value}
            </span>
          </div>
        ))}
      </div>

      <p className="text-[10px] text-zinc-500">
        {wheelPhaseName && agree !== null && (
          <>
            Vòng tròn vĩ mô bên dưới đang ở <b className="text-zinc-300">{wheelPhaseName}</b>,{' '}
            {agree ? 'khớp với pha dòng tiền.' : 'chưa khớp với pha dòng tiền: hai cách đo đang cho tín hiệu khác nhau.'}{' '}
          </>
        )}
        Đo 2017–2026: khi nhóm BĐS (Pha 2) dẫn dắt, VN-Index 6 tháng sau yếu nhất. Tham khảo, không phải
        tín hiệu mua bán.
      </p>
    </section>
  );
};
