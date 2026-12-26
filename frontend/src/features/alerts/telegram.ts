/** Gửi tin qua Telegram Bot API. Khoá bot chỉ nằm ở máy chủ (TELEGRAM_BOT_TOKEN), không bao giờ ghi ra log. */
const TIMEOUT_MS = 8000;

export const hasTelegram = () => Boolean(process.env.TELEGRAM_BOT_TOKEN);

async function call<T>(method: string, body: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    // Lỗi gốc của fetch có thể chứa địa chỉ kèm khoá bot: chỉ giữ tên lỗi
    throw new Error(`Telegram ${method}: ${(e as Error).name}`);
  }
  const json = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
  if (!json?.ok) throw new Error(`Telegram ${method}: ${res.status} ${json?.description ?? ''}`.trim());
  return json.result as T;
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function sendMessage(chatId: number, html: string, button?: { text: string; url: string }, keyboard?: object) {
  await call('sendMessage', {
    chat_id: chatId,
    text: html,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : keyboard ? { reply_markup: keyboard } : {}),
  });
}

/** Phần số đứng trước dấu hai chấm trong khoá bot, không bí mật */
export const botId = () => process.env.TELEGRAM_BOT_TOKEN?.split(':')[0] ?? '';

/** Telegram đẩy tin người dùng gõ về `url`, kèm `secret` trong header để web biết đúng là Telegram gọi */
export async function setupMenu(url: string, secret: string) {
  await call('setWebhook', { url, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true });
  await call('setMyCommands', {
    commands: [
      { command: 'loc', description: 'Mã đạt chuẩn Minervini 8/8' },
      { command: 'giu', description: 'Mã đang giữ' },
      { command: 'novol', description: 'Mã nổ vol hôm nay' },
    ],
  });
}

interface Update {
  message?: { text?: string; chat: { id: number; type: string; first_name?: string; username?: string } };
}

/** Người đầu tiên bấm Start trong khung chat riêng với bot */
export async function findFirstStart(): Promise<{ id: number; name: string } | null> {
  const updates = await call<Update[]>('getUpdates', { allowed_updates: ['message'], limit: 100 });
  const hit = updates.find((u) => u.message?.chat.type === 'private' && u.message.text?.startsWith('/start'));
  if (!hit?.message) return null;
  const { chat } = hit.message;
  return { id: chat.id, name: chat.first_name || chat.username || '' };
}
