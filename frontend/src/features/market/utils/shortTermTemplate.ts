/**
 * Template giao dịch ngắn hạn (vài tuần) và đánh giá xu hướng dài hạn từ nến ngày.
 *
 * MUA (đo tại giá đóng cửa, mua giá mở cửa phiên kế tiếp):
 *   1) Xu hướng tăng: giá > MA50 > MA200
 *   2) Đóng cửa vượt đỉnh cao nhất 20 phiên trước đó
 *   3) RSI14 > 70
 *   4) Khối lượng ≥ 1,5 lần trung bình 20 phiên
 *   5) (cổ phiếu VN) VN-Index trên MA200
 * BÁN: thủng giá mua 7% (cắt ngay), hoặc đóng cửa dưới MA20. Không chốt lời ở mức cố định.
 * T+2: phiên mua + 2 phiên mới bán được.
 *
 * Kiểm chứng 29/11/2026: 153 mã thanh khoản, nến ngày 2017–27/11/2026 (Entrade), phí 0,4%/lệnh,
 * bỏ lệnh khi phiên mua trắng bên bán, mỗi mã chỉ một lệnh một lúc.
 *  - Template trên: 1.465 lệnh, TB +4,03%/lệnh, thắng 41% (lãi TB +17,8%, lỗ TB −5,7%), giữ TB 16,6 phiên,
 *    0,242%/phiên giữ; 9/10 năm dương (2018 −0,6%, 2022 +0,3%, 2026 +0,4%). Lệnh tệ nhất −18% (nhảy giá).
 *  - Đối chứng cùng cách bán: mọi cổ phiếu-phiên 0,035%/phiên; chỉ cần xu hướng tăng 0,125%/phiên (6/10 năm).
 *  (Các dòng so sánh bên dưới đo với giới hạn giữ 60 phiên, hiếm khi chạm.)
 *  - Bỏ điều kiện khối lượng: 0,215%/phiên, 8/10 năm. Bỏ RSI>70: 0,161%/phiên, 7/10 năm.
 *  - Bỏ cổng VN-Index: 0,231%/phiên, 8/10 năm.
 *  - Cách bán khác (cùng điểm mua): chốt +15% kém hơn (+1,7%/lệnh); dưới MA10 bán quá sớm (+2,3%);
 *    SuperTrend đổi chiều hoặc dừng lỗ kéo 10% lãi/lệnh cao hơn (+5,1%/+4,6%) nhưng giữ 25 phiên, lãi/phiên thấp hơn.
 *    Cắt lỗ 5% thay 7%: kém hơn.
 * Chỉ báo đã đo và KHÔNG dùng được cho ngắn hạn (vượt trội so với rổ ≈ 0 hoặc âm, không ổn định qua các năm):
 * MACD cắt lên, MA10 cắt MA20, Bollinger co hẹp rồi bứt lên (âm), SuperTrend đổi sang tăng, nổ khối lượng đơn lẻ,
 * vượt đỉnh 20 phiên khi chưa có xu hướng tăng. Mua chỉnh nhịp (RSI2 < 10 trong xu hướng tăng) có lợi thế nhỏ
 * ở 5–10 phiên nhưng kém template này.
 *
 * Dài hạn (2–6 tháng, vượt trội so với rổ): xu hướng đủ (MA50 > MA150 > MA200, giá trên cả ba, MA200 đi lên) +1,4/+1,9 điểm,
 * 9/10 năm; thêm RS ≥ 70: +2,0/+3,0, 10/10 năm ở 3 tháng; cách đỉnh 52 tuần ≤ 10%: +1,5 điểm, 9/10 năm.
 * Đà 12 tháng cao một mình đổi chiều sau 2022 (−3,5 điểm ở 6 tháng) nên không dùng riêng.
 *
 * Hạn chế: rổ là mã còn thanh khoản hôm nay; tham số là mức phổ biến, không tối ưu, nhưng đã thử nhiều biến thể
 * trên cùng dữ liệu. Chưa kiểm chứng cho crypto, cổ phiếu Mỹ, vàng, dầu.
 */

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export const ST_BREAKOUT_LOOKBACK = 20;
export const ST_RSI_MIN = 70;
export const ST_VOLUME_MULT = 1.5;
export const ST_STOP_PCT = 7;
/** Phiên mua + 2 phiên mới bán được */
const T_PLUS = 2;

const sma = (a: number[], n: number): number[] => {
  const r = Array<number>(a.length).fill(NaN);
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    s += a[i];
    if (i >= n) s -= a[i - n];
    if (i >= n - 1) r[i] = s / n;
  }
  return r;
};

