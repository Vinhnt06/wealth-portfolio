/**
 * Phiên giao dịch của danh sách khớp lệnh. Đầu phiên (hoặc khi nguồn trả bản cũ) Vietcap còn trả lệnh của phiên trước,
 * nên mỗi danh sách phải được gắn đúng ngày của lệnh và không bao giờ trộn hai ngày.
 * Ngày viết dạng YYYY-MM-DD theo giờ Việt Nam.
 */

export const vnDateOf = (ms: number): string => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

/** Thời điểm khớp (mili giây) của một bản ghi LEData; null nếu nguồn không ghi */
export function tradeTimeMs(item: { createdAt?: unknown; truncTime?: unknown }): number | null {
  if (typeof item.createdAt === 'string') {
    const ms = Date.parse(item.createdAt);
    if (Number.isFinite(ms)) return ms;
  }
  const sec = Number(item.truncTime);
  return sec > 0 ? sec * 1000 : null;
}

/** Giữ các lệnh của ngày mới nhất trong danh sách */
export function latestSession<T extends { createdAt?: unknown; truncTime?: unknown }>(
  list: T[]
): { date: string | null; items: { item: T; ms: number }[] } {
  const dated = list.flatMap((item) => {
    const ms = tradeTimeMs(item);
    return ms === null ? [] : [{ item, ms, date: vnDateOf(ms) }];
  });
  const date = dated.reduce<string | null>((max, d) => (!max || d.date > max ? d.date : max), null);
  return { date, items: dated.filter((d) => d.date === date).map(({ item, ms }) => ({ item, ms })) };
}

// Mã dòng trong cơ sở dữ liệu mang theo ngày phiên. Các dòng ghi trước ngày 01/12/2026 chỉ có mã lệnh trần và
// có thể lẫn lệnh phiên trước, nên khi đọc lại chỉ lấy dòng đúng tiền tố này.
export const dbRowPrefix = (date: string) => `s:${date}:`;
export const toDbRowId = (date: string, id: string) => `${dbRowPrefix(date)}${id}`;
export const fromDbRowId = (date: string, rowId: string) => rowId.slice(dbRowPrefix(date).length);
