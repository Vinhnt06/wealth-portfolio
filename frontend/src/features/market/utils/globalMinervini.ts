/**
 * Đo 8 tiêu chí Trend Template của Minervini cho tài sản quốc tế (chỉ để xem, không đưa vào bộ lọc).
 * Tiêu chí 1–7 giống hệt bộ lọc VN (evaluateMinerviniCriteria, cùng cách tính độ dốc MA200 và đỉnh/đáy 52 tuần).
 * Tiêu chí 8: không có rổ để xếp hạng RS 1–99, nên thay bằng "sức mạnh giá kiểu IBD (40% quý gần nhất + 20% mỗi
 * quý trước) cao hơn mã so sánh" (S&P 500 hoặc Bitcoin). Crypto giao dịch 7 ngày/tuần nên một năm = 365 nến.
 * Chưa kiểm chứng trên dữ liệu ngoài Việt Nam.
 */
import { calcStrictSMA, evaluateMinerviniCriteria, MINERVINI_8_CRITERIA_META } from './minerviniEvaluator';

export interface OhlcCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface GlobalCriterion {
  label: string;
  ok: boolean | null;
  detail: string;
}

export interface GlobalMinervini {
  criteria: GlobalCriterion[];
  passed: number;
  /** Số tiêu chí đo được (7 khi không có mã so sánh) */
  measurable: number;
}

/** Sức mạnh giá kiểu IBD theo số nến một năm */
function ibdScore(closes: number[], barsPerYear: number): number | null {
  const n = closes.length;
  const q = Math.round(barsPerYear / 4);
  if (n <= q * 4) return null;
  const roc = (k: number) => closes[n - 1] / closes[n - 1 - k] - 1;
  return 0.4 * roc(q) + 0.2 * roc(2 * q) + 0.2 * roc(3 * q) + 0.2 * roc(4 * q);
}

const pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1).replace('.', ',')}%`;

export function measureGlobalMinervini(
  candles: OhlcCandle[],
  opts: { barsPerYear?: number; benchmark?: OhlcCandle[] | null; benchmarkLabel?: string } = {}
): GlobalMinervini | null {
  const n = candles.length;
  if (n < 222) return null;
  const year = opts.barsPerYear ?? 252;
  const closes = candles.map((c) => c.close);
  const price = closes[n - 1];
  const sma50 = calcStrictSMA(closes, 50);
  const sma150 = calcStrictSMA(closes, 150);
  const sma200 = calcStrictSMA(closes, 200);
  const sma200Past = calcStrictSMA(closes, 200, n - 1 - 22);
  const sma200Mid = calcStrictSMA(closes, 200, n - 1 - 11);
  const sma200SlopeUp = sma200 > 0 && sma200Past > 0 && sma200 > sma200Past && sma200 >= sma200Mid * 0.999;
  const win = candles.slice(-Math.min(year, n));
  const high52W = Math.max(...win.map((c) => c.high));
  const low52W = Math.min(...win.map((c) => c.low));

  const own = ibdScore(closes, year);
  const bench = opts.benchmark && opts.benchmark.length ? ibdScore(opts.benchmark.map((c) => c.close), year) : null;
  const rsOk = own !== null && bench !== null ? own > bench : null;

  const ev = evaluateMinerviniCriteria({
    priceK: price,
    sma50,
    sma150,
    sma200,
    sma200SlopeUp,
    high52W,
    low52W,
    rsRating: rsOk ? 99 : 0,
  });
  const failed = new Set(ev.failedCriteria);
  const okAt = (i: number) => !failed.has(MINERVINI_8_CRITERIA_META[i].shortLabel);
  const f = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: price < 10 ? 4 : 2 });

  const criteria: GlobalCriterion[] = [
    { label: 'Giá trên MA150 và MA200', ok: okAt(0), detail: `${f(price)} / ${f(sma150)} / ${f(sma200)}` },
    { label: 'MA150 trên MA200', ok: okAt(1), detail: `${f(sma150)} / ${f(sma200)}` },
    { label: 'MA200 đi lên ít nhất 1 tháng', ok: okAt(2), detail: `MA200 1 tháng trước ${f(sma200Past)}` },
    { label: 'MA50 trên MA150 và MA200', ok: okAt(3), detail: `MA50 ${f(sma50)}` },
    { label: 'Giá trên MA50', ok: okAt(4), detail: `${f(price)} / ${f(sma50)}` },
    { label: 'Cao hơn đáy 52 tuần ít nhất 30%', ok: okAt(5), detail: `${pct(price / low52W - 1)} so với đáy ${f(low52W)}` },
    { label: 'Cách đỉnh 52 tuần không quá 25%', ok: okAt(6), detail: `${pct(price / high52W - 1)} so với đỉnh ${f(high52W)}` },
    {
      label: opts.benchmarkLabel ? `Sức mạnh giá hơn ${opts.benchmarkLabel} (thay RS)` : 'RS (không có mã so sánh)',
      ok: rsOk,
      detail: own !== null && bench !== null ? `${pct(own)} so với ${pct(bench)}` : 'Không đo được',
    },
  ];
  const measured = criteria.filter((c) => c.ok !== null);
  return { criteria, passed: measured.filter((c) => c.ok).length, measurable: measured.length };
}
