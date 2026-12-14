/**
 * Sổ lệnh — module thuần. Gộp các lần khớp thành "vòng giao dịch": từ lúc mở vị thế đến lúc bán hết.
 *
 * Giá vốn theo BÌNH QUÂN GIA QUYỀN (cách các công ty chứng khoán Việt Nam hiển thị):
 *  - Mua: giá vốn = (vốn cũ + giá trị mua + phí) / (số CP cũ + số mua).
 *  - Bán: lãi chốt = tiền bán − phí − thuế − số bán × giá vốn. Giá vốn/CP không đổi khi bán.
 *  - Cổ tức cổ phiếu: thêm CP, vốn không đổi nên giá vốn/CP giảm.
 *  - Cổ tức tiền: tính vào lãi đã chốt, không đổi giá vốn.
 */
import type { Trade } from '../types';

export interface SellResult {
  tradeId: string;
  date: string;
  quantity: number;
  /** Lãi/lỗ của lần bán này, đồng */
  pnl: number;
  /** % so với vốn của phần đã bán */
  pnlPct: number;
  avgCost: number;
}

export interface Cycle {
  id: string;
  symbol: string;
  openDate: string;
  closeDate: string | null;
  trades: Trade[];
  buyQty: number;
  sellQty: number;
  /** Tổng tiền mua gồm phí, đồng */
  buyCost: number;
  /** Tổng tiền bán sau phí và thuế, đồng */
  sellProceeds: number;
  /** Giá mua / bán trung bình theo giá khớp (chưa gồm phí), nghìn đồng */
  avgBuyPrice: number;
  avgSellPrice: number;
  qtyOpen: number;
  /** Vốn của số CP còn giữ (gồm phí mua), đồng */
  costOpen: number;
  /** Giá vốn/CP còn giữ, nghìn đồng */
  avgCost: number;
  dividends: number;
  fees: number;
  taxes: number;
  /** Lãi/lỗ đã chốt (gồm cổ tức tiền), đồng */
  realized: number;
  /** Chỉ có khi vòng đã đóng: lãi chốt / tổng vốn mua, % */
  returnPct: number | null;
  holdingDays: number;
  sells: SellResult[];
  /** Kế hoạch lúc vào lệnh (lần mua đầu tiên có ghi) */
  initialStop: number | null;
  initialTarget: number | null;
  setup: string;
  emotion: string;
  /** Lãi/lỗ tính theo đơn vị rủi ro ban đầu (R) */
  rMultiple: number | null;
}

export interface LedgerIssue {
  tradeId: string;
  symbol: string;
  date: string;
  message: string;
}

export interface Ledger {
  cycles: Cycle[];
  open: Cycle[];
  closed: Cycle[];
  issues: LedgerIssue[];
}

/** Cùng ngày: nhận cổ phiếu trước, bán sau — kết quả không phụ thuộc thứ tự người dùng nhập */
const SIDE_ORDER: Record<Trade['side'], number> = { BUY: 0, DIV_STOCK: 1, DIV_CASH: 2, SELL: 3 };

export function sortTrades(trades: Trade[]): Trade[] {
  return [...trades].sort(
    (a, b) =>
      a.tradeDate.localeCompare(b.tradeDate) ||
      SIDE_ORDER[a.side] - SIDE_ORDER[b.side] ||
      a.createdAt.localeCompare(b.createdAt)
  );
}

export const tradeValue = (t: Pick<Trade, 'quantity' | 'price'>) => Math.round(t.quantity * t.price * 1000);

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

function newCycle(t: Trade, n: number): Cycle {
  return {
    id: `${t.symbol}-${n}`,
    symbol: t.symbol,
    openDate: t.tradeDate,
    closeDate: null,
    trades: [],
    buyQty: 0,
    sellQty: 0,
    buyCost: 0,
    sellProceeds: 0,
    avgBuyPrice: 0,
    avgSellPrice: 0,
    qtyOpen: 0,
    costOpen: 0,
    avgCost: 0,
    dividends: 0,
    fees: 0,
    taxes: 0,
    realized: 0,
    returnPct: null,
    holdingDays: 0,
    sells: [],
    initialStop: null,
    initialTarget: null,
    setup: '',
    emotion: '',
    rMultiple: null,
  };
}

