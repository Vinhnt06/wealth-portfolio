/**
 * Trạng thái bộ báo trên Supabase: đang nối với ai và tin nào đã gửi (để không gửi trùng).
 * Bảng nằm trong schema private, chỉ vào được qua các hàm dưới đây và phải kèm mã bí mật do bộ hẹn giờ
 * của Supabase gửi sang (xem supabase/migrations/20261226100000_telegram_alerts.sql). Web không lưu mã này.
 */
import { supabase } from '../../lib/supabase';

export interface AlertSession {
  /** Lượt trước vừa chạy xong hoặc còn đang chạy */
  busy: boolean;
  chatId: number | null;
  linkedAt: string | null;
}

async function rpc<T>(fn: string, args: object): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/** null = sai mã bí mật */
export async function openSession(secret: string): Promise<AlertSession | null> {
  const row = await rpc<{ busy: boolean; chat_id: number | null; linked_at: string | null } | null>('alert_open', { p_secret: secret });
  return row && { busy: row.busy, chatId: row.chat_id, linkedAt: row.linked_at };
}

/** Giữ chỗ các khoá chưa từng gửi; trả về những khoá vừa giữ được */
export const claimKeys = (secret: string, keys: string[]) =>
  keys.length ? rpc<string[]>('alert_claim', { p_secret: secret, p_keys: keys }) : Promise.resolve([]);

/** Gửi hỏng thì trả chỗ để lượt sau gửi lại */
export const releaseKeys = (secret: string, keys: string[]) => rpc<null>('alert_release', { p_secret: secret, p_keys: keys });

/** Chỉ nối được một lần; true = vừa nối */
export const linkChat = (secret: string, chatId: number, name: string) =>
  rpc<boolean>('alert_link', { p_secret: secret, p_chat_id: chatId, p_name: name });
