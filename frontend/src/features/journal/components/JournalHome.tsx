'use client';

/** Trang chính của nhật ký: số tổng quan và bốn thẻ Hôm nay / Biểu đồ / Lịch sử / Bài học. */
import React, { useState } from 'react';
import { DownloadSimple, Plus, Wallet } from '@phosphor-icons/react';
import { realizedEvents, tradeStats } from '../utils/stats';
import { periodBounds, periodLabel, periodOptions, slicePoints, within, type Period } from '../utils/period';
import { buildLedger, sortTrades } from '../utils/ledger';
import type { Trade } from '../types';
import { ChartsTab } from './ChartsTab';
import { CycleCard } from './CycleCard';
import { useJournal } from './JournalProvider';
import { LessonsTab } from './LessonsTab';
import { PositionList } from './PositionList';
import { SIDE_TEXT } from './TradeForm';
import { btnGhost, btnPrimary, Card, Empty, money, pct, Stat, today, tone } from './ui';

const TABS = [
  { id: 'today', label: 'Hôm nay' },
  { id: 'charts', label: 'Biểu đồ' },
  { id: 'history', label: 'Lịch sử' },
  { id: 'lessons', label: 'Bài học' },
] as const;

/** Chọn Tất cả / năm / quý, áp dụng cho số tổng quan, Biểu đồ, Lịch sử, Bài học và CSV */
function PeriodPicker({ options, value, onChange }: { options: { year: number; quarters: number[] }[]; value: Period | null; onChange: (p: Period | null) => void }) {
  const chip = (label: string, active: boolean, next: Period | null) => (
    <button key={label} type="button" onClick={() => onChange(next)} aria-pressed={active} className={`rounded-full border px-3 py-1 text-xs ${active ? 'border-emerald-400/60 bg-emerald-500/15 text-white' : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'}`}>
      {label}
    </button>
  );
  const quarters = options.find((o) => o.year === value?.year)?.quarters ?? [];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex flex-wrap gap-1.5">
        {chip('Tất cả', !value, null)}
        {options.map((o) => chip(`Năm ${o.year}`, value?.year === o.year, { year: o.year, quarter: null }))}
      </div>
      {value && (
        <div className="flex flex-wrap gap-1.5">
          {chip('Cả năm', value.quarter === null, { year: value.year, quarter: null })}
          {quarters.map((q) => chip(`Quý ${q}`, value.quarter === q, { year: value.year, quarter: q }))}
        </div>
      )}
    </div>
  );
}

