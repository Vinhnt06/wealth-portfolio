/**
 * Nguồn nến dùng chung: Entrade (DNSE) trước, Vietcap dự phòng.
 *
 * Ngày 01/12/2026 máy chủ Vercel không kết nối được Entrade trong giờ giao dịch, trong khi máy khác vẫn lấy được.
 * Đã đối chiếu cùng ngày (HPG): nến 1 phút, 1 giờ, ngày của hai nguồn trùng cả giá lẫn khối lượng; nến 5 và 15 phút
 * gộp từ nến 1 phút cũng trùng. Chỉ số lệch nhẹ ở một số phiên (UPCoM lệch nhiều ở giá mở, đỉnh, đáy).
 *
 * Đơn vị trả về giống Entrade: giá cổ phiếu tính bằng nghìn đồng, chỉ số tính bằng điểm, thời gian tính bằng giây.
 */

export type OhlcKind = 'stock' | 'index';
export type OhlcResolution = '1' | '5' | '15' | '1H' | '1D';

export interface Ohlc {
  t: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
  source: 'entrade' | 'vietcap';
}

export interface OhlcRequest {
  kind: OhlcKind;
  symbol: string;
  /** Giây; 0 = toàn bộ lịch sử */
  from: number;
  to: number;
  resolution: OhlcResolution;
  timeoutMs?: number;
}

const ENTRADE_TIMEOUT_MS = 3500;
const VIETCAP_TIMEOUT_MS = 7000;

// ── Cầu dao: Entrade lỗi liên tiếp thì bỏ qua một lúc để người dùng khỏi chờ hết thời gian ở mỗi yêu cầu ──
const FIRST_PAUSE_MS = 60_000;
const MAX_PAUSE_MS = 10 * 60_000;
let failures = 0;
let pause = FIRST_PAUSE_MS;
let pausedUntil = 0;

function entradeFailed(error: string) {
  failures++;
  // Các yêu cầu chạy song song cùng lỗi thì chỉ tính một lần mở cầu dao
  if (failures < 2 || Date.now() < pausedUntil) return;
  pausedUntil = Date.now() + pause;
  console.warn(`[nến] Entrade lỗi (${error}), dùng Vietcap trong ${pause / 1000}s`);
  pause = Math.min(pause * 2, MAX_PAUSE_MS);
}

function entradeWorked() {
  failures = 0;
  pause = FIRST_PAUSE_MS;
  pausedUntil = 0;
}

/**
 * Vài phiên của Entrade (27/12/2022, 07/04/2023) có hai nến ngày: một nến dở dang và một nến đủ phiên.
 * Gộp lại còn một: giá mở của nến đầu, đỉnh/đáy của cả hai, giá đóng và khối lượng của nến đủ phiên
 * (khối lượng nến đủ phiên khớp Vietcap, nên không cộng dồn).
 */
export function mergeSameDayBars(d: Ohlc): Ohlc {
  const dayOf = (sec: number) => Math.floor((sec + 7 * 3600) / 86400);
  let dup = false;
  for (let i = 1; i < d.t.length && !dup; i++) dup = dayOf(d.t[i]) === dayOf(d.t[i - 1]);
  if (!dup) return d;

  const out: Ohlc = { t: [], o: [], h: [], l: [], c: [], v: [], source: d.source };
  for (let i = 0; i < d.t.length; i++) {
    const last = out.t.length - 1;
    if (last >= 0 && dayOf(out.t[last]) === dayOf(d.t[i])) {
      out.h[last] = Math.max(out.h[last], d.h[i]);
      out.l[last] = Math.min(out.l[last], d.l[i]);
      if ((d.v[i] || 0) >= (out.v[last] || 0)) {
        out.c[last] = d.c[i];
        out.v[last] = d.v[i];
      }
      continue;
    }
    out.t.push(d.t[i]);
    out.o.push(d.o[i]);
    out.h.push(d.h[i]);
    out.l.push(d.l[i]);
    out.c.push(d.c[i]);
    out.v.push(d.v[i]);
  }
  return out;
}