/** RSI kiểu Wilder */
function rsi(c: number[], n = 14): number[] {
  const r = Array<number>(c.length).fill(NaN);
  let g = 0;
  let l = 0;
  for (let i = 1; i < c.length; i++) {
    const ch = c[i] - c[i - 1];
    const up = Math.max(ch, 0);
    const dn = Math.max(-ch, 0);
    if (i <= n) {
      g += up / n;
      l += dn / n;
      if (i < n) continue;
    } else {
      g = (g * (n - 1) + up) / n;
      l = (l * (n - 1) + dn) / n;
    }
    r[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return r;
}

const priorHigh = (h: number[], i: number, n: number) => {
  let m = -Infinity;
  for (let k = i - n; k < i; k++) m = Math.max(m, h[k]);
  return m;
};

export interface StCondition {
  key: 'trend' | 'breakout' | 'rsi' | 'volume' | 'market';
  ok: boolean | null;
  /** Giá trị hiện tại, mức cần đạt */
  value: number | null;
  need: number | null;
}

export interface StTrade {
  entryTime: number;
  entry: number;
  stop: number;
  exitTime: number | null;
  exit: number | null;
  /** % sau phí 0,4% (lệnh đang mở: tính theo giá đóng cửa gần nhất, chưa trừ phí) */
  pct: number;
}

export type StStatus = 'SIGNAL' | 'HOLD' | 'WATCH' | 'NO_TREND' | 'NO_DATA';

export interface StEvaluation {
  status: StStatus;
  time: number;
  close: number;
  conditions: StCondition[];
  ma20: number;
  /** Lệnh theo template đang mở (nếu tín hiệu gần nhất còn hiệu lực) */
  open: StTrade | null;
  last: StTrade | null;
  /** Số lệnh template từng phát trên mã này trong dữ liệu */
  history: { n: number; win: number; avg: number } | null;
}

const dayKey = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 10);

/** Ngày → VN-Index đóng cửa trên MA200 */
function marketGate(market: Candle[]): Map<string, boolean> {
  const c = market.map((x) => x.close);
  const m = sma(c, 200);
  const out = new Map<string, boolean>();
  market.forEach((x, i) => {
    if (Number.isFinite(m[i])) out.set(dayKey(x.time), c[i] > m[i]);
  });
  return out;
}

/**
 * Đánh giá template ngắn hạn tại phiên cuối. `market`: nến VN-Index để áp điều kiện 5 (bỏ qua với tài sản ngoài VN).
 * Lệnh trong quá khứ mô phỏng đúng quy tắc trên, kể cả điều kiện thị trường theo từng ngày.
 */
export function evaluateShortTerm(candles: Candle[], market: Candle[] | null = null): StEvaluation {
  const n = candles.length;
  const empty: StEvaluation = {
    status: 'NO_DATA', time: candles[n - 1]?.time ?? 0, close: candles[n - 1]?.close ?? 0,
    conditions: [], ma20: NaN, open: null, last: null, history: null,
  };
  if (n < 220) return empty;

  const o = candles.map((x) => x.open);
  const h = candles.map((x) => x.high);
  const l = candles.map((x) => x.low);
  const c = candles.map((x) => x.close);
  const v = candles.map((x) => x.volume);
  const m20 = sma(c, 20);
  const m50 = sma(c, 50);
  const m200 = sma(c, 200);
  const v20 = sma(v, 20);
  const r14 = rsi(c);

  const gate = market && market.length > 200 ? marketGate(market) : null;
  const gateAt = (i: number) => (gate ? gate.get(dayKey(candles[i].time)) ?? false : true);
  const trendAt = (i: number) => c[i] > m50[i] && m50[i] > m200[i];
  const signalAt = (i: number) =>
    trendAt(i) &&
    c[i] > priorHigh(h, i, ST_BREAKOUT_LOOKBACK) &&
    r14[i] > ST_RSI_MIN &&
    v[i] >= ST_VOLUME_MULT * v20[i] &&
    gateAt(i);

  // Mô phỏng lệnh theo đúng quy tắc
  const trades: StTrade[] = [];
  let i = 200;
  while (i < n - 1) {
    if (!signalAt(i)) {
      i++;
      continue;
    }
    const e = i + 1;
    if (o[e] === h[e] && h[e] === l[e] && o[e] > c[i]) {
      i++;
      continue; // trần trắng bên bán, không mua được
    }
    const entry = o[e];
    const stop = entry * (1 - ST_STOP_PCT / 100);
    let out = -1;
    let outPx = NaN;
    for (let j = e + T_PLUS; j < n; j++) {
      if (l[j] <= stop) {
        out = j;
        outPx = Math.min(o[j], stop);
        break;
      }
      if (c[j] < m20[j]) {
        out = j;
        outPx = c[j];
        break;
      }
    }
    trades.push({
      entryTime: candles[e].time,
      entry,
      stop,
      exitTime: out >= 0 ? candles[out].time : null,
      exit: out >= 0 ? outPx : null,
      pct: out >= 0 ? (outPx / entry - 1) * 100 - 0.4 : (c[n - 1] / entry - 1) * 100,
    });
    if (out < 0) break;
    i = out + 1;
  }

  const k = n - 1;
  const hi20 = priorHigh(h, k, ST_BREAKOUT_LOOKBACK);
  const conditions: StCondition[] = [
    { key: 'trend', ok: trendAt(k), value: c[k], need: Math.max(m50[k], m200[k]) },
    { key: 'breakout', ok: c[k] > hi20, value: c[k], need: hi20 },
    { key: 'rsi', ok: r14[k] > ST_RSI_MIN, value: r14[k], need: ST_RSI_MIN },
    { key: 'volume', ok: v[k] >= ST_VOLUME_MULT * v20[k], value: v[k], need: ST_VOLUME_MULT * v20[k] },
  ];
  if (gate && market) {
    // Phiên hiện tại có thể chưa có nến chỉ số: dùng phiên chỉ số gần nhất
    const mk = market.length - 1;
    const mc = market.map((x) => x.close);
    const mm = sma(mc, 200)[mk];
    conditions.push({ key: 'market', ok: mc[mk] > mm, value: mc[mk], need: mm });
  }

  const last = trades[trades.length - 1] ?? null;
  const open = last && last.exitTime === null ? last : null;
  const closed = trades.filter((t) => t.exitTime !== null);
  const allOk = conditions.every((x) => x.ok);

  return {
    status: open ? 'HOLD' : allOk ? 'SIGNAL' : trendAt(k) ? 'WATCH' : 'NO_TREND',
    time: candles[k].time,
    close: c[k],
    conditions,
    ma20: m20[k],
    open,
    last,
    history: closed.length
      ? {
          n: closed.length,
          win: Math.round((100 * closed.filter((t) => t.pct > 0).length) / closed.length),
          avg: closed.reduce((s, t) => s + t.pct, 0) / closed.length,
        }
      : null,
  };
}

export type LtVerdict = 'STRONG' | 'UP' | 'MIXED' | 'DOWN' | 'NO_DATA';

export interface LtEvaluation {
  verdict: LtVerdict;
  ma50: number;
  ma150: number;
  ma200: number;
  ma200Rising: boolean;
  /** % so với đỉnh 52 tuần (âm = dưới đỉnh) */
  fromHigh: number;
  /** % so với đáy 52 tuần */
  fromLow: number;
  perf: { m1: number | null; m3: number | null; y1: number | null };
}

/** Xu hướng dài hạn theo các chỉ báo đã kiểm chứng (xem đầu file) */
export function evaluateLongTerm(candles: Candle[]): LtEvaluation {
  const n = candles.length;
  const c = candles.map((x) => x.close);
  const perfAt = (s: number) => (n > s ? (c[n - 1] / c[n - 1 - s] - 1) * 100 : null);
  const base = {
    ma50: NaN, ma150: NaN, ma200: NaN, ma200Rising: false, fromHigh: NaN, fromLow: NaN,
    perf: { m1: perfAt(21), m3: perfAt(63), y1: perfAt(250) },
  };
  if (n < 221) return { verdict: 'NO_DATA', ...base };
  const k = n - 1;
  const m50 = sma(c, 50)[k];
  const m150 = sma(c, 150)[k];
  const m200s = sma(c, 200);
  const m200 = m200s[k];
  const rising = m200 > m200s[k - 20];
  const win = candles.slice(-250);
  const hi = Math.max(...win.map((x) => x.high));
  const lo = Math.min(...win.map((x) => x.low));
  const fromHigh = (c[k] / hi - 1) * 100;
  const full = c[k] > m50 && m50 > m150 && m150 > m200 && rising;
  const verdict: LtVerdict =
    full && fromHigh >= -10 ? 'STRONG' : full || (c[k] > m200 && rising) ? 'UP' : c[k] < m200 && !rising ? 'DOWN' : 'MIXED';
  return { ...base, verdict, ma50: m50, ma150: m150, ma200: m200, ma200Rising: rising, fromHigh, fromLow: (c[k] / lo - 1) * 100 };
}
