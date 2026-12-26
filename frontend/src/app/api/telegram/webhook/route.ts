import { NextRequest, NextResponse } from 'next/server';
import { answer } from '../../../../features/alerts/menu';
import { openSession } from '../../../../features/alerts/store';

/** Telegram gọi khi có tin gửi cho bot. Chỉ trả lời đúng khung chat đã nối. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const secret = req.headers.get('x-telegram-bot-api-secret-token');
  if (!secret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const session = await openSession(secret);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { message } = (await req.json()) as { message?: { text?: string; chat: { id: number } } };
    if (message?.text && message.chat.id === session.chatId) await answer(session.chatId, message.text);
  } catch (e) {
    // Vẫn trả 200: trả lỗi thì Telegram gửi lại cùng một tin nhiều lần
    console.error('[menu Telegram]', (e as Error).message);
  }
  return NextResponse.json({ ok: true });
}
