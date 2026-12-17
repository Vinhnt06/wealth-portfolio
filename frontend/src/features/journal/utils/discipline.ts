/** Chấm kỷ luật theo quy tắc cố định — module thuần. Mỗi quy tắc chỉ chấm khi có đủ dữ liệu. */
import { sortTrades, type Cycle } from './ledger';
import { plannedRR } from './rr';
import type { StopMove } from '../types';

export type RuleKey = 'stop' | 'rr' | 'cut' | 'loosen' | 'average' | 'plan';

export const RULES: Record<RuleKey, { label: string; broken: string }> = {
  stop: { label: 'Đặt cắt lỗ khi mua', broken: 'mua mà không đặt cắt lỗ' },
  rr: { label: 'R:R đạt mức muốn', broken: 'R:R thấp hơn mức muốn' },
  cut: { label: 'Cắt lỗ đúng điểm', broken: 'thủng cắt lỗ mà không bán kịp' },
  loosen: { label: 'Không nới cắt lỗ', broken: 'đã dời cắt lỗ xuống' },
  average: { label: 'Không mua thêm khi đang lỗ', broken: 'bình quân giá xuống' },
  plan: { label: 'Bán theo kế hoạch', broken: 'bán không đúng kế hoạch' },
};

export type Checks = Partial<Record<RuleKey, boolean>>;

/** Mua thêm thấp hơn giá mua bình quân đang giữ quá 1% */
function averagedDown(c: Cycle): boolean {
  let qty = 0;
  let value = 0;
  for (const t of sortTrades(c.trades)) {
    if (t.side === 'BUY') {
      if (qty > 0 && t.price < (value / qty) * 0.99) return true;
      qty += t.quantity;
      value += t.quantity * t.price;
    } else if (t.side === 'DIV_STOCK') qty += t.quantity;
    else if (t.side === 'SELL' && qty > 0) {
      const left = Math.max(0, qty - t.quantity);
      value *= left / qty;
      qty = left;
    }
  }
  return false;
}

/** `now`: giá và cắt lỗ hiện tại, chỉ có với vị thế đang giữ. `moves`: các lần dời cắt lỗ của vòng này */
export function checkCycle(c: Cycle, targetRR: number, now?: { price: number; stopLoss: number | null }, moves: StopMove[] = []): Checks {
  const out: Checks = { stop: c.initialStop !== null || !!now?.stopLoss, average: !averagedDown(c) };
  const rr = plannedRR(c);
  if (rr !== null) out.rr = rr >= targetRR - 0.05;

  // Cổ tức làm giá điều chỉnh xuống nên dời cắt lỗ theo là đúng
  const hasDividend = c.trades.some((t) => t.side === 'DIV_CASH' || t.side === 'DIV_STOCK');
  const movedDown = moves.some((m) => m.fromStop !== null && m.toStop < m.fromStop - 0.001);
  if (!hasDividend && moves.length) out.loosen = !movedDown;

  if (now) {
    if (now.stopLoss) out.cut = now.price > now.stopLoss;
    if (c.initialStop !== null && !hasDividend)
      out.loosen = !movedDown && now.stopLoss !== null && now.stopLoss >= c.initialStop - 0.001;
  } else if (c.rMultiple !== null && c.rMultiple < 0) out.cut = c.rMultiple >= -1.15;

  const answered = c.trades.filter((t) => t.side === 'SELL' && t.followedPlan !== null);
  if (answered.length) out.plan = answered.every((t) => t.followedPlan);
  return out;
}

export const brokenRules = (checks: Checks) => (Object.keys(checks) as RuleKey[]).filter((k) => checks[k] === false);

export function disciplineSummary(items: { symbol: string; checks: Checks }[]) {
  const rules = (Object.keys(RULES) as RuleKey[]).map((key) => {
    const done = items.filter((i) => i.checks[key] !== undefined);
    return { key, total: done.length, passed: done.filter((i) => i.checks[key]).length };
  });
  const total = rules.reduce((s, r) => s + r.total, 0);
  const passed = rules.reduce((s, r) => s + r.passed, 0);
  return { rules, score: total ? (passed / total) * 100 : null };
}
