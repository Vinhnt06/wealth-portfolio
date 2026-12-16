/** % thay đổi của mã Yahoo sau `days` ngày lịch */
export async function yahooChange(symbol: string, days: number): Promise<number | null> {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=6mo`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const res = (await r.json())?.chart?.result?.[0];
    const ts: number[] = res?.timestamp ?? [];
    const cl: (number | null)[] = res?.indicators?.quote?.[0]?.close ?? [];
    const pts = ts.map((t, i) => [t, cl[i]] as const).filter((p): p is readonly [number, number] => typeof p[1] === 'number');
    if (pts.length < 20) return null;
    const last = pts[pts.length - 1];
    const cutoff = last[0] - days * 86400;
    const past = [...pts].reverse().find((p) => p[0] <= cutoff);
    return past ? (last[1] / past[1] - 1) * 100 : null;
  } catch {
    return null;
  }
}
