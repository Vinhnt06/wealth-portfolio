/**
 * Bảng chỉ số do sàn công bố, lấy qua Vietcap: điểm, tham chiếu, giá trị khớp lệnh, số mã tăng / giảm / đứng giá.
 *
 * Dùng thay cho giá đóng cửa trên biểu đồ Vietcap khi hiện số của phiên: riêng UPCoM biểu đồ này lệch số công bố
 * (25/12/2026: 120,56 so với 119,79 ở bảng chỉ số, Entrade và VNDIRECT). Chỉ dùng phía server.
 */
const BOARD_SYMBOL: Record<string, string> = { VNINDEX: 'VNINDEX', VN30: 'VN30', UPCOM: 'HNXUpcomIndex' };

export interface IndexBoardRow {
  value: number;
  refValue: number;
  /** Đồng */
  totalValue: number;
  advances: number;
  declines: number;
  noChanges: number;
}

/** Nguồn lỗi thì trả bảng rỗng; nơi gọi dùng số từ biểu đồ và không có số mã tăng/giảm */
export async function fetchIndexBoard(): Promise<Map<string, IndexBoardRow>> {
  const out = new Map<string, IndexBoardRow>();
  try {
    const res = await fetch('https://trading.vietcap.com.vn/api/price/marketIndex/getList', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://trading.vietcap.com.vn/',
        Origin: 'https://trading.vietcap.com.vn',
        'User-Agent': 'Mozilla/5.0',
      },
      body: JSON.stringify({ symbols: Object.values(BOARD_SYMBOL) }),
      signal: AbortSignal.timeout(3500),
      cache: 'no-store',
    });
    if (!res.ok) return out;
    const rows = await res.json();
    for (const r of Array.isArray(rows) ? rows : []) {
      const symbol = Object.keys(BOARD_SYMBOL).find((k) => BOARD_SYMBOL[k] === r?.symbol);
      if (!symbol || !(Number(r.price) > 0) || !(Number(r.refPrice) > 0)) continue;
      out.set(symbol, {
        value: Number(r.price),
        refValue: Number(r.refPrice),
        totalValue: Number(r.totalValue || 0) * 1_000_000,
        advances: Number(r.totalStockIncrease || 0),
        declines: Number(r.totalStockDecline || 0),
        noChanges: Number(r.totalStockNoChange || 0),
      });
    }
  } catch {
    // dùng số từ biểu đồ
  }
  return out;
}
