import { NextRequest, NextResponse } from 'next/server';
import { loadLatestScan } from '../../../../../features/market/utils/marketScan';

export const dynamic = 'force-dynamic';
export const revalidate = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limit = Math.min(150, Math.max(5, parseInt(searchParams.get('limit') || '35', 10)));

  // 1. Bản quét toàn thị trường mới nhất, cùng nguồn với Bộ lọc Minervini
  const scan = loadLatestScan();
  if (scan) {
    const totalStocks = scan.data.length;
    const calculatedDate = scan.dataDate ?? new Date((scan.scannedAt || Date.now()) + 7 * 3600_000).toISOString().slice(0, 10);
    const list = [...scan.data]
      .sort((a, b) => (b.rawRsScore ?? b.rsRating ?? 0) - (a.rawRsScore ?? a.rsRating ?? 0))
      .slice(0, limit)
      .map((item, idx) => ({
        symbol: item.symbol,
        rsRating: item.rsRating,
        rank: item.rsRank ?? idx + 1,
        totalStocks: item.rsUniverseTotal ?? totalStocks,
        rawScore: item.rawRsScore ?? 0,
        q1Perf: item.q1Perf ?? 0,
        q2Perf: item.q2Perf ?? 0,
        q3Perf: item.q3Perf ?? 0,
        q4Perf: item.q4Perf ?? 0,
        currentPrice: (item.price || 0) / 1000,
        calculatedDate,
      }));
    return NextResponse.json({ success: true, count: list.length, data: list });
  }

  // 2. Fallback: Fetch from Spring Boot RS Rating Backend Service
  try {
    const backendRes = await fetch(`http://localhost:8080/api/market/rs-rating/top?limit=${limit}`, {
      signal: AbortSignal.timeout(2500),
      next: { revalidate: 60 },
    });

    if (backendRes.ok) {
      const json = await backendRes.json();
      return NextResponse.json(json);
    }
  } catch {}

  return NextResponse.json(
    {
      success: false,
      error: 'Chưa có dữ liệu xếp hạng RS Rating',
      data: [],
    },
    { status: 200 }
  );
}
