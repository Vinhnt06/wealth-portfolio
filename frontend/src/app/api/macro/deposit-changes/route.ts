import { NextResponse } from 'next/server';
import saved from '../../../../features/market/data/depositRates.json';
import {
  diffDeposits,
  fetchDepositTable,
  medianOfTerm,
  type DepositHistory,
  type DepositTable,
  type RateEvent,
} from '../../../../features/market/utils/depositChanges';

/**
 * Thay đổi lãi suất huy động từng ngân hàng: các lần đã ghi (data/depositRates.json, cron cập nhật) cộng phần
 * mới thay đổi so với mốc đó, đọc trực tiếp khi có người xem (giữ 30 phút).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TTL_MS = 30 * 60_000;
const RETRY_MS = 5 * 60_000;
let cache: { until: number; at: string; table: DepositTable | null } | null = null;

export async function GET() {
  const history = saved as unknown as DepositHistory;
  if (!cache || Date.now() >= cache.until) {
    const table = await fetchDepositTable();
    cache = { until: Date.now() + (table ? TTL_MS : RETRY_MS), at: new Date().toISOString(), table };
  }
  const pending = cache.table ? diffDeposits(history.current, cache.table) : [];
  const events: RateEvent[] = [...history.events, ...(pending.length ? [{ at: cache.at, changes: pending }] : [])].reverse().slice(0, 20);
  const latest = cache.table ?? history.current;

  return NextResponse.json({
    success: true,
    live: !!cache.table,
    checkedAt: cache.table ? cache.at : history.recordedAt,
    startedAt: history.startedAt,
    banks: Object.keys(latest).length,
    median12M: medianOfTerm(latest, '12T'),
    events,
  });
}
