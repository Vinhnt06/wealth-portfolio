import { NextResponse } from 'next/server';
import { dnseSecdef } from '../../../../features/market/utils/dnseMarket';
import { hasDnseKeys } from '../../../../features/market/utils/dnseRest';
import { loadLatestScan } from '../../../../features/market/utils/marketScan';
import { flagFromStatus, SymbolFlag } from '../../../../features/market/utils/symbolStatus';

/**
 * Cờ cảnh báo / kiểm soát / hạn chế / tạm ngừng cho các mã trong rổ bộ lọc (nguồn DNSE).
 * Không nhận tham số: một địa chỉ cố định để CDN giữ chung 3 giờ, vì DNSE chỉ cho 10.000 lượt hỏi trạng thái mỗi ngày.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';
export const maxDuration = 60;

const TTL_MS = 3 * 3600_000;
/** Dưới tỷ lệ này mã lấy được trạng thái thì coi là chưa đủ, không lưu đệm */
const MIN_CHECKED_RATIO = 0.9;
let cache: { at: number; body: { success: true; checked: number; total: number; flags: Record<string, SymbolFlag> } } | null = null;

export async function GET() {
  if (!hasDnseKeys()) return NextResponse.json({ success: false, error: 'Chưa cấu hình khoá DNSE' }, { status: 503 });
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const symbols = (loadLatestScan()?.data ?? []).map((x) => x.symbol);
    const flags: Record<string, SymbolFlag> = {};
    let checked = 0;
    for (let i = 0; i < symbols.length; i += 10) {
      // Đợt trước không lấy được mã nào thì DNSE đang không phản hồi: dừng, đừng đợi hết cả rổ
      if (i > 0 && checked === 0) break;
      await Promise.all(
        symbols.slice(i, i + 10).map(async (symbol) => {
          const info = await dnseSecdef(symbol);
          if (!info) return;
          checked++;
          const flag = flagFromStatus(info);
          if (flag) flags[symbol] = flag;
        })
      );
    }
    if (!symbols.length || checked < symbols.length * MIN_CHECKED_RATIO) {
      const failed = NextResponse.json({ success: false, error: `Chỉ lấy được trạng thái ${checked}/${symbols.length} mã` }, { status: 502 });
      failed.headers.set('Cache-Control', 'public, s-maxage=600');
      return failed;
    }
    cache = { at: Date.now(), body: { success: true, checked, total: symbols.length, flags } };
  }
  const response = NextResponse.json(cache.body);
  response.headers.set('Cache-Control', 'public, s-maxage=10800, stale-while-revalidate=3600');
  return response;
}
