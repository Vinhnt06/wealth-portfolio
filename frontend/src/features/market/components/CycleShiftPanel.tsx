'use client';

import React, { useMemo } from 'react';
import { Compass } from '@phosphor-icons/react';
import {
  computeOverallShiftProgress,
  type CycleInputs,
  type CyclePhaseKey,
  type ShiftContext,
} from '../utils/cyclePhase';

export interface CycleShiftPanelProps {
  inputs: CycleInputs;
  context: ShiftContext;
  names: Record<CyclePhaseKey, string>;
  colors: Record<CyclePhaseKey, string>;
}

/**
 * Thanh tiến trình chung cho biết pha hiện tại đang cách pha kế tiếp bao xa và mốc cập nhật vĩ mô gần nhất.
 */
export const CycleShiftPanel: React.FC<CycleShiftPanelProps> = ({
  inputs,
  context,
  names,
  colors,
}) => {
  const p = useMemo(() => computeOverallShiftProgress(inputs, context), [inputs, context]);
  const currentColor = colors[p.current];
  const targetColor = colors[p.target];
  const isNearShift = p.gap <= 3;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
          <h3 className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide">
            Tiến Trình Chuyển Pha
          </h3>
        </div>
        <span
          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
            isNearShift
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
          }`}
        >
          {p.statusLabel}
        </span>
      </div>

      {/* Phase Endpoints Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
        <div className="flex items-center gap-1.5">
          <span className="text-zinc-400">Hiện tại:</span>
          <span className="font-bold" style={{ color: currentColor }}>
            {names[p.current]}
          </span>
          <span className="text-zinc-300 font-semibold">({p.currentScore}đ)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-zinc-400">Kế tiếp:</span>
          <span className="font-bold" style={{ color: targetColor }}>
            {names[p.target]}
          </span>
          <span className="text-zinc-400">({p.targetScore}đ)</span>
        </div>
      </div>

      {/* Single Overall Progress Bar */}
      <div className="relative h-3 w-full rounded-full bg-zinc-900 border border-zinc-800 overflow-visible">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${p.progressPct}%`,
            background: `linear-gradient(90deg, ${currentColor}, ${targetColor})`,
          }}
        />
        <div
          className="absolute -top-0.5 w-4 h-4 -ml-2 rounded-full bg-zinc-100 border-2 shadow"
          style={{
            left: `${p.progressPct}%`,
            borderColor: targetColor,
          }}
        />
        <div
          title={`Ngưỡng sang pha ${names[p.target]}`}
          className="absolute right-0.5 -top-1 w-0.5 h-5 bg-amber-400 rounded-full"
        />
      </div>

      {/* Bottom 1-line Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 tabular-nums">
        <span>
          Tiến độ: <b className="text-zinc-200">{p.progressPct}%</b> · Còn cách{' '}
          <b className={isNearShift ? 'text-amber-300' : 'text-zinc-200'}>{p.gap} điểm</b> để sang pha mới
        </span>
        <span className="text-zinc-400">Mốc dữ liệu tới: {p.nextMilestoneText}</span>
      </div>
    </div>
  );
};
