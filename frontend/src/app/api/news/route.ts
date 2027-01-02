import { NextResponse } from 'next/server';
import { isKeyNews } from '../../../features/news/keyNews';
import { FEEDS, parseFeed, type NewsItem } from '../../../features/news/rss';

/** Tin mới nhất từ RSS của các báo (features/news/rss.ts). CDN giữ 5 phút nên mở trang nhiều lần không tốn thêm lượt gọi. */
export const runtime = 'nodejs';
export const preferredRegion = 'sin1';
export const maxDuration = 15;

const PER_FEED = 20;
/** Nguồn ngừng cập nhật thì không để tin cũ hiện như tin mới */
const MAX_AGE_MS = 7 * 86_400_000;

export async function GET() {
  const now = Date.now();
  const results = await Promise.allSettled(
    FEEDS.map(async (feed) => {
      const res = await fetch(feed.url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/rss+xml, application/xml, text/xml' }, cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`${feed.url}: ${res.status}`);
      return parseFeed(await res.text(), feed)
        .filter((x) => now - x.at < MAX_AGE_MS && x.at < now + 3600_000)
        .sort((a, b) => b.at - a.at)
        .slice(0, PER_FEED);
    })
  );
  const seen = new Set<string>();
  const items: NewsItem[] = results
    .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .sort((a, b) => b.at - a.at)
    .filter((x) => !seen.has(x.url) && !seen.has(x.title) && seen.add(x.url) && seen.add(x.title))
    .map((x) => ({ ...x, key: isKeyNews(x.title) }));
  for (const r of results) if (r.status === 'rejected') console.warn('news', String(r.reason));
  if (!items.length) return NextResponse.json({ success: false, error: 'Chưa tải được tin mới.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.json({ success: true, data: items }, { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600' } });
}
