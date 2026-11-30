import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import { getScanFilePath, refreshScan } from '../../../../features/market/utils/marketScan';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const t0 = Date.now();
  const payload = await refreshScan();
  if (!payload) {
    return NextResponse.json({ success: false, error: 'Quét thị trường thất bại, giữ bản quét cũ' }, { status: 502 });
  }
  try {
    fs.writeFileSync(getScanFilePath(), JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Trên Vercel file triển khai chỉ đọc; bản mới đã nằm trong bộ nhớ và /tmp
  }

  return NextResponse.json({
    success: true,
    session: payload.session,
    sessionLabel: payload.sessionLabel,
    scannedAtText: payload.scannedAtText,
    totalScanned: payload.totalScanned,
    stage2Count: payload.stage2Count,
    nearStage2Count: payload.nearStage2Count,
    leadersCount: payload.leadersCount,
    durationMs: Date.now() - t0,
  });
}
