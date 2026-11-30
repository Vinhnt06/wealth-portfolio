/**
 * Gọi API dữ liệu thị trường của DNSE (chỉ GET), ký bằng DNSE_API_KEY + DNSE_API_SECRET. CHỈ DÙNG Ở MÁY CHỦ.
 * Chữ ký theo SDK chính thức dnse-tech/openapi-sdk: HMAC-SHA256 trên "(request-target)", "date" và "nonce".
 * Giới hạn mỗi giờ theo từng địa chỉ: khớp lệnh và sổ lệnh 10.000, thông tin mã (secdef) 1.000.
 */
import crypto from 'crypto';

const BASE = 'https://openapi.dnse.com.vn';
const API_VERSION = '2026-07-23';

export const hasDnseKeys = () => Boolean(process.env.DNSE_API_KEY?.trim() && process.env.DNSE_API_SECRET?.trim());

/** Lỗi hoặc thiếu khoá → null, nơi gọi tự chuyển sang nguồn dự phòng */
export async function dnseGet<T>(path: string, query: Record<string, string | number> = {}, timeoutMs = 3500): Promise<T | null> {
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
    if (!res.ok) {
      console.error('[dnse rest]', path, res.status);
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
