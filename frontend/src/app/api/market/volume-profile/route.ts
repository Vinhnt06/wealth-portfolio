import { NextResponse } from 'next/server';
import { dnseVolumeProfile } from '../../../../features/market/utils/dnseMarket';

/** Khối lượng khớp theo bước giá của phiên gần nhất (DNSE). Không có nguồn dự phòng: lỗi thì bảng được ẩn. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';

export async function GET(request: Request) {
  const symbol = (new URL(request.url).searchParams.get('symbol') || '').toUpperCase().trim();
  if (!/^[A-Z0-9]{3}$/.test(symbol)) return NextResponse.json({ success: false, error: 'Mã không hợp lệ' }, { status: 400 });
  const data = await dnseVolumeProfile(symbol);
  if (!data) {
    const failed = NextResponse.json({ success: false, error: 'Chưa lấy được từ DNSE' }, { status: 502 });
    failed.headers.set('Cache-Control', 'public, s-maxage=60');
    return failed;
  }
  const response = NextResponse.json({ success: true, source: 'dnse', data });
  response.headers.set('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=30');
  return response;
}
