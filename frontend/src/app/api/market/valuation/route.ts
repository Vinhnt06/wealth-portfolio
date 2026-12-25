import { NextResponse } from 'next/server';
import { getCheapest, getValuations } from '../../../../features/market/services/fundamentalsService';

/**
 * Định giá gọn cho trang Tổng quan, theo báo cáo tài chính và giá đóng cửa mới nhất.
 *  - ?symbols=HPG,FPT: các mã được hỏi · không có symbols: các mã có PEG thấp nhất trong rổ đủ thanh khoản.
 */
export const runtime = 'nodejs';
export const preferredRegion = 'sin1';
export const maxDuration = 30;

const MAX_SYMBOLS = 20;
const CHEAP_ROWS = 8;

export async function GET(request: Request) {
  const asked = new URL(request.url).searchParams.get('symbols');
  const symbols = [...new Set((asked ?? '').toUpperCase().split(','))].filter((s) => /^[A-Z0-9]{3}$/.test(s)).slice(0, MAX_SYMBOLS);
  try {
    const { rows, priced } = asked === null ? await getCheapest(CHEAP_ROWS) : await getValuations(symbols);
    return NextResponse.json({ success: true, data: rows }, { headers: { 'Cache-Control': priced ? 'public, s-maxage=1800, stale-while-revalidate=86400' : 'public, s-maxage=60' } });
  } catch (e) {
    console.error('valuation', e);
    return NextResponse.json({ success: false, error: 'Không tính được định giá. Thử lại sau ít phút.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}