function exportCsv(trades: Trade[], name: string) {
  // Ô bắt đầu bằng = + - @ sẽ bị Excel hiểu là công thức
  const cell = (v: unknown) => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const head = ['Ngày', 'Mã', 'Loại', 'Khối lượng', 'Giá (nghìn)', 'Phí', 'Thuế', 'Kiểu vào lệnh', 'Tâm lý', 'Cắt lỗ', 'Mục tiêu', 'Lý do', 'Bài học', 'Lỗi', 'Đúng kế hoạch'];
  const rows = sortTrades(trades).map((t) => [
    t.tradeDate, t.symbol, SIDE_TEXT[t.side], t.quantity, t.price, t.fee, t.tax, t.setup, t.emotion, t.stopLoss, t.target, t.reason, t.lesson, t.mistakes.join('; '),
    t.followedPlan === null ? '' : t.followedPlan ? 'Có' : 'Không',
  ]);
  const csv = '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `nhat-ky-giao-dich-${name}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function JournalHome() {
  const { trades, ledger, positions, performance, market, openTrade, openCash } = useJournal();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('today');

  const [period, setPeriod] = useState<Period | null>(null);
  const bounds = periodBounds(period);
  const now = today();
  const firstDate = trades.reduce<string | null>((min, t) => (!min || t.tradeDate < min ? t.tradeDate : min), null);
  const options = periodOptions(firstDate, now);

  const periodTrades = trades.filter((t) => within(t.tradeDate, bounds));
  const realized = realizedEvents(ledger).filter((e) => within(e.date, bounds)).reduce((s, e) => s + e.pnl, 0);
  const unrealized = positions.reduce((s, p) => s + p.unrealized, 0);
  const stats = tradeStats(ledger.closed.filter((c) => within(c.closeDate!, bounds)));
  const points = slicePoints(performance.points, bounds);
  const last = points[points.length - 1];
  // Kỳ đã qua thì "đang giữ" là số tại cuối kỳ, không phải hôm nay
  const past = bounds !== null && bounds.to < now;
  const heldCount = past ? buildLedger(trades.filter((t) => t.tradeDate <= bounds.to), bounds.to).open.length : positions.length;
  const marketValue = past ? (last?.marketValue ?? 0) : positions.reduce((s, p) => s + p.marketValue, 0);
  const totalPnl = period ? (last?.pnl ?? 0) : realized + unrealized;
  const history = [...ledger.open, ...ledger.closed].filter((c) => !bounds || (c.openDate <= bounds.to && (c.closeDate ?? now) >= bounds.from));
  const needAction = positions.filter((p) => p.signal.level === 'ACT').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">Nhật ký giao dịch</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => openTrade()}><Plus size={15} weight="bold" /> Ghi giao dịch</button>
          <button type="button" className={btnGhost} onClick={openCash}><Wallet size={15} /> Vốn nộp/rút</button>
          <button type="button" className={btnGhost} onClick={() => exportCsv(periodTrades, period ? periodLabel(period).replace(/[ /]/g, '-') : today())} disabled={!periodTrades.length} aria-label="Xuất CSV"><DownloadSimple size={15} /> CSV</button>
        </div>
      </div>

      {ledger.issues.length > 0 && (
        <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          {ledger.issues.length} lệnh chưa khớp: {ledger.issues[0].symbol} — {ledger.issues[0].message}.
        </p>
      )}

      {trades.length === 0 ? (
        <Card>
          <div className="py-10 text-center">
            <p className="text-sm font-semibold text-white">Chưa có giao dịch nào</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
              Ghi lệnh mua đầu tiên: mã, giá, khối lượng, giá cắt lỗ và lý do mua. Muốn tính % trên cả tài khoản thì ghi thêm số vốn đã nộp.
            </p>
            <button type="button" className={`${btnPrimary} mt-4`} onClick={() => openTrade()}><Plus size={15} weight="bold" /> Ghi lệnh đầu tiên</button>
          </div>
        </Card>
      ) : (
        <>
          <PeriodPicker options={options} value={period} onChange={setPeriod} />

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label={period ? `Lãi/lỗ ${periodLabel(period)}` : 'Tổng lãi/lỗ'}
              value={market.loading ? '…' : money(totalPnl, true)}
              valueCls={tone(totalPnl)}
              sub={period ? `đã chốt trong kỳ ${money(realized, true)}` : `đã chốt ${money(realized, true)} · tạm tính ${money(unrealized, true)}`}
            />
            <Stat
              label="Tỷ suất của bạn"
              value={market.loading || !last ? '…' : pct(last.ret)}
              valueCls={tone(last?.ret ?? 0)}
              sub={last ? `VN-Index ${pct(last.vni)} · chênh ${pct(last.ret - last.vni)}` : undefined}
            />
            <Stat label={past ? 'Cổ phiếu cuối kỳ' : 'Cổ phiếu đang giữ'} value={market.loading ? '…' : money(marketValue)} sub={`${heldCount} mã${performance.mode === 'account' && last ? ` · tiền mặt ${money(last.cash)}` : ''}`} />
            <Stat
              label="Tỷ lệ thắng"
              value={stats.count ? `${Math.round(stats.winRate)}%` : '—'}
              sub={stats.count ? `${stats.wins}/${stats.count} vòng · lãi TB ${stats.wins ? pct(stats.avgWinPct) : '—'}, lỗ TB ${stats.wins < stats.count ? pct(stats.avgLossPct) : '—'}` : 'chưa đóng vòng nào'}
            />
          </div>

          <div className="flex gap-1 overflow-x-auto border-b border-white/10" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm ${tab === t.id ? 'border-emerald-400 font-semibold text-white' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}
              >
                {t.label}
                {t.id === 'today' && needAction > 0 && <span className="ml-1.5 rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{needAction}</span>}
              </button>
            ))}
          </div>

          {tab === 'today' && (
            positions.length === 0 ? (
              <Card><Empty>Không giữ cổ phiếu nào.</Empty></Card>
            ) : (
              <>
                <PositionList />
                <p className="text-[11px] text-zinc-500">
                  Nhận định chạy theo quy tắc (cắt lỗ và mục tiêu bạn đặt, xu hướng ngày, ngành, thị trường), cập nhật theo giá trong phiên. Không phải lời khuyên đầu tư.
                </p>
              </>
            )
          )}
          {tab === 'charts' && <ChartsTab period={period} />}
          {tab === 'history' && (
            <div className="space-y-2">
              {period && history.length > 0 && <p className="text-[11px] text-zinc-500">Các vòng có hoạt động trong {periodLabel(period)}. Số trên mỗi vòng tính cho cả vòng.</p>}
              {history.length === 0 ? <Card><Empty>Không có giao dịch trong kỳ này.</Empty></Card> : history.map((c) => <CycleCard key={c.id} cycle={c} />)}
            </div>
          )}
          {tab === 'lessons' && <LessonsTab period={period} />}
        </>
      )}
    </div>
  );
}
