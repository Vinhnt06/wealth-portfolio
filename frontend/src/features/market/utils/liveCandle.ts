/**
 * Ghép giá trực tiếp vào nến cuối của biểu đồ ngày/tuần/tháng/quý/nửa năm.
 * Nến gộp phải được cập nhật khi phiên mới còn nằm trong cùng kỳ, không mọc thêm một nến ngày riêng lẻ.
 * Ngày viết dạng YYYY-MM-DD theo giờ Việt Nam.
 */

export type PeriodResolution = '1D' | '1W' | '1M' | '3M' | '6M';

export const isPeriodResolution = (r: string): r is PeriodResolution => ['1D', '1W', '1M', '3M', '6M'].includes(r);

export interface LiveBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LiveBarState {
  /** `${mã}_${khung}` của dữ liệu đã nạp, để giá của mã khác không ghi vào nến này */
  key: string;
  bar: LiveBar;
  /** Phiên mới nhất đã tính vào nến và khối lượng của riêng phiên đó */
  day: string;
  dayVolume: number;
}

export interface LiveQuote {
  /** Giá theo đơn vị của biểu đồ (nghìn đồng) */
  price: number;
  open?: number;
  high?: number;
  low?: number;
  /** Khối lượng luỹ kế của phiên (không phải khối lượng một lệnh) */
  dayVolume: number;
  /** Ngày khớp do nguồn cung cấp, nếu có */
  eventDay?: string;
}

const OPEN_MINUTE = 9 * 60;

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** Thời điểm đặt cho nến mới: nến tuần lấy thứ Hai (giống máy chủ), còn lại lấy phiên đầu tiên của kỳ */
export function periodStart(day: string, resolution: PeriodResolution): string {
  if (resolution !== '1W') return day;
  const t = Date.parse(`${day}T00:00:00Z`) - ((weekday(day) + 6) % 7) * 86400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function periodKey(day: string, resolution: PeriodResolution): string {
  if (resolution === '1D' || resolution === '1W') return periodStart(day, resolution);
  const year = day.slice(0, 4);
  const month = Number(day.slice(5, 7));
  if (resolution === '1M') return day.slice(0, 7);
  return resolution === '3M' ? `${year}-Q${Math.ceil(month / 3)}` : `${year}-H${Math.ceil(month / 6)}`;
}

/** Đỉnh/đáy phiên chỉ dùng khi hợp lý so với giá đang khớp */
const near = (v: number | undefined, price: number) => (v && v > 0 && Math.abs(v / price - 1) < 0.25 ? v : price);

/** Trả trạng thái nến mới, hoặc null nếu giá này không được phép ghi (ngoài ngày giao dịch, dữ liệu phiên cũ) */
export function applyLiveQuote(
  state: LiveBarState,
  quote: LiveQuote,
  now: { day: string; minutes: number },
  resolution: PeriodResolution
): LiveBarState | null {
  const { price } = quote;
  const dow = weekday(now.day);
  if (!(price > 0) || dow === 0 || dow === 6 || now.minutes < OPEN_MINUTE) return null;
  if (quote.eventDay && quote.eventDay !== now.day) return null;
  if (now.day < state.day) return null;

  const newDay = now.day !== state.day;
  // Phiên mới mà khối lượng bằng 0 hoặc y hệt phiên trước thì là bảng giá chưa đổi (đầu phiên, ngày nghỉ lễ)
  if (newDay && (!(quote.dayVolume > 0) || quote.dayVolume === state.dayVolume)) return null;

  const high = Math.max(price, near(quote.high, price));
  const low = Math.min(price, near(quote.low, price));

  if (newDay && periodKey(now.day, resolution) !== periodKey(state.day, resolution)) {
    const open = near(quote.open, price);
    return {
      key: state.key,
      day: now.day,
      dayVolume: quote.dayVolume,
      bar: {
        time: periodStart(now.day, resolution),
        open,
        high: Math.max(high, open),
        low: Math.min(low, open),
        close: price,
        volume: quote.dayVolume,
      },
    };
  }

  // Cùng kỳ: khối lượng nến = các phiên trước + phiên đang chạy
  const earlier = newDay ? state.bar.volume : Math.max(0, state.bar.volume - state.dayVolume);
  const dayVolume = newDay ? quote.dayVolume : Math.max(state.dayVolume, quote.dayVolume);
  return {
    key: state.key,
    day: now.day,
    dayVolume,
    bar: {
      ...state.bar,
      high: Math.max(state.bar.high, high),
      low: Math.min(state.bar.low, low),
      close: price,
      volume: earlier + dayVolume,
    },
  };
}

/**
 * Nến cuối còn đang chạy (chưa chốt giá đóng cửa) hay không. Tín hiệu trên nến này có thể mất khi giá đổi,
 * nên chỉ coi là "chờ đóng cửa". Nến ngày chốt sau 15:00; nến tuần chốt sau 15:00 thứ Sáu;
 * nến tháng/quý/nửa năm coi như còn chạy suốt kỳ.
 */
export function isBarStillOpen(time: unknown, resolution: string): boolean {
  if (typeof time !== 'string' || !isPeriodResolution(resolution)) return false;
  const nowVn = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  if (periodKey(today, resolution) !== periodKey(time, resolution)) return false;
  const dow = nowVn.getDay();
  const afterClose = nowVn.getHours() * 60 + nowVn.getMinutes() >= 15 * 60;
  if (resolution === '1D') return dow !== 0 && dow !== 6 && !afterClose;
  if (resolution === '1W') return !(dow === 0 || dow === 6 || (dow === 5 && afterClose));
  return true;
}
