'use client';

import React, { useEffect, useState } from 'react';
import { CaretDown, Check, Question, X } from '@phosphor-icons/react';
import type { Condition, PlanData, PlanTone, Step } from '../utils/deployPlan';
import { PHASE_LABEL, ROTATION_GROUPS, type GroupState, type RotationPhase, type RotationResult } from '../utils/rotationCycle';
import type { CyclePhaseKey } from '../utils/cyclePhase';

const STORE_KEY = 'yourfin.deployCapital';
const TITLE_TONE: Record<PlanTone, string> = { GO: 'text-emerald-300', PROBE: 'text-amber-300', STOP: 'text-rose-300', UNKNOWN: 'text-zinc-200' };

const PHASE_COLOR: Record<RotationPhase, string> = { P1: '#38bdf8', P2: '#f59e0b', P3: '#a78bfa', P4: '#f43f5e', NONE: '#3f3f46' };
const PHASE_SHORT: Record<RotationPhase, string> = { P1: 'Tài chính, thép', P2: 'Bất động sản', P3: 'Hàng hóa, cảng', P4: 'Suy yếu', NONE: 'Chưa rõ' };
const PHASE_TITLE: Record<RotationPhase, string> = {
  ...PHASE_LABEL,
  P4: 'Chưa nhóm nào dẫn sóng, thị trường suy yếu',
};
const PHASE_NOTE: Record<RotationPhase, string> = {
  P1: 'Nhóm này đang tăng và hơn VN-Index nhiều nhất trong 3 tháng.',
  P2: 'Nhóm này đang tăng và hơn VN-Index nhiều nhất trong 3 tháng. Trong quá khứ, đây là lúc VN-Index về sau yếu nhất.',
  P3: 'Nhóm này đang tăng và hơn VN-Index nhiều nhất trong 3 tháng.',
  P4: 'Cả ba nhóm cùng giảm trong 3 tháng. Từ 2017 có 7 đợt như vậy: 5 đợt cao hơn sau 6 tháng, nhưng 2 đợt rơi thêm hơn 10% trong 3 tháng đầu.',
  NONE: 'Chưa nhóm nào vừa tăng vừa hơn VN-Index trong 3 tháng.',
};
/** Pha của vòng tròn kinh tế ứng với nhóm dẫn sóng */
const WHEEL_TO_ROTATION: Record<CyclePhaseKey, RotationPhase> = { recovery: 'P1', expansion: 'P2', late: 'P3', recession: 'P4' };

const n = (v: number, d = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });
const money = (v: number) => `${Math.round(v).toLocaleString('vi-VN')} đ`;
const month = (m: string) => m.split('-').reverse().join('/');

