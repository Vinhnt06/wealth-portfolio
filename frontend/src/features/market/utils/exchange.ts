/**
 * Tên sàn dùng chung cho cổ phiếu.
 *
 * Từ 28/12/2026 toàn bộ 299 mã niêm yết HNX giao dịch trên HOSE: biên độ 7%, bước giá theo HOSE, giá tham chiếu
 * phiên đầu là giá đóng cửa 23/12. HNX-Index và HNX30 dừng tính từ cùng ngày. Nguồn giá có thể còn ghi sàn cũ
 * một thời gian, nên mọi nhãn HNX của cổ phiếu được đổi về HOSE tại đây.
 */
export function normalizeExchange(board: string | null | undefined): 'HOSE' | 'UPCOM' {
  return /upcom/i.test(board || '') ? 'UPCOM' : 'HOSE';
}
