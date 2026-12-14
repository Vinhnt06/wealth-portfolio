/**
 * Hiệu suất theo ngày và so với VN-Index — module thuần.
 *
 * Tỷ suất tính theo phương pháp nối ngày (time-weighted): nộp/rút tiền hay mua thêm không làm % đẹp lên hay xấu đi.
 *  - Có ghi nộp/rút vốn (và tiền không âm): tính trên CẢ TÀI KHOẢN (tiền mặt + cổ phiếu).
 *  - Chưa ghi: tính trên phần tiền đang nằm trong cổ phiếu.
 *
 * Giá lịch sử của nguồn nến đã điều chỉnh cổ tức. Nếu giá bạn mua nằm ngoài biên độ ngày đó, hệ số điều chỉnh
 * được suy ra từ chính lệnh của bạn để định giá đúng, và được đặt lại khi qua ngày hưởng quyền bạn đã ghi.
 */
import type { CashFlow, Trade } from '../types';
import { sortTrades, tradeValue } from './ledger';

export interface Bar {
  date: string;
  close: number;
  high: number;
  low: number;
}

export interface DayPoint {
  date: string;
  /** Giá trị cổ phiếu đang giữ, đồng */
  marketValue: number;
  /** Tiền mặt, đồng (chỉ có nghĩa ở chế độ tài khoản) */
  cash: number;
  /** Lãi/lỗ lũy kế gồm cả chưa chốt, đồng */
  pnl: number;
  /** Tỷ suất lũy kế, % */
  ret: number;
  /** VN-Index lũy kế cùng kỳ, % */
  vni: number;
  /** Mức giảm từ đỉnh của đường tỷ suất, % (≤ 0) */
  drawdown: number;
}

export interface Performance {
  points: DayPoint[];
  mode: 'account' | 'holdings';
  /** Lý do không tính được theo cả tài khoản dù đã ghi vốn */
  modeNote: string | null;
  /** Mã thiếu dữ liệu giá ở một số ngày (định giá theo giá khớp gần nhất) */
  missingPrices: string[];
}

/** Hệ số (giá khớp thật / giá trên nguồn) theo từng mốc ngày của một mã */
function adjustmentSteps(trades: Trade[], bars: Bar[]): { date: string; k: number }[] {
  const byDate = new Map(bars.map((b) => [b.date, b]));
  const steps: { date: string; k: number }[] = [];
  for (const t of trades) {
    if (t.side === 'DIV_CASH' || t.side === 'DIV_STOCK') {
      steps.push({ date: t.tradeDate, k: 1 });
      continue;
    }
    const b = byDate.get(t.tradeDate);
    if (!b) continue;
    const outside = t.price > b.high * 1.015 || t.price < b.low * 0.985;
    steps.push({ date: t.tradeDate, k: outside && b.close > 0 ? t.price / b.close : 1 });
  }
  return steps;
}