const ConditionRow: React.FC<{ c: Condition }> = ({ c }) => {
  const Icon = c.ok === null ? Question : c.ok ? Check : X;
  return (
    <li className="flex gap-2.5">
      <span
        role="img"
        aria-label={c.ok === null ? 'Chưa có số' : c.ok ? 'Đạt' : 'Chưa đạt'}
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
          c.ok === null ? 'bg-zinc-800 text-zinc-300' : c.ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
        }`}
      >
        <Icon size={10} weight="bold" />
      </span>
      <div className="min-w-0 text-xs leading-relaxed">
        <span className="font-medium text-zinc-200">{c.label}</span>
        <div className="tabular-nums text-zinc-400">{c.now}</div>
        {c.ok === false && c.need && <div className="tabular-nums text-amber-200/90">Cần: {c.need}</div>}
      </div>
    </li>
  );
};

const StepColumn: React.FC<{ step: Step; index: number; capital: number }> = ({ step, index, capital }) => {
  const open = step.status === 'OPEN';
  return (
    <li className="space-y-3">
      <div className={`h-2 rounded-full ${open ? 'bg-emerald-400' : 'bg-zinc-800'}`} />
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <span className={`text-lg font-semibold tabular-nums ${open ? 'text-emerald-300' : 'text-zinc-300'}`}>
            {step.pct}%{capital > 0 && <span className="ml-2 text-xs font-medium text-zinc-400">{money((capital * step.pct) / 100)}</span>}
          </span>
          <span className={`text-xs font-medium ${open ? 'text-emerald-300' : 'text-zinc-400'}`}>
            {open ? 'Đã mở' : step.status === 'WAIT' ? 'Chờ' : 'Chưa rõ'}
          </span>
        </div>
        <h4 className="text-sm font-medium text-zinc-100">
          Bước {index + 1}: {step.title}
        </h4>
      </div>
      <ul className="space-y-2.5">
        {step.conditions.map((c) => (
          <ConditionRow key={c.label} c={c} />
        ))}
      </ul>
    </li>
  );
};

const GroupRow: React.FC<{ g: GroupState; max: number; leading: boolean }> = ({ g, max, leading }) => {
  const width = `${(Math.abs(g.rs) / max) * 50}%`;
  const rising = g.leaders.filter((l) => l.ret > 0).map((l) => `${l.symbol} +${n(l.ret)}%`);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 text-xs sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9.5rem]">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-zinc-200">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: PHASE_COLOR[g.key] }} />
          <span className={leading ? 'font-semibold' : ''}>{ROTATION_GROUPS[g.key].label}</span>
        </div>
        <div className="pl-4 tabular-nums text-zinc-500">{rising.length ? `Mã còn tăng: ${rising.join(', ')}` : 'Không mã nào tăng trong 3 tháng'}</div>
      </div>
      <span aria-hidden className="relative col-span-2 row-start-2 h-1.5 rounded-full bg-zinc-900 sm:col-span-1 sm:row-start-auto">
        <span className="absolute left-1/2 top-[-3px] h-3 w-px bg-zinc-600" />
        <span className={`absolute top-0 h-1.5 rounded-full ${g.rs >= 0 ? 'bg-emerald-400' : 'bg-rose-400'}`} style={g.rs >= 0 ? { left: '50%', width } : { right: '50%', width }} />
      </span>
      <div className="text-right tabular-nums">
        <div className={g.rs >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
          {g.rs >= 0 ? 'Hơn' : 'Kém'} {n(Math.abs(g.rs))} điểm
        </div>
        <div className="text-zinc-500">1 tháng: {g.rsShort >= 0 ? 'hơn' : 'kém'} {n(Math.abs(g.rsShort))}</div>
      </div>
    </li>
  );
};

const Rotation: React.FC<{ r: RotationResult; wheelPhase?: CyclePhaseKey; wheelPhaseName?: string }> = ({ r, wheelPhase, wheelPhaseName }) => {
  const max = Math.max(...r.groups.map((g) => Math.abs(g.rs)), 1);
  const agree = wheelPhase ? WHEEL_TO_ROTATION[wheelPhase] === r.phase : null;
  const used = (['P1', 'P2', 'P3', 'P4', 'NONE'] as RotationPhase[]).filter((p) => r.timeline.some((t) => t.phase === p));
  return (
    <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-base font-semibold text-zinc-100">{PHASE_TITLE[r.phase]}</h3>
          <p className="text-xs leading-relaxed text-zinc-400">
            {PHASE_NOTE[r.phase]}
            {wheelPhaseName && agree !== null && (
              <>
                {' '}
                Kinh tế đang ở pha {wheelPhaseName}, {agree ? 'dòng tiền đã xác nhận.' : 'dòng tiền chưa xác nhận.'}
              </>
            )}
          </p>
        </div>
        <div>
          <div className="flex h-3 gap-px overflow-hidden rounded-full">
            {r.timeline.map((t) => (
              <div key={t.month} title={`${month(t.month)}: ${PHASE_LABEL[t.phase]}`} className="flex-1" style={{ backgroundColor: PHASE_COLOR[t.phase] }} />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] tabular-nums text-zinc-500">
            <span>{month(r.timeline[0].month)}</span>
            <span>{month(r.timeline[r.timeline.length - 1].month)}</span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-400">
            {used.map((p) => (
              <li key={p} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: PHASE_COLOR[p] }} />
                {PHASE_SHORT[p]}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="space-y-3">
        <div className="text-xs text-zinc-400">So với VN-Index trong 3 tháng</div>
        <ul className="space-y-4">
          {r.groups.map((g) => (
            <GroupRow key={g.key} g={g} max={max} leading={g.key === r.phase} />
          ))}
        </ul>
      </div>
    </div>
  );
};

/**
 * Một bảng, một kết luận: được giải ngân bao nhiêu, còn chờ điều gì, và nhóm nào đang dẫn sóng.
 * Quy tắc và kiểm chứng: utils/deployPlan.ts, utils/rotationCycle.ts.
 */
export const MarketPlanPanel: React.FC<{
  rotation: RotationResult | null;
  rotationFailed?: boolean;
  wheelPhase?: CyclePhaseKey;
  wheelPhaseName?: string;
}> = ({ rotation, rotationFailed = false, wheelPhase, wheelPhaseName }) => {
  const [data, setData] = useState<PlanData | null>(null);
  const [failed, setFailed] = useState(false);
  const [capital, setCapital] = useState(0);
  const [showRefs, setShowRefs] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/macro/plan')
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

  const plan = data?.plan;
  return (
    <section className="space-y-6 rounded-2xl border border-zinc-800 bg-zinc-950/95 p-4 sm:p-6">
      {!plan ? (
        <p className="text-sm text-zinc-400">{failed ? 'Chưa tải được kế hoạch giải ngân. Thử tải lại trang.' : 'Đang tính kế hoạch giải ngân…'}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            <div className="min-w-0 space-y-1">
              <h2 className={`text-xl font-semibold sm:text-2xl ${TITLE_TONE[plan.tone]}`}>
                {plan.title}
                {plan.openPct > 0 && plan.openPct < 100 && `, tối đa ${plan.openPct}% vốn`}
              </h2>
              <p className="text-sm text-zinc-300">{plan.reason}</p>
            </div>
            <div className="w-full sm:w-auto">
              <label htmlFor="deploy-capital" className="block text-xs text-zinc-400">
                Vốn dành cho cổ phiếu (đ)
              </label>
              <input
                id="deploy-capital"
                inputMode="numeric"
                value={capital ? capital.toLocaleString('vi-VN') : ''}
                onChange={(e) => changeCapital(e.target.value)}
                placeholder="100.000.000"
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm tabular-nums text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none sm:w-52"
              />
              {capital > 0 && plan.openPct > 0 && (
                <div className="mt-1 text-xs tabular-nums text-zinc-300">Được dùng: {money((capital * plan.openPct) / 100)}</div>
              )}
            </div>
          </div>

          <ol className="grid gap-x-6 gap-y-7 md:grid-cols-[3fr_3fr_4fr]">
            {plan.steps.map((s, i) => (
              <StepColumn key={s.title} step={s} index={i} capital={capital} />
            ))}
          </ol>
        </>
      )}

      <div className="border-t border-zinc-800 pt-6">
        {rotation ? (
          <Rotation r={rotation} wheelPhase={wheelPhase} wheelPhaseName={wheelPhaseName} />
        ) : (
          <p className="text-sm text-zinc-400">{rotationFailed ? 'Chưa lấy được dữ liệu nhóm dẫn sóng.' : 'Đang tính nhóm dẫn sóng…'}</p>
        )}
      </div>

      {data && data.references.length > 0 && (
        <div className="border-t border-zinc-800 pt-4">
          <button
            type="button"
            aria-expanded={showRefs}
            onClick={() => setShowRefs((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 text-left text-xs text-zinc-400 transition-colors hover:text-zinc-200"
          >
            <span>Số liệu tham khảo, không tính vào kết luận</span>
            <CaretDown size={14} className={`shrink-0 transition-transform ${showRefs ? 'rotate-180' : ''}`} />
          </button>
          {showRefs && (
            <>
              <dl className="mt-4 grid gap-x-10 gap-y-3 text-xs md:grid-cols-2">
                {data.references.map((x) => (
                  <div key={x.label}>
                    <dt className="text-zinc-300">{x.label}</dt>
                    <dd className="tabular-nums text-zinc-400">{x.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-[11px] leading-relaxed text-zinc-500">
                Đo VN-Index 2018–2026: đi theo ba bước này lãi 9,8%/năm, lúc tệ nhất giảm 14%; luôn nắm giữ lãi 5,2%/năm, lúc tệ nhất giảm 45%. Đây là khung kiểm soát rủi ro, không phải khuyến nghị đầu tư.
                {data.asOf && ` Thanh khoản tính đến phiên ${data.asOf.split('-').reverse().join('/')}.`}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
};
