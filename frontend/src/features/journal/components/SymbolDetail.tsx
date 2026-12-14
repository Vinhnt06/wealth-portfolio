'use client';

/** Hồ sơ một mã trong nhật ký: thông tin, vị thế, nhận định hôm nay, kế hoạch, biểu đồ và toàn bộ lịch sử. */
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Plus } from '@phosphor-icons/react';
import { useMarketStore } from '../../market/store/marketStore';
import { SECTOR_TONE_TEXT } from '../../market/i18n/decision';
import { MARKET_STATE_TEXT } from '../../market/utils/marketState';
import { savePlan } from '../data/journalRepo';
import type { Position } from '../utils/positions';
import type { SymbolPlan } from '../types';
import { CycleCard } from './CycleCard';
import { useJournal } from './JournalProvider';
import { PriceChart, type Level } from './PriceChart';
import { SignalBox } from './PositionList';
import { btnGhost, btnPrimary, Card, Empty, Field, inputCls, money, parseNum, pct, price, qty, Stat, tone } from './ui';

function PlanEditor({ position, plan }: { position: Position; plan: SymbolPlan | undefined }) {
  const { reload } = useJournal();
  const text = (v: number | null) => (v ? String(v).replace('.', ',') : '');
  const [stop, setStop] = useState(text(position.stopLoss));
  const [target, setTarget] = useState(text(position.target));
  const [note, setNote] = useState(plan?.note ?? '');
  const [state, setState] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const sl = parseNum(stop);
    const tp = parseNum(target);
    if ((stop.trim() && (!sl || sl <= 0)) || (target.trim() && (!tp || tp <= 0))) return setState('Giá không hợp lệ.');
    setState('Đang lưu…');
    try {
      await savePlan({ symbol: position.symbol, stopLoss: sl, target: tp, note: note.trim() });
      await reload();
      setState('Đã lưu');
    } catch (err) {
      setState((err as Error).message);
    }
  };

  return (
    <Card title="Kế hoạch đang áp dụng" hint="Nhận định hằng ngày dựa trên các mức này">
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cắt lỗ" hint={parseNum(stop) ? `${pct((parseNum(stop)! / position.cycle.avgCost - 1) * 100)} so với vốn` : undefined}>
            <input inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Mục tiêu" hint={parseNum(target) ? `${pct((parseNum(target)! / position.cycle.avgCost - 1) * 100)} so với vốn` : undefined}>
            <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <Field label="Luận điểm / điều cần theo dõi">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={inputCls} />
        </Field>
        <div className="flex items-center gap-3">
          <button type="submit" className={btnPrimary}>Lưu kế hoạch</button>
          <span role="status" className="text-xs text-zinc-400">{state}</span>
        </div>
      </form>
    </Card>
  );
}

export function SymbolDetail({ symbol }: { symbol: string }) {
  const router = useRouter();
  const setSelectedSymbol = useMarketStore((s) => s.setSelectedSymbol);
  const { ledger, positions, market, trades, plans, openTrade } = useJournal();
  const cycles = useMemo(() => ledger.cycles.filter((c) => c.symbol === symbol).reverse(), [ledger, symbol]);
  const own = useMemo(() => trades.filter((t) => t.symbol === symbol), [trades, symbol]);
  const position = positions.find((p) => p.symbol === symbol);
  const meta = market.meta[symbol];
  const candles = market.prices[symbol];
  const levels = useMemo<Level[]>(() => {
    if (!position) return [];
    const out: Level[] = [{ title: 'Giá vốn', value: position.cycle.avgCost, color: '#e4e4e7' }];
    if (position.stopLoss) out.push({ title: 'Cắt lỗ', value: position.stopLoss, color: '#f43f5e' });
    if (position.target) out.push({ title: 'Mục tiêu', value: position.target, color: '#10b981' });
    return out;
  }, [position]);

  const realized = cycles.reduce((s, c) => s + c.realized, 0);
  const closed = cycles.filter((c) => c.closeDate);

  return (
    <div className="space-y-4">
      <Link href="/journal" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"><ArrowLeft size={14} /> Nhật ký</Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-bold text-white">{symbol}</h1>
          <p className="text-xs text-zinc-400">
            {[meta?.name, meta?.exchange].filter(Boolean).join(' · ')}
          </p>
          <p className="text-xs text-zinc-500">
            {meta?.sector && `${meta.sector}${meta.tone && meta.rank ? ` · ${SECTOR_TONE_TEXT[meta.tone].vi} (hạng ${meta.rank}/${meta.total})` : ''}`}
            {market.market && ` · Thị trường: ${MARKET_STATE_TEXT[market.market].vi}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={() => { setSelectedSymbol(symbol); router.push('/market'); }}>Phân tích đầy đủ</button>
          <button type="button" className={btnPrimary} onClick={() => openTrade({ symbol })}><Plus size={15} weight="bold" /> Ghi lệnh {symbol}</button>
        </div>
      </div>

      {cycles.length === 0 ? (
        <Card><Empty>Chưa có lệnh nào cho {symbol}.</Empty></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Đang giữ" value={position ? qty(position.cycle.qtyOpen) : '0'} sub={position ? `vốn ${price(position.cycle.avgCost)} · giá ${position.hasPrice ? price(position.price) : '—'}` : 'đã bán hết'} />
            <Stat label="Lãi/lỗ tạm tính" value={position ? money(position.unrealized, true) : '—'} valueCls={tone(position?.unrealized ?? 0)} sub={position ? pct(position.unrealizedPct) : undefined} />
            <Stat label="Lãi/lỗ đã chốt" value={money(realized, true)} valueCls={tone(realized)} />
            <Stat label="Vòng đã đóng" value={String(closed.length)} sub={closed.length ? `thắng ${closed.filter((c) => c.realized > 0).length}/${closed.length}` : undefined} />
          </div>

          {position && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Nhận định hôm nay" hint="Tín hiệu theo quy tắc trên dữ liệu và kế hoạch của bạn, không phải lời khuyên đầu tư">
                <SignalBox p={position} />
              </Card>
              <PlanEditor key={`${symbol}-${position.stopLoss}-${position.target}`} position={position} plan={plans.find((p) => p.symbol === symbol)} />
            </div>
          )}

          <Card title="Điểm mua bán trên biểu đồ">
            {candles?.length ? <PriceChart candles={candles} trades={own} levels={levels} /> : <Empty>{market.loading ? 'Đang lấy giá…' : 'Không có dữ liệu giá.'}</Empty>}
          </Card>

          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-zinc-100">Lịch sử giao dịch</h2>
            {cycles.map((c) => <CycleCard key={c.id} cycle={c} linkSymbol={false} />)}
          </div>
        </>
      )}
    </div>
  );
}
