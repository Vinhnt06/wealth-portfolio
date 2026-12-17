'use client';

/** Tải nhật ký + giá, và cửa sổ ghi lệnh dùng chung cho mọi trang nhật ký. */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { JournalError, loadJournal } from '../data/journalRepo';
import { useMarketData, type MarketData } from '../hooks/useMarketData';
import { buildLedger, type Ledger } from '../utils/ledger';
import { buildPerformance, type Performance } from '../utils/performance';
import { DEFAULT_TARGET_RR } from '../utils/rr';
import { buildPositions, type Position } from '../utils/positions';
import type { CashFlow, StopMove, SymbolPlan, Trade } from '../types';
import { SELL_TAX } from '../utils/stopMove';
import { CashFlowModal } from './CashFlowModal';
import { TradeForm, type FormPreset } from './TradeForm';
import { btnPrimary, today } from './ui';

interface JournalValue {
  trades: Trade[];
  flows: CashFlow[];
  plans: SymbolPlan[];
  /** Lịch sử dời cắt lỗ */
  moves: StopMove[];
  /** Phí bán + thuế bán, tỷ lệ trên giá trị bán */
  sellRate: number;
  ledger: Ledger;
  market: MarketData;
  positions: Position[];
  performance: Performance;
  reload: () => Promise<void>;
  openTrade: (preset?: FormPreset) => void;
  /** R:R tối thiểu muốn đạt, nhớ trên trình duyệt */
  targetRR: number;
  setTargetRR: (v: number) => void;
  openCash: () => void;
}

const Ctx = createContext<JournalValue | null>(null);

export function useJournal() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useJournal phải nằm trong JournalProvider');
  return v;
}

type Data = { trades: Trade[]; flows: CashFlow[]; plans: SymbolPlan[]; moves: StopMove[] };

export function JournalProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<JournalError | null>(null);
  const [form, setForm] = useState<FormPreset | null>(null);
  const [cashOpen, setCashOpen] = useState(false);
  const [feeRate, setFeeRate] = useState(0.0015);
  const [targetRR, setRR] = useState(DEFAULT_TARGET_RR);

  useEffect(() => {
    const saved = Number(localStorage.getItem('yourfin-journal-rr'));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- đọc lựa chọn đã lưu trên trình duyệt
    if (saved >= 0.5 && saved <= 10) setRR(saved);
    const fee = Number(localStorage.getItem('yourfin-journal-fee'));
    if (fee > 0 && fee < 0.02) setFeeRate(fee);
  }, []);
  const setTargetRR = useCallback((v: number) => {
    setRR(v);
    localStorage.setItem('yourfin-journal-rr', String(v));
  }, []);

  const reload = useCallback(async () => {
    try {
      setData(await loadJournal());
      setError(null);
    } catch (e) {
      setError(e instanceof JournalError ? e : new JournalError((e as Error).message));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu khi mở trang
    reload();
  }, [reload]);

  const trades = useMemo(() => data?.trades ?? [], [data]);
  const flows = useMemo(() => data?.flows ?? [], [data]);
  const plans = useMemo(() => data?.plans ?? [], [data]);
  const moves = useMemo(() => data?.moves ?? [], [data]);

  const symbols = useMemo(() => [...new Set(trades.map((t) => t.symbol))], [trades]);
  const firstDate = useMemo(() => [...trades.map((t) => t.tradeDate), ...flows.map((f) => f.date)].sort()[0] ?? null, [trades, flows]);
  const market = useMarketData(symbols, firstDate);
  const ledger = useMemo(() => buildLedger(trades, today()), [trades]);
  const positions = useMemo(() => buildPositions(ledger.open, market, plans, moves, targetRR), [ledger, market, plans, moves, targetRR]);
  const performance = useMemo(() => buildPerformance(trades, flows, market.prices, market.vni), [trades, flows, market.prices, market.vni]);

  const openTrade = useCallback((preset: FormPreset = {}) => {
    // Phí môi giới lần trước dùng, nhớ trên trình duyệt này
    const saved = Number(localStorage.getItem('yourfin-journal-fee'));
    if (saved > 0 && saved < 0.02) setFeeRate(saved);
    setForm(preset);
  }, []);
  const openCash = useCallback(() => setCashOpen(true), []);
  const closeForm = useCallback(() => setForm(null), []);
  const closeCash = useCallback(() => setCashOpen(false), []);

  if (error && !data) {
    return (
      <div className="mx-auto mt-8 max-w-lg rounded-2xl border border-amber-500/30 bg-[#18181b] p-6 text-sm">
        {error.missingTables ? (
          <>
            <h1 className="font-semibold text-white">Còn một bước: tạo bảng trên Supabase</h1>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-zinc-300">
              <li>Mở Supabase → project của app → <b>SQL Editor</b> → New query.</li>
              <li>Dán toàn bộ nội dung file <code className="text-emerald-300">supabase/migrations/20261214_create_trading_journal.sql</code>.</li>
              <li>Bấm <b>Run</b>, rồi quay lại đây bấm Thử lại.</li>
            </ol>
          </>
        ) : (
          <>
            <h1 className="font-semibold text-white">Chưa tải được nhật ký</h1>
            <p className="mt-2 text-zinc-400">{error.message}</p>
          </>
        )}
        <div className="mt-4 flex gap-2">
          <button type="button" className={btnPrimary} onClick={reload}>Thử lại</button>
        </div>
      </div>
    );
  }
  if (!data) return <p className="py-16 text-center text-sm text-zinc-500">Đang tải nhật ký…</p>;

  const value: JournalValue = {
    trades, flows, plans, moves, sellRate: feeRate + SELL_TAX, ledger, market, positions, performance, reload, openTrade, openCash, targetRR, setTargetRR,
  };

  return (
    <Ctx.Provider value={value}>
      {error && <p role="alert" className="mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">Chưa tải lại được: {error.message}</p>}
      {children}
      {form && (
        <TradeForm
          preset={form}
          trades={trades}
          plans={plans}
          feeRate={feeRate}
          targetRR={targetRR}
          closed={ledger.closed}
          onClose={closeForm}
          onSaved={reload}
        />
      )}
      {cashOpen && <CashFlowModal flows={flows} onClose={closeCash} onChanged={reload} />}
    </Ctx.Provider>
  );
}
