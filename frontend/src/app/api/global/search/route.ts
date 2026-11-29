import { NextResponse } from 'next/server';

/**
 * Tìm tài sản quốc tế qua Yahoo Finance: crypto, cổ phiếu/ETF Mỹ, hàng hóa (vàng, dầu…), chỉ số.
 * Bỏ cổ phiếu sàn ngoài Mỹ (mã có hậu tố như .HK, .L).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KIND: Record<string, 'crypto' | 'us' | 'commodity' | 'index'> = {
  CRYPTOCURRENCY: 'crypto',
  EQUITY: 'us',
  ETF: 'us',
  FUTURE: 'commodity',
  INDEX: 'index',
};

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 40);
  if (q.length < 2) return NextResponse.json({ success: true, data: [] });
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0&listsCount=0`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, cache: 'no-store', signal: AbortSignal.timeout(8_000) }
    );
    if (!res.ok) throw new Error(String(res.status));
    const j = await res.json();
    const data = (j?.quotes ?? [])
      .filter((x: { quoteType?: string; symbol?: string }) => x.symbol && x.quoteType && KIND[x.quoteType])
      .filter((x: { quoteType: string; symbol: string }) => (KIND[x.quoteType] === 'us' ? !x.symbol.includes('.') : true))
      // bỏ hợp đồng tương lai của từng cổ phiếu (không phải hàng hóa)
      .filter((x: { quoteType: string; shortname?: string; longname?: string }) => !(x.quoteType === 'FUTURE' && /stock/i.test(`${x.shortname ?? ''} ${x.longname ?? ''}`)))
      .slice(0, 8)
      .map((x: { symbol: string; shortname?: string; longname?: string; quoteType: string; exchDisp?: string }) => ({
        symbol: x.symbol,
        name: x.longname || x.shortname || x.symbol,
        kind: KIND[x.quoteType],
        exchange: x.exchDisp ?? '',
      }));
    const out = NextResponse.json({ success: true, data });
    out.headers.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return out;
  } catch {
    return NextResponse.json({ success: false, data: [], error: 'Không tìm được trên Yahoo Finance' }, { status: 502 });
  }
}
