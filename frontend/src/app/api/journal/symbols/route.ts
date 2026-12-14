import { NextResponse } from 'next/server';
import stockDatabase from '../../../../features/market/data/stockDatabase.json';
import { SECTOR_MAPPING } from '../../../../features/market/data/sectorMapping';
import { getSectorStrengthTable } from '../../../../features/market/utils/sectorStrengthServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STOCKS = new Map(
  (stockDatabase as Array<{ symbol: string; name: string; exchange: string; sector?: string }>).map((s) => [s.symbol, s])
);

/** Tên, sàn, ngành và thuận/ngược gió của ngành cho các mã trong nhật ký. Chỉ dùng dữ liệu công khai. */
export async function GET(request: Request) {
  const symbols = (new URL(request.url).searchParams.get('symbols') || '')
    .toUpperCase()
    .split(',')
    .filter((s) => /^[A-Z0-9]{3,10}$/.test(s))
    .slice(0, 100);
  const table = getSectorStrengthTable();
  const data = Object.fromEntries(
    symbols.map((symbol) => {
      const info = STOCKS.get(symbol);
      const sector = SECTOR_MAPPING[symbol] || info?.sector || '';
      const row = table.find((r) => r.sector === sector);
      return [symbol, { name: info?.name ?? '', exchange: info?.exchange ?? '', sector, tone: row?.tone ?? null, rank: row?.rank ?? null, total: row?.rank ? row.total : null }];
    })
  );
  return NextResponse.json({ success: true, data });
}
