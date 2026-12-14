'use client';

/**
 * Biểu đồ tổng quan:
 *  1. Tỷ suất của bạn so với VN-Index   2. Lãi/lỗ lũy kế   3. Mức giảm từ đỉnh   4. Từng tháng so với VN-Index
 *  5. Lãi đã chốt theo tháng            6. Lãi/lỗ theo mã  7. Tỷ trọng đang giữ   8. Số ngày giữ và kết quả
 * Màu: xanh dương = bạn, cam = VN-Index (đã kiểm tra phân biệt được với người mù màu); xanh lá/đỏ = lãi/lỗ, luôn kèm dấu.
 */
import React, { useMemo, useState } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from 'recharts';
import { rebase, type DayPoint } from '../utils/performance';
import { periodLabel, slicePoints, within, type Bounds, type Period, periodBounds } from '../utils/period';
import { realizedByMonth, realizedEvents } from '../utils/stats';
import { useJournal } from './JournalProvider';
import { Card, dmy, Empty, money, pct, today, tone } from './ui';

const ME = '#3987e5';
const VNI = '#d95926';
const UP = '#10b981';
const DOWN = '#f43f5e';
const axis = { fontSize: 11, fill: '#a1a1aa' };
const tip = {
  contentStyle: { background: '#09090b', border: '1px solid #3f3f46', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: '#a1a1aa' },
  itemStyle: { color: '#f4f4f5' },
};
// Trục luôn chứa mốc 0 để cột và chấm không bị cắt gốc
const withZero: [(v: number) => number, (v: number) => number] = [(min) => Math.min(0, Math.floor(min)), (max) => Math.max(0, Math.ceil(max))];
const short = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(2, 4)}`;

const RANGES = [
  { id: '1m', label: '1 tháng', days: 31 },
  { id: '3m', label: '3 tháng', days: 92 },
  { id: '6m', label: '6 tháng', days: 183 },
  { id: 'ytd', label: 'Năm nay', days: 0 },
  { id: 'all', label: 'Tất cả', days: 0 },
] as const;

const fromDate = (id: string) => {
  if (id === 'all') return null;
  if (id === 'ytd') return `${today().slice(0, 4)}-01-01`;
  const days = RANGES.find((r) => r.id === id)!.days;
  return new Date(Date.parse(today()) - days * 86400000).toISOString().slice(0, 10);
};

function monthly(points: DayPoint[]) {
  const last = new Map<string, DayPoint>();
  points.forEach((p) => last.set(p.date.slice(0, 7), p));
  let prev = { ret: 0, vni: 0 };
  return [...last].map(([month, p]) => {
    const me = ((1 + p.ret / 100) / (1 + prev.ret / 100) - 1) * 100;
    const vni = ((1 + p.vni / 100) / (1 + prev.vni / 100) - 1) * 100;
    prev = p;
    return { month, me, vni, diff: me - vni };
  });
}

/** Thanh ngang quanh mốc 0, có tên và số ở mỗi dòng */
function Bars({ rows, format }: { rows: { key: string; value: number }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[4.5rem_1fr_6rem] items-center gap-2 text-xs">
          <span className="font-mono text-zinc-200">{r.key}</span>
          <span className="h-2.5 rounded-sm bg-white/5">
            <span className="block h-full rounded-r" style={{ width: `${(Math.abs(r.value) / max) * 100}%`, background: r.value >= 0 ? UP : DOWN }} />
          </span>
          <span className={`text-right ${tone(r.value)}`}>{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function ChartsTab({ period }: { period: Period | null }) {
  const { performance, ledger, positions, market } = useJournal();
  const [range, setRange] = useState<string>('all');
  const bounds: Bounds | null = periodBounds(period);
  const from = bounds?.from;
  const to = bounds?.to;
  const inKy = useMemo(() => (from && to ? { from, to } : null), [from, to]);
  const points = useMemo(
    () => (inKy ? slicePoints(performance.points, inKy) : rebase(performance.points, fromDate(range))),
    [performance.points, inKy, range]
  );
  const months = useMemo(() => monthly(inKy ? slicePoints(performance.points, inKy) : performance.points).reverse(), [performance.points, inKy]);
  const events = useMemo(() => realizedEvents(ledger).filter((e) => within(e.date, inKy)), [ledger, inKy]);
  const realized = useMemo(() => realizedByMonth(events), [events]);
  const holdingNow = !inKy || within(today(), inKy);

  const bySymbol = useMemo(() => {
    const map = new Map<string, number>();
    events.forEach((e) => map.set(e.symbol, (map.get(e.symbol) ?? 0) + e.pnl));
    // Lãi tạm tính là tính đến hôm nay nên chỉ cộng khi xem tất cả
    if (!inKy) positions.forEach((p) => map.set(p.symbol, (map.get(p.symbol) ?? 0) + p.unrealized));
    return [...map].map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value);
  }, [events, positions, inKy]);

  const holding = ledger.closed
    .filter((c) => within(c.closeDate!, inKy))
    .map((c) => ({ days: c.holdingDays, ret: +(c.returnPct ?? 0).toFixed(2), symbol: c.symbol }));
  const last = points[points.length - 1];

  if (market.loading) return <Card><Empty>Đang lấy giá để vẽ biểu đồ…</Empty></Card>;

  return (
    <div className="space-y-4">
      {!period && (
        <div className="flex flex-wrap gap-1.5">
          {RANGES.map((r) => (
            <button key={r.id} type="button" onClick={() => setRange(r.id)} aria-pressed={range === r.id} className={`rounded-full border px-3 py-1 text-xs ${range === r.id ? 'border-white/40 bg-white/10 text-white' : 'border-zinc-800 text-zinc-400'}`}>
              {r.label}
            </button>
          ))}
        </div>
      )}

      {!last ? (
        <Card><Empty>Chưa đủ dữ liệu giá trong khoảng này.</Empty></Card>
      ) : (
        <>
          <Card
            title="Bạn so với VN-Index"
            hint={performance.mode === 'account' ? '% trên cả tài khoản, đã loại tiền nộp/rút' : '% trên phần tiền đang nằm trong cổ phiếu'}
            action={
              <div className="flex gap-4 text-xs">
                <span className="flex items-center gap-1.5 text-zinc-300"><i className="h-0.5 w-3" style={{ background: ME }} />Bạn <b className={tone(last.ret)}>{pct(last.ret)}</b></span>
                <span className="flex items-center gap-1.5 text-zinc-300"><i className="h-0.5 w-3" style={{ background: VNI }} />VN-Index <b className={tone(last.vni)}>{pct(last.vni)}</b></span>
              </div>
            }
          >
            {performance.modeNote && <p className="mb-2 text-xs text-amber-300">{performance.modeNote}</p>}
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={points} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="#27272a" vertical={false} />
                <XAxis dataKey="date" tickFormatter={short} tick={axis} minTickGap={40} stroke="#3f3f46" />
                <YAxis tickFormatter={(v) => `${Math.round(v)}%`} tick={axis} stroke="#3f3f46" />
                <ReferenceLine y={0} stroke="#52525b" />
                <Tooltip {...tip} labelFormatter={(d) => dmy(String(d))} formatter={(v, n) => [pct(Number(v), 2), n]} />
                <Line name="Bạn" dataKey="ret" stroke={ME} strokeWidth={2} dot={points.length < 3} isAnimationActive={false} />
                <Line name="VN-Index" dataKey="vni" stroke={VNI} strokeWidth={2} dot={points.length < 3} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Lãi/lỗ lũy kế" hint="Gồm cả phần chưa chốt" action={<b className={`text-sm ${tone(last.pnl)}`}>{money(last.pnl, true)}</b>}>
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={points} margin={{ top: 4, right: 8, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke="#27272a" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={short} tick={axis} minTickGap={40} stroke="#3f3f46" />
                  <YAxis tickFormatter={(v) => money(v)} tick={axis} stroke="#3f3f46" width={64} domain={withZero} />
                  <ReferenceLine y={0} stroke="#52525b" />
                  <Tooltip {...tip} labelFormatter={(d) => dmy(String(d))} formatter={(v) => [money(Number(v), true), 'Lãi/lỗ']} />
                  <Area dataKey="pnl" stroke={ME} fill={ME} fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </Card>
            <Card title="Mức giảm từ đỉnh" hint="Tài khoản đang thấp hơn đỉnh trước đó bao nhiêu" action={<b className="text-sm text-rose-400">{pct(Math.min(0, ...points.map((p) => p.drawdown)))} sâu nhất</b>}>
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={points} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke="#27272a" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={short} tick={axis} minTickGap={40} stroke="#3f3f46" />
                  <YAxis tickFormatter={(v) => `${Math.round(v)}%`} tick={axis} stroke="#3f3f46" />
                  <Tooltip {...tip} labelFormatter={(d) => dmy(String(d))} formatter={(v) => [pct(Number(v), 2), 'Giảm từ đỉnh']} />
                  <Area dataKey="drawdown" stroke={DOWN} fill={DOWN} fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </Card>
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Từng tháng so với VN-Index">
          {months.length === 0 ? <Empty>Chưa có dữ liệu.</Empty> : (
            <div className="max-h-64 overflow-y-auto pr-1 [color-scheme:dark]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#18181b] text-zinc-500">
                  <tr><th className="py-1 text-left font-medium">Tháng</th><th className="py-1 text-right font-medium">Bạn</th><th className="py-1 text-right font-medium">VN-Index</th><th className="py-1 text-right font-medium">Chênh</th></tr>
                </thead>
                <tbody>
                  {months.map((m) => (
                    <tr key={m.month} className="border-t border-white/5">
                      <td className="py-1.5 text-zinc-300">{monthLabel(m.month)}</td>
                      <td className={`py-1.5 text-right ${tone(m.me)}`}>{pct(m.me)}</td>
                      <td className={`py-1.5 text-right ${tone(m.vni)}`}>{pct(m.vni)}</td>
                      <td className={`py-1.5 text-right font-semibold ${tone(m.diff)}`}>{pct(m.diff)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Lãi đã chốt theo tháng" hint="Từ các lần bán và cổ tức tiền">
          {realized.length === 0 ? <Empty>Chưa chốt lần nào.</Empty> : (
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={realized} margin={{ top: 4, right: 8, left: 4, bottom: 0 }}>
                <CartesianGrid stroke="#27272a" vertical={false} />
                <XAxis dataKey="month" tickFormatter={monthLabel} tick={axis} stroke="#3f3f46" />
                <YAxis tickFormatter={(v) => money(v)} tick={axis} stroke="#3f3f46" width={64} domain={withZero} />
                <ReferenceLine y={0} stroke="#52525b" />
                <Tooltip {...tip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} labelFormatter={(m) => `Tháng ${monthLabel(String(m))}`} formatter={(v) => [money(Number(v), true), 'Đã chốt']} />
                <Bar dataKey="pnl" maxBarSize={28} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {realized.map((r) => <Cell key={r.month} fill={r.pnl >= 0 ? UP : DOWN} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card title="Lãi/lỗ theo mã" hint={period ? `Đã chốt trong ${periodLabel(period)}` : 'Đã chốt cộng phần đang giữ'}>
          {bySymbol.length === 0 ? <Empty>Chưa có dữ liệu.</Empty> : <Bars rows={bySymbol} format={(v) => money(v, true)} />}
        </Card>
        {holdingNow && <Card title="Tỷ trọng cổ phiếu đang giữ" hint="Tại thời điểm hiện tại">
          {positions.length === 0 ? <Empty>Không giữ mã nào.</Empty> : (
            <ul className="space-y-1.5">
              {[...positions].sort((a, b) => b.weightPct - a.weightPct).map((p) => (
                <li key={p.symbol} className="grid grid-cols-[4.5rem_1fr_6rem] items-center gap-2 text-xs">
                  <span className="font-mono text-zinc-200">{p.symbol}</span>
                  <span className="h-2.5 rounded-sm bg-white/5"><span className="block h-full rounded-r" style={{ width: `${p.weightPct}%`, background: ME }} /></span>
                  <span className="text-right text-zinc-300">{Math.round(p.weightPct)}% · {money(p.marketValue)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>}
      </div>

      <Card title="Số ngày giữ và kết quả" hint="Mỗi chấm là một vòng đã đóng. Chấm lỗ nằm xa về bên phải = đang gồng lỗ.">
        {holding.length === 0 ? <Empty>Chưa có vòng nào đã đóng.</Empty> : (
          <ResponsiveContainer width="100%" height={240}>
            <ScatterChart margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
              <CartesianGrid stroke="#27272a" />
              <XAxis type="number" dataKey="days" name="Số ngày" tick={axis} stroke="#3f3f46" unit=" ng" />
              <YAxis type="number" dataKey="ret" name="Lãi/lỗ" tick={axis} stroke="#3f3f46" unit="%" domain={withZero} />
              <ReferenceLine y={0} stroke="#52525b" />
              <Tooltip
                content={({ active, payload }) => {
                  const d = payload?.[0]?.payload as (typeof holding)[number] | undefined;
                  return active && d ? (
                    <div className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200">
                      <b className="font-mono">{d.symbol}</b> · {d.days} ngày · <span className={tone(d.ret)}>{pct(d.ret)}</span>
                    </div>
                  ) : null;
                }}
              />
              <Scatter data={holding} isAnimationActive={false}>
                {holding.map((h, i) => <Cell key={i} fill={h.ret >= 0 ? UP : DOWN} stroke="#18181b" strokeWidth={2} />)}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        )}
      </Card>
    </div>
  );
}