async function fromEntrade(r: OhlcRequest): Promise<Ohlc | null> {
  if (Date.now() < pausedUntil) return null;
  try {
    const res = await fetch(
      `https://services.entrade.com.vn/chart-api/v2/ohlcs/${r.kind}?from=${r.from}&to=${r.to}&symbol=${encodeURIComponent(r.symbol)}&resolution=${r.resolution}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(r.timeoutMs ?? ENTRADE_TIMEOUT_MS),
      }
    );
    if (!res.ok) {
      if (res.status >= 500 || res.status === 429 || res.status === 403) entradeFailed(`HTTP ${res.status}`);
      return null;
    }
    const d = await res.json();
    entradeWorked();
    if (!Array.isArray(d?.t) || !d.t.length) return null;
    const bars: Ohlc = { t: d.t, o: d.o, h: d.h, l: d.l, c: d.c, v: d.v ?? d.t.map(() => 0), source: 'entrade' };
    return r.resolution === '1D' ? mergeSameDayBars(bars) : bars;
  } catch (e) {
    entradeFailed((e as Error).name);
    return null;
  }
}

const VIETCAP_INDEX: Record<string, string> = {
  VNINDEX: 'VNINDEX',
  VN30: 'VN30',
  HNX: 'HNXIndex',
  HNX30: 'HNX30',
  UPCOM: 'HNXUpcomIndex',
};

/** Số nến cần xin để phủ khoảng thời gian (khoảng 5 phiên mỗi 7 ngày; một phiên khoảng 255 phút, 5 nến giờ) */
export function vietcapCountBack(from: number, to: number, resolution: OhlcResolution): number {
  const days = Math.max(1, Math.ceil((to - from) / 86400));
  const sessions = Math.ceil(days * 0.72) + 2;
  if (resolution === '1D') return from <= 0 ? 10_000 : Math.min(10_000, sessions + 8);
  if (resolution === '1H') return Math.min(6_000, sessions * 6);
  return Math.min(15_000, sessions * 260);
}

/** Đổi phản hồi gap-chart của Vietcap sang dạng Entrade, gộp nến 5/15 phút từ nến 1 phút */
export function mapVietcapChart(item: unknown, r: Pick<OhlcRequest, 'kind' | 'from' | 'to' | 'resolution'>): Ohlc | null {
  const d = item as Partial<Record<'t' | 'o' | 'h' | 'l' | 'c' | 'v', (number | string)[]>> | undefined;
  if (!d?.t || !d.o || !d.h || !d.l || !d.c) return null;
  const scale = r.kind === 'index' ? 1 : 0.001;
  const price = (v: number | string) => Number((Number(v) * scale).toFixed(2));
  const bucket = r.resolution === '5' ? 300 : r.resolution === '15' ? 900 : 0;
  const out: Ohlc = { t: [], o: [], h: [], l: [], c: [], v: [], source: 'vietcap' };

  for (let i = 0; i < d.t.length; i++) {
    const raw = Number(d.t[i]);
    const time = bucket ? Math.floor(raw / bucket) * bucket : raw;
    if (time < r.from || raw > r.to + 86400) continue;
    const high = price(d.h[i]);
    const low = price(d.l[i]);
    const close = price(d.c[i]);
    const volume = Number(d.v?.[i] || 0);
    const last = out.t.length - 1;
    if (bucket && last >= 0 && out.t[last] === time) {
      out.h[last] = Math.max(out.h[last], high);
      out.l[last] = Math.min(out.l[last], low);
      out.c[last] = close;
      out.v[last] += volume;
      continue;
    }
    out.t.push(time);
    out.o.push(price(d.o[i]));
    out.h.push(high);
    out.l.push(low);
    out.c.push(close);
    out.v.push(volume);
  }
  return out;
}

async function fromVietcap(r: OhlcRequest): Promise<Ohlc | null> {
  const symbol = r.kind === 'index' ? VIETCAP_INDEX[r.symbol] ?? r.symbol : r.symbol;
  const timeFrame = r.resolution === '1D' ? 'ONE_DAY' : r.resolution === '1H' ? 'ONE_HOUR' : 'ONE_MINUTE';
  // Thử lại một lần: khi quét cả thị trường, vài yêu cầu có thể bị từ chối tạm thời
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Referer: 'https://trading.vietcap.com.vn/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
        body: JSON.stringify({ timeFrame, symbols: [symbol], to: r.to + 86400, countBack: vietcapCountBack(r.from, r.to, r.resolution) }),
        cache: 'no-store',
        signal: AbortSignal.timeout(VIETCAP_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (!Array.isArray(json)) continue;
      // Mảng rỗng = nguồn trả lời được nhưng không có dữ liệu cho mã này
      return mapVietcapChart(json[0], r) ?? { t: [], o: [], h: [], l: [], c: [], v: [], source: 'vietcap' };
    } catch {
      // thử lại
    }
  }
  return null;
}

/** Trả null khi cả hai nguồn đều không trả lời; `t` rỗng khi không có nến trong khoảng yêu cầu */
export async function fetchOhlc(request: OhlcRequest): Promise<Ohlc | null> {
  return (await fromEntrade(request)) ?? fromVietcap(request);
}
