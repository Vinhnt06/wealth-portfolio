import { NextRequest, NextResponse } from 'next/server';
import { runAlerts } from '../../../../features/alerts/run';

/** Supabase (pg_cron) gọi theo phút, kèm mã bí mật trong header. Không trả về nội dung tin. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = req.headers.get('x-alert-secret');
  if (!secret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const result = await runAlerts(secret);
    if (result.status === 'unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ status: result.status, ...(result.status === 'ok' ? { sent: result.sent, errors: result.errors.length } : {}) });
  } catch (e) {
    console.error('[báo Telegram]', (e as Error).message);
    return NextResponse.json({ error: 'Lượt kiểm tra bị lỗi' }, { status: 500 });
  }
}
