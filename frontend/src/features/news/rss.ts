/** Các báo cho trang Tin tức và cách đọc bản tin RSS của họ. Chỉ giữ tiêu đề, một đoạn ngắn và đường dẫn tới bài gốc. */

export interface NewsItem {
  title: string;
  excerpt: string;
  source: string;
  category: string;
  /** Mili giây UTC */
  at: number;
  url: string;
  /** Tin về vĩ mô, thị trường, doanh nghiệp niêm yết (keyNews.ts) */
  key?: boolean;
}

interface Feed {
  source: string;
  category: string;
  /** Chỉ nhận đường dẫn bài thuộc tên miền này */
  host: string;
  url: string;
}
export const FEEDS: Feed[] = [
  { source: 'CafeF', category: 'Chứng khoán', host: 'cafef.vn', url: 'https://cafef.vn/thi-truong-chung-khoan.rss' },
  { source: 'CafeF', category: 'Doanh nghiệp', host: 'cafef.vn', url: 'https://cafef.vn/doanh-nghiep.rss' },
  { source: 'Vietstock', category: 'Chứng khoán', host: 'vietstock.vn', url: 'https://vietstock.vn/830/chung-khoan/co-phieu.rss' },
  { source: 'Vietstock', category: 'Doanh nghiệp', host: 'vietstock.vn', url: 'https://vietstock.vn/737/doanh-nghiep/hoat-dong-kinh-doanh.rss' },
  { source: 'VnEconomy', category: 'Chứng khoán', host: 'vneconomy.vn', url: 'https://vneconomy.vn/chung-khoan.rss' },
  { source: 'VnExpress', category: 'Kinh doanh', host: 'vnexpress.net', url: 'https://vnexpress.net/rss/kinh-doanh.rss' },
  { source: 'Tuổi Trẻ', category: 'Kinh doanh', host: 'tuoitre.vn', url: 'https://tuoitre.vn/rss/kinh-doanh.rss' },
];

const EXCERPT_CHARS = 180;
const MARKS: Record<string, string> = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303' };
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', ndash: '–', mdash: '—', hellip: '…' };
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');

const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => codePoint(Number(d)))
    .replace(/&([a-zA-Z])(grave|acute|circ|tilde);/g, (_, c, m) => (c + MARKS[m]).normalize('NFC'))
    .replace(/&([a-z]+);/gi, (all, n) => NAMED[n.toLowerCase()] ?? all);

const field = (item: string, tag: string) => {
  const raw = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(item)?.[1] ?? '';
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
};
/** Mô tả có khi là HTML nằm trong ký tự thoát, nên giải mã rồi mới bỏ thẻ, sau đó giải mã phần chữ còn lại */
const text = (raw: string) => decode(decode(raw).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

function shorten(s: string): string {
  if (s.length <= EXCERPT_CHARS) return s;
  const cut = s.slice(0, EXCERPT_CHARS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** "Fri, 25 Dec 2026 18:47:00 +0700", năm hai chữ số, hoặc "12/25/2026 9:20:00 PM" theo giờ Việt Nam */
export function parseDate(raw: string): number {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/i.exec(raw);
  if (us) {
    const [, month, day, year, hour, minute, second, half] = us;
    const h = (Number(hour) % 12) + (half.toUpperCase() === 'PM' ? 12 : 0);
    return Date.UTC(Number(year), Number(month) - 1, Number(day), h - 7, Number(minute), Number(second));
  }
  return Date.parse(raw);
}

function articleUrl(raw: string, host: string): string | null {
  try {
    const u = new URL(decode(raw));
    if (!/^https?:$/.test(u.protocol) || (u.hostname !== host && !u.hostname.endsWith(`.${host}`))) return null;
    u.protocol = 'https:';
    return u.href;
  } catch {
    return null;
  }
}

export function parseFeed(xml: string, feed: Feed): NewsItem[] {
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].flatMap(([, item]) => {
    const title = text(field(item, 'title'));
    const url = articleUrl(field(item, 'link'), feed.host);
    const at = parseDate(field(item, 'pubDate'));
    if (!title || !url || !Number.isFinite(at)) return [];
    return [{ title, excerpt: shorten(text(field(item, 'description'))), source: feed.source, category: feed.category, at, url }];
  });
}
