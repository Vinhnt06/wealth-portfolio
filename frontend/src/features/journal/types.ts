/**
 * Nhật ký giao dịch — kiểu dữ liệu.
 * Đơn vị: giá cổ phiếu tính bằng NGHÌN đồng (như bảng giá và nến của app); phí, thuế, tiền tính bằng ĐỒNG.
 */
export type Side = 'BUY' | 'SELL' | 'DIV_CASH' | 'DIV_STOCK';

export interface Trade {
  id: string;
  symbol: string;
  side: Side;
  /** YYYY-MM-DD. Với cổ tức: ngày giao dịch không hưởng quyền. */
  tradeDate: string;
  /** Số cổ phiếu khớp; cổ tức tiền: số CP được hưởng; cổ tức cổ phiếu: số CP nhận thêm */
  quantity: number;
  /** Nghìn đồng/CP. Cổ tức tiền: số tiền trên mỗi CP. Cổ tức cổ phiếu: 0 */
  price: number;
  fee: number;
  tax: number;
  reason: string;
  setup: string;
  emotion: string;
  stopLoss: number | null;
  target: number | null;
  lesson: string;
  mistakes: string[];
  followedPlan: boolean | null;
  createdAt: string;
}

export type TradeInput = Omit<Trade, 'id' | 'createdAt'>;

export interface CashFlow {
  id: string;
  date: string;
  /** Đồng: dương là nộp vào, âm là rút ra */
  amount: number;
  note: string;
}

/** Một lần dời cắt lỗ (giá nghìn đồng) */
export interface StopMove {
  id: string;
  symbol: string;
  /** YYYY-MM-DD */
  date: string;
  fromStop: number | null;
  toStop: number;
  reason: string;
  note: string;
  createdAt: string;
}

/** Kế hoạch đang áp dụng cho mã đang giữ (dời được theo thời gian) */
export interface SymbolPlan {
  symbol: string;
  stopLoss: number | null;
  target: number | null;
  note: string;
}
