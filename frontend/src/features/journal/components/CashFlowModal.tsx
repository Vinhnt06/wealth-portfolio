'use client';

/** Ghi tiền nộp vào / rút ra — cần để tính % trên cả tài khoản. */
import React, { useState } from 'react';
import { addCashFlow, deleteCashFlow } from '../data/journalRepo';
import type { CashFlow } from '../types';
import { btnPrimary, dmy, Empty, Field, inputCls, Modal, money, parseNum, today, tone, vnd } from './ui';

export function CashFlowModal({ flows, onClose, onChanged }: { flows: CashFlow[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const [kind, setKind] = useState<1 | -1>(1);
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const value = Math.round(parseNum(amount) ?? 0);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await job();
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <Modal title="Vốn nộp / rút" onClose={onClose}>
      <p className="mb-3 text-xs text-zinc-400">Ghi đủ các lần nộp tiền thì % lãi lỗ được tính trên cả tài khoản (gồm tiền mặt). Chưa ghi thì tính trên phần đã mua cổ phiếu.</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (value <= 0) return setError('Nhập số tiền.');
          if (date > today()) return setError('Ngày không được ở tương lai.');
          run(async () => {
            await addCashFlow({ date, amount: value * kind, note: note.trim() });
            setAmount('');
            setNote('');
          });
        }}
      >
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-900 p-1 text-sm">
          {([1, -1] as const).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-md py-1.5 ${kind === k ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}>
              {k === 1 ? 'Nộp vào' : 'Rút ra'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ngày">
            <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Số tiền (đồng)" hint={value > 0 ? vnd(value) : undefined}>
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="100.000.000" className={inputCls} />
          </Field>
        </div>
        <Field label="Ghi chú">
          <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
        </Field>
        {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>Ghi</button>
      </form>

      <div className="mt-4 divide-y divide-zinc-800 border-t border-zinc-800">
        {flows.length === 0 && <Empty>Chưa có lần nộp/rút nào.</Empty>}
        {[...flows].reverse().map((f) => (
          <div key={f.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="text-zinc-400">{dmy(f.date)} {f.note && `· ${f.note}`}</span>
            <span className="flex items-center gap-3">
              <span className={tone(f.amount)}>{money(f.amount, true)}</span>
              <button
                type="button"
                className={`text-xs ${confirmId === f.id ? 'font-semibold text-rose-400' : 'text-zinc-500 hover:text-rose-400'}`}
                onClick={() => (confirmId === f.id ? run(() => deleteCashFlow(f.id)) : setConfirmId(f.id))}
              >
                {confirmId === f.id ? 'Bấm lần nữa để xoá' : 'Xoá'}
              </button>
            </span>
          </div>
        ))}
      </div>
    </Modal>
  );
}
