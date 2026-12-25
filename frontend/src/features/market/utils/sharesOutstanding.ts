/**
 * Số cổ phiếu đang lưu hành (triệu CP) của cả thị trường, dùng tính vốn hoá. Chỉ dùng phía server.
 *
 * Nguồn chính là VNDIRECT: một yêu cầu trả đủ mọi mã. Trường `listedShare` trên bảng giá Vietcap không dùng làm
 * nguồn chính được: từ 25/12/2026 mã HNX tạm ngừng để chuyển sàn trả số sai hẳn (SHS 4 triệu thay vì 899 triệu),
 * và vài mã sai cả trước đó (MST 1.105 triệu thay vì 113,6 triệu).
 */
import { OUTSTANDING_SHARES_M } from './minerviniEvaluator';

const VND_RATIOS_URL = 'https://api-finfo.vndirect.com.vn/v4/ratios';
/** Đủ cho hai kỳ gần nhất của mọi mã: đầu quý mới, vài mã chưa có số của kỳ mới */
const VND_PAGE_SIZE = 3500;
const MIN_ROWS = 1000;
const TTL_MS = 6 * 3600_000;
const RETRY_MS = 5 * 60_000;

let cache: { until: number; shares: Map<string, number> } | null = null;
let pending: Promise<Map<string, number>> | null = null;

async function fromVndirect(): Promise<Map<string, number> | null> {
  try {
    const since = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10);
    const res = await fetch(
      `${VND_RATIOS_URL}?q=ratioCode:OUTSTANDING_SHARES~reportDate:gte:${since}&sort=reportDate:desc&size=${VND_PAGE_SIZE}&fields=code,value,reportDate`,
      { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return null;
    const rows: { code?: string; value?: number }[] = (await res.json())?.data ?? [];
    const out = new Map<string, number>();
    for (const r of rows) {
      const symbol = String(r.code || '').toUpperCase();
      const shares = Number(r.value || 0) / 1_000_000;
      // Dòng xếp từ kỳ mới đến kỳ cũ, giữ dòng đầu tiên của mỗi mã
      if (symbol && shares > 0 && !out.has(symbol)) out.set(symbol, shares);
    }
    return out.size >= MIN_ROWS ? out : null;
  } catch {
    return null;
  }
}

/**
 * Số CP lưu hành của mọi mã, nhớ 6 giờ. Nguồn lỗi thì giữ số lấy được lần trước;
 * chưa từng lấy được thì trả bảng ghi sẵn.
 */
export async function getSharesOutstandingM(): Promise<Map<string, number>> {
  if (cache && Date.now() < cache.until) return cache.shares;
  pending ??= fromVndirect()
    .then((fresh) => {
      const shares = fresh ?? cache?.shares ?? new Map(Object.entries(OUTSTANDING_SHARES_M));
      cache = { until: Date.now() + (fresh ? TTL_MS : RETRY_MS), shares };
      return shares;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
