/**
 * Nối giá cũ vào lịch sử biểu đồ. Nến Entrade (DNSE) chỉ có từ một mốc nhất định (đo ngày 30/11/2026):
 * cổ phiếu từ 20/03/2012, VN30/HNX/HNX30 từ 11/05/2020. Phần cũ hơn lấy từ Vietcap, rồi nhân theo tỷ lệ
 * giá hai nguồn ở đoạn trùng nhau đầu tiên vì cách điều chỉnh cổ tức khác nhau (đã thấy lệch tới 5%).
 */

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Nến Entrade đầu tiên rơi trước mốc này tức là bị cắt ở giới hạn của nguồn, không phải do mã mới niêm yết */
const STOCK_FLOOR = '2012-05-01';
const INDEX_FLOOR: Record<string, string> = { VN30: '2020-06-01', HNX: '2020-06-01', HNX30: '2020-06-01' };

/** Số ngày lịch của đoạn trùng giữ lại sau mốc để tính tỷ lệ ghép */
const OVERLAP_DAYS = 90;
const OVERLAP_SAMPLES = 20;

const day = (sec: number) => new Date((sec + 7 * 3600) * 1000).toISOString().slice(0, 10);

const floorOf = (symbol: string, isIndex: boolean) => (isIndex ? INDEX_FLOOR[symbol] : STOCK_FLOOR);

/** Chuỗi bắt đầu ở `firstTime` có khả năng còn giá cũ hơn ở nguồn khác không */
export function needsOlderHistory(symbol: string, isIndex: boolean, firstTime: number): boolean {
  const floor = floorOf(symbol, isIndex);
  return !!floor && day(firstTime) < floor;
}

/** Chỉ giữ phần dùng để ghép: trước mốc, cộng đoạn trùng để tính tỷ lệ */
export function trimOlderCandles(symbol: string, isIndex: boolean, candles: Candle[]): Candle[] {
  const floor = floorOf(symbol, isIndex);
  if (!floor) return [];
  const limit = Date.parse(`${floor}T00:00:00Z`) / 1000 + OVERLAP_DAYS * 86400;
  return candles.filter((c) => c.time < limit);
}

/**
 * Ghép các nến của `older` trước nến đầu tiên của `primary`.
 * Trả `primary` nguyên vẹn nếu không có đoạn trùng để đối chiếu hoặc tỷ lệ giá bất thường (sai đơn vị, sai mã).
 */
export function joinOlderHistory(primary: Candle[], older: Candle[]): { candles: Candle[]; joinedBefore: string | null } {
  const unchanged = { candles: primary, joinedBefore: null };
  if (!primary.length || !older.length) return unchanged;

  const firstDay = day(primary[0].time);
  const olderByDay = new Map(older.map((c) => [day(c.time), c]));
  const ratios: number[] = [];
  for (const c of primary) {
    const match = olderByDay.get(day(c.time));
    if (match && match.close > 0 && c.close > 0) ratios.push(c.close / match.close);
    if (ratios.length >= OVERLAP_SAMPLES) break;
  }
  if (!ratios.length) return unchanged;
  ratios.sort((a, b) => a - b);
  const ratio = ratios[Math.floor(ratios.length / 2)];
  if (!(ratio > 0.8 && ratio < 1.25)) return unchanged;

  const scale = (v: number) => Number((v * ratio).toFixed(2));
  const head: Candle[] = [];
  let lastDay = '';
  for (const c of [...older].sort((a, b) => a.time - b.time)) {
    const d = day(c.time);
    if (d >= firstDay || d === lastDay || !(c.close > 0)) continue;
    lastDay = d;
    const open = c.open > 0 ? c.open : c.close;
    // Dữ liệu cũ đôi chỗ có đỉnh/đáy không bao được giá mở/đóng
    const high = Math.max(c.high, open, c.close);
    const low = Math.min(c.low > 0 ? c.low : open, open, c.close);
    head.push({ time: c.time, open: scale(open), high: scale(high), low: scale(low), close: scale(c.close), volume: c.volume });
  }
  return head.length ? { candles: [...head, ...primary], joinedBefore: firstDay } : unchanged;
}
