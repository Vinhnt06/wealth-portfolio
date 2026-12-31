import { NextResponse } from 'next/server';
import history from '../../../../features/market/data/sector_flow_history.json';
import { getLiveRRGDataset } from '../../../../features/market/services/rrgDataService';
import { flowRatios, rrgQuadrants, type SectorContext } from '../../../../features/market/utils/sectorContext';

/**
 * RRG tuần và thanh khoản của mọi nhóm ngành trong một lần gọi — xem utils/sectorContext.ts.
 * Trả chung cho mọi mã để CDN giữ được 30 phút, không tính lại ~100 mã mỗi lần đổi cổ phiếu.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';
export const maxDuration = 30;

export async function GET() {
  const rrg = await getLiveRRGDataset('1W', 4, 'VNINDEX', 'all').catch(() => null);
  const data: SectorContext = {
    rrg: rrg ? rrgQuadrants(rrg.sectors) : {},
    flow: flowRatios(history as Parameters<typeof flowRatios>[0]),
  };
  const complete = rrg !== null && !rrg.stale;
  return NextResponse.json(
    { success: true, data },
    { headers: { 'Cache-Control': complete ? 'public, s-maxage=1800, stale-while-revalidate=3600' : 'no-store' } }
  );
}
