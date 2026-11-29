import { NextResponse } from 'next/server';

/**
 * Nến ngày của tài sản quốc tế (Yahoo Finance), mặc định 5 năm.
 * Không trả số giả: nguồn lỗi → 502.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RANGES = new Set(['1y', '2y', '5y', '10y', 'max']);

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const symbol = (sp.get('symbol') || '').trim().toUpperCase();
  const range = RANGES.has(sp.get('range') || '') ? sp.get('range')! : '5y';
  if (!/^[A-Z0-9.^=\-]{1,20}$/.test(symbol)) {
    return NextResponse.json({ success: false, error: 'Mã không hợp lệ' }, { status: 400 });
  }
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, cache: 'no-store', signal: AbortSignal.timeout(10_000) }
    );
    if (!res.ok) throw new Error(String(res.status));
    const r = (await res.json())?.chart?.result?.[0];
    const q = r?.indicators?.quote?.[0];
    if (!r || !q || !Array.isArray(r.timestamp)) throw new Error('empty');
    const candles = (r.timestamp as number[])
      .map((t, i) => ({ time: t, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] ?? 0 }))
      .filter((c) => [c.open, c.high, c.low, c.close].every((x) => typeof x === 'number' && x > 0));
    const m = r.meta ?? {};
    const out = NextResponse.json({
      success: true,
      data: {
        symbol,
        name: m.longName || m.shortName || symbol,
        currency: m.currency ?? '',
        exchange: m.fullExchangeName ?? m.exchangeName ?? '',
        type: m.instrumentType ?? '',
        price: Number(m.regularMarketPrice) || candles[candles.length - 1]?.close || null,
        updatedAt: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
        candles,
      },
    });
    out.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    return out;
  } catch {
    return NextResponse.json({ success: false, error: 'Không lấy được dữ liệu từ Yahoo Finance' }, { status: 502 });
  }
}