export function buildLedger(trades: Trade[], today: string): Ledger {
  const bySymbol = new Map<string, Trade[]>();
  for (const t of sortTrades(trades)) {
    const list = bySymbol.get(t.symbol);
    if (list) list.push(t);
    else bySymbol.set(t.symbol, [t]);
  }

  const cycles: Cycle[] = [];
  const issues: LedgerIssue[] = [];

  for (const [symbol, list] of bySymbol) {
    let cur: Cycle | null = null;
    let last: Cycle | null = null;
    let n = 0;
    let grossBuy = 0;
    let grossSell = 0;
    const issue = (t: Trade, message: string) => issues.push({ tradeId: t.id, symbol, date: t.tradeDate, message });

    for (const t of list) {
      // Cổ tức tiền có thể về sau khi đã bán hết: tính vào vòng gần nhất
      if (t.side === 'DIV_CASH') {
        const c: Cycle | null = cur ?? last;
        if (!c) {
          issue(t, 'Cổ tức tiền nhưng chưa có lệnh mua nào trước đó');
          continue;
        }
        const net = tradeValue(t) - t.tax - t.fee;
        c.trades.push(t);
        c.dividends += net;
        c.realized += net;
        c.taxes += t.tax;
        c.fees += t.fee;
        if (c.closeDate) c.returnPct = c.buyCost > 0 ? (c.realized / c.buyCost) * 100 : null;
        continue;
      }

      if (t.side === 'SELL' && !cur) {
        issue(t, `Bán ${t.quantity} CP nhưng không còn cổ phiếu nào đang giữ`);
        continue;
      }
      if (!cur) {
        cur = newCycle(t, ++n);
        grossBuy = 0;
        grossSell = 0;
        cycles.push(cur);
      }
      cur.trades.push(t);
      cur.fees += t.fee;
      cur.taxes += t.tax;

      if (t.side === 'BUY') {
        const cost = tradeValue(t) + t.fee + t.tax;
        cur.buyQty += t.quantity;
        cur.buyCost += cost;
        cur.qtyOpen += t.quantity;
        cur.costOpen += cost;
        grossBuy += tradeValue(t);
        cur.avgBuyPrice = grossBuy / cur.buyQty / 1000;
        if (cur.initialStop === null && t.stopLoss) cur.initialStop = t.stopLoss;
        if (cur.initialTarget === null && t.target) cur.initialTarget = t.target;
        cur.setup ||= t.setup;
        cur.emotion ||= t.emotion;
      } else if (t.side === 'DIV_STOCK') {
        cur.qtyOpen += t.quantity;
      } else {
        let qty = t.quantity;
        if (qty > cur.qtyOpen) {
          issue(t, `Bán ${qty} CP nhưng lúc đó chỉ giữ ${cur.qtyOpen} CP — phần dư không được tính`);
          qty = cur.qtyOpen;
        }
        const share = t.quantity > 0 ? qty / t.quantity : 0;
        const proceeds = Math.round(qty * t.price * 1000) - Math.round((t.fee + t.tax) * share);
        const costOut = cur.qtyOpen > 0 ? Math.round((cur.costOpen * qty) / cur.qtyOpen) : 0;
        const pnl = proceeds - costOut;
        cur.sells.push({
          tradeId: t.id,
          date: t.tradeDate,
          quantity: qty,
          pnl,
          pnlPct: costOut > 0 ? (pnl / costOut) * 100 : 0,
          avgCost: cur.qtyOpen > 0 ? cur.costOpen / cur.qtyOpen / 1000 : 0,
        });
        cur.realized += pnl;
        cur.sellQty += qty;
        cur.sellProceeds += proceeds;
        grossSell += Math.round(qty * t.price * 1000);
        cur.avgSellPrice = cur.sellQty > 0 ? grossSell / cur.sellQty / 1000 : 0;
        cur.qtyOpen -= qty;
        cur.costOpen -= costOut;
      }

      cur.avgCost = cur.qtyOpen > 0 ? cur.costOpen / cur.qtyOpen / 1000 : 0;
      if (cur.qtyOpen === 0 && t.side === 'SELL') {
        cur.closeDate = t.tradeDate;
        cur.costOpen = 0;
        cur.returnPct = cur.buyCost > 0 ? (cur.realized / cur.buyCost) * 100 : null;
        last = cur;
        cur = null;
      }
    }
  }

  for (const c of cycles) {
    c.holdingDays = Math.max(0, daysBetween(c.openDate, c.closeDate ?? today));
    const risk = c.initialStop !== null ? c.avgBuyPrice - c.initialStop : 0;
    c.rMultiple = c.closeDate && risk > 0 && c.returnPct !== null ? c.returnPct / ((risk / c.avgBuyPrice) * 100) : null;
  }

  return {
    cycles,
    open: cycles.filter((c) => !c.closeDate),
    closed: cycles.filter((c) => c.closeDate).sort((a, b) => b.closeDate!.localeCompare(a.closeDate!)),
    issues,
  };
}

/** Số CP đang giữ của một mã tính đến hết ngày `date` — dùng để chặn bán vượt khi nhập lệnh */
export function holdingAt(trades: Trade[], symbol: string, date: string): { qty: number; avgCost: number } {
  const ledger = buildLedger(
    trades.filter((t) => t.symbol === symbol && t.tradeDate <= date),
    date
  );
  const c = ledger.open[0];
  return { qty: c?.qtyOpen ?? 0, avgCost: c?.avgCost ?? 0 };
}

/**
 * Lịch sử sau khi thêm/sửa/xoá có còn hợp lệ không: trả về lỗi mới phát sinh (nếu có).
 * Chặn các thay đổi làm một lần bán trong quá khứ vượt số đang giữ.
 */
export function newIssues(before: Trade[], after: Trade[], today: string): LedgerIssue[] {
  const old = new Set(buildLedger(before, today).issues.map((i) => i.tradeId));
  return buildLedger(after, today).issues.filter((i) => !old.has(i.tradeId));
}
