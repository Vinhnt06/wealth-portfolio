import { NextResponse } from 'next/server';
import { getFundamentals } from '../../../../features/market/services/fundamentalsService';

/**
 * Phân tích cơ bản của một mã: báo cáo tài chính, mặt bằng ngành, thứ hạng (xem features/market/fundamentals).
 * Báo cáo chỉ đổi mỗi quý nên để CDN giữ 1 giờ; lượt thiếu dữ liệu chỉ giữ 1 phút.
 */
export const runtime = 'nodejs';
export const preferredRegion = 'sin1';
export const maxDuration = 30;

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  const symbol = (new URL(request.url).searchParams.get('symbol') || '').toUpperCase().trim();
  if (!/^[A-Z0-9]{3,10}$/.test(symbol)) return NextResponse.json({ success: false, error: 'Mã không hợp lệ.' }, { status: 400, headers: NO_STORE });
  try {
    const result = await getFundamentals(symbol);
    if (!result) return NextResponse.json({ success: false, error: `Chưa có báo cáo tài chính của ${symbol}.` }, { status: 404, headers: { 'Cache-Control': 'public, s-maxage=600' } });
    return NextResponse.json(
      { success: true, data: result.payload },
      { headers: { 'Cache-Control': result.complete ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'public, s-maxage=60' } }
    );
  } catch (e) {
    console.error('fundamentals', symbol, e);
    return NextResponse.json({ success: false, error: 'Không tải được báo cáo tài chính. Thử lại sau ít phút.' }, { status: 502, headers: NO_STORE });
  }
}