export function buildPerformance(
  trades: Trade[],
  flows: CashFlow[],
  prices: Record<string, Bar[]>,
  vni: Bar[]
): Performance {
  const empty: Performance = { points: [], mode: 'holdings', modeNote: null, missingPrices: [] };
  const sorted = sortTrades(trades);
  if (sorted.length === 0 || vni.length < 2) return empty;

  const useAccount = flows.length > 0;
  const firstDate = useAccount
    ? [sorted[0].tradeDate, ...flows.map((f) => f.date)].sort()[0]
    : sorted[0].tradeDate;

  let start = vni.findIndex((b) => b.date >= firstDate);
  if (start < 0) start = vni.length - 1;
  // Mốc 0% là giá đóng cửa VN-Index phiên liền trước ngày đầu tiên
  const base = vni[Math.max(0, start - 1)].close;
  const days = vni.slice(start);

  const symbols = [...new Set(sorted.map((t) => t.symbol))];
  const barMaps = new Map(symbols.map((s) => [s, new Map((prices[s] ?? []).map((b) => [b.date, b]))]));
  const steps = new Map(symbols.map((s) => [s, adjustmentSteps(sorted.filter((t) => t.symbol === s), prices[s] ?? [])]));
  const stepIdx = new Map(symbols.map((s) => [s, 0]));
  const factor = new Map(symbols.map((s) => [s, 1]));
  const lastPrice = new Map<string, number>();
  const missing = new Set<string>();

  const flowList = [...flows].sort((a, b) => a.date.localeCompare(b.date));
  const qty = new Map<string, number>();
  let ti = 0;
  let fi = 0;
  let cash = 0;
  let cashEverNegative = false;
  let prevMv = 0;
  let prevNav = 0;
  let pnl = 0;

  const raw: { date: string; marketValue: number; cash: number; pnl: number; rHold: number; rAcc: number; vni: number }[] = [];

  for (let d = 0; d < days.length; d++) {
    const date = days[d].date;
    const isLast = d === days.length - 1;
    let buys = 0;
    let sellsNet = 0;
    let divs = 0;
    let inflow = 0;

    while (fi < flowList.length && (flowList[fi].date <= date || isLast)) inflow += flowList[fi++].amount;

    // Lệnh ghi vào ngày nghỉ được tính vào phiên kế tiếp; lệnh hôm nay chưa có nến thì tính vào phiên cuối
    while (ti < sorted.length && (sorted[ti].tradeDate <= date || isLast)) {
      const t = sorted[ti++];
      const value = tradeValue(t);
      const held = qty.get(t.symbol) ?? 0;
      if (t.side === 'BUY') {
        buys += value + t.fee + t.tax;
        qty.set(t.symbol, held + t.quantity);
        lastPrice.set(t.symbol, t.price);
      } else if (t.side === 'SELL') {
        const sold = Math.min(t.quantity, held);
        const share = t.quantity > 0 ? sold / t.quantity : 0;
        sellsNet += Math.round((value - t.fee - t.tax) * share);
        qty.set(t.symbol, held - sold);
        lastPrice.set(t.symbol, t.price);
      } else if (t.side === 'DIV_STOCK') {
        qty.set(t.symbol, held + t.quantity);
      } else {
        divs += value - t.fee - t.tax;
      }
    }

    let mv = 0;
    for (const s of symbols) {
      const list = steps.get(s)!;
      let i = stepIdx.get(s)!;
      while (i < list.length && list[i].date <= date) factor.set(s, list[i++].k);
      stepIdx.set(s, i);
      const bar = barMaps.get(s)!.get(date);
      if (bar) lastPrice.set(s, bar.close * factor.get(s)!);
      const q = qty.get(s) ?? 0;
      if (q > 0) {
        if (!bar && (prices[s]?.length ?? 0) === 0) missing.add(s);
        mv += q * (lastPrice.get(s) ?? 0) * 1000;
      }
    }
    mv = Math.round(mv);

    cash += inflow - buys + sellsNet + divs;
    if (cash < -1000) cashEverNegative = true;

    const dayPnl = mv + sellsNet + divs - prevMv - buys;
    pnl += dayPnl;
    const holdDen = prevMv + buys;
    const nav = cash + mv;
    const accDen = prevNav + Math.max(inflow, 0);

    raw.push({
      date,
      marketValue: mv,
      cash,
      pnl,
      rHold: holdDen > 0 ? dayPnl / holdDen : 0,
      rAcc: accDen > 0 ? (nav - prevNav - inflow) / accDen : 0,
      vni: (days[d].close / base - 1) * 100,
    });
    prevMv = mv;
    prevNav = nav;
  }

  const mode = useAccount && !cashEverNegative ? 'account' : 'holdings';
  let index = 1;
  let peak = 1;
  const points: DayPoint[] = raw.map((p) => {
    index *= 1 + (mode === 'account' ? p.rAcc : p.rHold);
    peak = Math.max(peak, index);
    return {
      date: p.date,
      marketValue: p.marketValue,
      cash: p.cash,
      pnl: Math.round(p.pnl),
      ret: (index - 1) * 100,
      vni: p.vni,
      drawdown: (index / peak - 1) * 100,
    };
  });

  return {
    points,
    mode,
    modeNote:
      useAccount && cashEverNegative
        ? 'Số vốn đã ghi ít hơn tiền mua cổ phiếu, nên đang tính % trên phần cổ phiếu. Hãy ghi đủ các lần nộp tiền.'
        : null,
    missingPrices: [...missing],
  };
}

/** Cắt một khoảng thời gian và đặt lại mốc 0% ở đầu khoảng */
export function rebase(points: DayPoint[], fromDate: string | null): DayPoint[] {
  if (!fromDate) return points;
  const i = points.findIndex((p) => p.date >= fromDate);
  if (i <= 0) return i < 0 ? [] : points;
  const b = points[i - 1];
  let peak = 1;
  return points.slice(i).map((p) => {
    const index = (1 + p.ret / 100) / (1 + b.ret / 100);
    peak = Math.max(peak, index);
    return {
      ...p,
      pnl: p.pnl - b.pnl,
      ret: (index - 1) * 100,
      vni: ((1 + p.vni / 100) / (1 + b.vni / 100) - 1) * 100,
      drawdown: (index / peak - 1) * 100,
    };
  });
}
