/**
 * Gọi API dữ liệu thị trường của DNSE (chỉ GET), ký bằng DNSE_API_KEY + DNSE_API_SECRET. CHỈ DÙNG Ở MÁY CHỦ.
 * Chữ ký theo SDK chính thức dnse-tech/openapi-sdk: HMAC-SHA256 trên "(request-target)", "date" và "nonce".
 * Giới hạn mỗi giờ theo từng địa chỉ: khớp lệnh và sổ lệnh 10.000, thông tin mã (secdef) 1.000.
 */
import crypto from 'crypto';

const BASE = 'https://openapi.dnse.com.vn';
const API_VERSION = '2026-07-23';

/**
 * Ngắt mạch: API DNSE không phản hồi (ví dụ máy chủ Vercel không kết nối được) thì bỏ qua một lúc,
 * để nguồn dự phòng trả lời ngay thay vì mỗi yêu cầu phải chờ hết giờ.
 */
const FAILURES_TO_OPEN = 2;
/** Lần ngắt đầu 5 phút; vẫn không kết nối được thì lâu gấp đôi, tối đa 1 giờ */
const OPEN_MS = 5 * 60_000;
const MAX_OPEN_MS = 60 * 60_000;
let failures = 0;
let openUntil = 0;
let openedTimes = 0;

export const isDnseRestDown = () => Date.now() < openUntil;

export const hasDnseKeys = () => Boolean(process.env.DNSE_API_KEY?.trim() && process.env.DNSE_API_SECRET?.trim());

/** Lỗi hoặc thiếu khoá → null, nơi gọi tự chuyển sang nguồn dự phòng */
export async function dnseGet<T>(path: string, query: Record<string, string | number> = {}, timeoutMs = 1800): Promise<T | null> {
  if (isDnseRestDown()) return null;
  const apiKey = process.env.DNSE_API_KEY?.trim();
  const apiSecret = process.env.DNSE_API_SECRET?.trim();
  if (!apiKey || !apiSecret) return null;
  const date = new Date().toUTCString().replace('GMT', '+0000');
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const signature = encodeURIComponent(
    crypto.createHmac('sha256', apiSecret).update(`(request-target): get ${path}\ndate: ${date}\nnonce: ${nonce}`).digest('base64')
  );
  const search = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString();
  try {
    const res = await fetch(`${BASE}${path}${search ? `?${search}` : ''}`, {
      headers: {
        Date: date,
        'X-Signature': `Signature keyId="${apiKey}",algorithm="hmac-sha256",headers="(request-target) date",signature="${signature}",nonce="${nonce}"`,
        'x-api-key': apiKey,
        version: API_VERSION,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    failures = 0; // máy chủ có trả lời, kể cả khi báo lỗi
    openedTimes = 0;
    if (!res.ok) {
      console.error('[dnse rest]', path, res.status);
      return null;
    }
    return (await res.json()) as T;
  } catch (error) {
    // Các yêu cầu đang bay song song cùng lỗi chỉ tính một lần ngắt
    if (!isDnseRestDown() && ++failures >= FAILURES_TO_OPEN) {
      openUntil = Date.now() + Math.min(OPEN_MS * 2 ** openedTimes++, MAX_OPEN_MS);
      // Hết thời gian ngắt, một lần lỗi nữa là ngắt lại ngay
      failures = FAILURES_TO_OPEN - 1;
      const cause = (error as { cause?: { code?: string } }).cause?.code || (error as Error).name;
      console.error('[dnse rest] không kết nối được, tạm dùng nguồn dự phòng:', cause);
    }
    return null;
  }
}
