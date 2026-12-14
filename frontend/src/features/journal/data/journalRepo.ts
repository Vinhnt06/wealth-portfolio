/**
 * Đọc/ghi nhật ký trên Supabase, gọi thẳng từ trình duyệt bằng khoá công khai.
 * Không có đăng nhập: xem supabase/migrations/20261214130000_open_trading_journal.sql.
 */
import { supabase } from '../../../lib/supabase';
import type { CashFlow, SymbolPlan, Trade, TradeInput } from '../types';

export class JournalError extends Error {
  /** Chưa chạy file SQL tạo bảng */
  missingTables: boolean;
  constructor(message: string, code?: string) {
    super(message);
    this.missingTables = code === 'PGRST205' || code === '42P01';
  }
}

type DbError = { message: string; code?: string } | null;
const check = (error: DbError) => {
  if (error) throw new JournalError(error.message, error.code);
};

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

interface TradeRow {
  id: string; symbol: string; side: Trade['side']; trade_date: string; quantity: number; price: number; fee: number; tax: number;
  reason: string; setup: string; emotion: string; stop_loss: number | null; target: number | null; lesson: string;
  mistakes: string[] | null; followed_plan: boolean | null; created_at: string;
}

const fromRow = (r: TradeRow): Trade => ({
  id: r.id, symbol: r.symbol, side: r.side, tradeDate: r.trade_date,
  quantity: Number(r.quantity), price: Number(r.price), fee: Number(r.fee), tax: Number(r.tax),
  reason: r.reason, setup: r.setup, emotion: r.emotion, stopLoss: num(r.stop_loss), target: num(r.target),
  lesson: r.lesson, mistakes: r.mistakes ?? [], followedPlan: r.followed_plan, createdAt: r.created_at,
});

const toRow = (t: TradeInput) => ({
  symbol: t.symbol, side: t.side, trade_date: t.tradeDate, quantity: t.quantity, price: t.price, fee: t.fee, tax: t.tax,
  reason: t.reason, setup: t.setup, emotion: t.emotion, stop_loss: t.stopLoss, target: t.target,
  lesson: t.lesson, mistakes: t.mistakes, followed_plan: t.followedPlan,
});

/** Supabase trả tối đa 1000 dòng mỗi lần */
async function readAll<T>(table: string, order: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order(order).order('created_at').range(from, from + 999);
    check(error);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

export async function loadJournal(): Promise<{ trades: Trade[]; flows: CashFlow[]; plans: SymbolPlan[] }> {
  const [trades, flows, plans] = await Promise.all([
    readAll<TradeRow>('journal_trades', 'trade_date'),
    readAll<{ id: string; flow_date: string; amount: number; note: string }>('journal_cashflows', 'flow_date'),
    supabase.from('journal_plans').select('symbol, stop_loss, target, note'),
  ]);
  check(plans.error);
  return {
    trades: trades.map(fromRow),
    flows: flows.map((f) => ({ id: f.id, date: f.flow_date, amount: Number(f.amount), note: f.note })),
    plans: (plans.data ?? []).map((p) => ({ symbol: p.symbol, stopLoss: num(p.stop_loss), target: num(p.target), note: p.note })),
  };
}

export async function saveTrade(input: TradeInput, id?: string) {
  const { error } = id
    ? await supabase.from('journal_trades').update({ ...toRow(input), updated_at: new Date().toISOString() }).eq('id', id)
    : await supabase.from('journal_trades').insert(toRow(input));
  check(error);
}

/** Ghi mức cắt lỗ / mục tiêu đầu tiên lên lệnh mua, để sau khi bán còn tính được R */
export async function setTradeLevels(id: string, levels: { stopLoss?: number; target?: number }) {
  const patch = {
    ...(levels.stopLoss ? { stop_loss: levels.stopLoss } : {}),
    ...(levels.target ? { target: levels.target } : {}),
  };
  if (Object.keys(patch).length) check((await supabase.from('journal_trades').update(patch).eq('id', id)).error);
}

export async function deleteTrade(id: string) {
  check((await supabase.from('journal_trades').delete().eq('id', id)).error);
}

export async function addCashFlow(f: Omit<CashFlow, 'id'>) {
  check((await supabase.from('journal_cashflows').insert({ flow_date: f.date, amount: f.amount, note: f.note })).error);
}

export async function deleteCashFlow(id: string) {
  check((await supabase.from('journal_cashflows').delete().eq('id', id)).error);
}

export async function savePlan(p: SymbolPlan) {
  const { error } = await supabase
    .from('journal_plans')
    .upsert({ symbol: p.symbol, stop_loss: p.stopLoss, target: p.target, note: p.note, updated_at: new Date().toISOString() }, { onConflict: 'user_id,symbol' });
  check(error);
}
