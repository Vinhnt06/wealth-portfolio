import crypto from 'crypto';
import { NextResponse } from 'next/server';

/**
 * Chuyển tiếp dữ liệu giá thời gian thực của DNSE về trình duyệt (Server-Sent Events).
 *
 * Máy chủ giữ kết nối WebSocket và ký đăng nhập bằng DNSE_API_KEY + DNSE_API_SECRET. Khoá và chữ ký không bao giờ
 * ra khỏi máy chủ: chữ ký đăng nhập nghe được cả lệnh và vị thế tài khoản, nên route này chỉ đăng ký các kênh
 * DỮ LIỆU THỊ TRƯỜNG và chỉ chuyển tiếp đúng các loại bản tin đó.
 * Hàm serverless có giới hạn thời gian, nên mỗi luồng tự đóng sau ~55 giây và trình duyệt tự nối lại.
 * DNSE giới hạn 10 kết nối mỗi người dùng.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';
export const maxDuration = 60;

const DNSE_WS = 'wss://ws-openapi.dnse.com.vn/v1/stream?encoding=json';
const STREAM_MS = 55_000;
const HEARTBEAT_MS = 15_000;
/** DNSE báo trần 100 đăng ký mỗi kết nối: chừa chỗ cho sổ lệnh và 4 chỉ số */
const MAX_SYMBOLS = 90;
const MAX_STREAMS = 5;
const INDEXES = ['VNINDEX', 'VN30', 'HNX', 'UPCOM'];
/** Loại bản tin được chuyển tiếp: khớp lệnh, khớp lệnh mở rộng, giá chào mua/bán, chỉ số */
const MARKET_TYPES = new Set(['t', 'te', 'q', 'mi']);

let openStreams = 0;

const parseSymbols = (raw: string | null) =>
  Array.from(new Set((raw || '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9]{3}$/.test(s))));

export async function GET(request: Request) {
  const apiKey = process.env.DNSE_API_KEY?.trim();
  const apiSecret = process.env.DNSE_API_SECRET?.trim();
  if (!apiKey || !apiSecret) {
    return NextResponse.json({ success: false, error: 'Chưa cấu hình DNSE_API_KEY và DNSE_API_SECRET' }, { status: 503 });
  }
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return NextResponse.json({ success: false }, { status: 403 });
  if (openStreams >= MAX_STREAMS) return NextResponse.json({ success: false, error: 'Quá nhiều luồng đang mở' }, { status: 429 });

  const params = new URL(request.url).searchParams;
  const symbols = parseSymbols(params.get('symbols')).slice(0, MAX_SYMBOLS);
  const focus = parseSymbols(params.get('focus'))[0];
  const channels = [
    ...(symbols.length ? [{ name: 'tick_extra.G1.json', symbols }] : []),
    ...(focus ? [{ name: 'top_price.G1.json', symbols: [focus] }] : []),
    ...INDEXES.map((index) => ({ name: `market_index.${index}.json`, symbols: [] as string[] })),
  ];

  const encoder = new TextEncoder();
  let close = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      openStreams++;
      let closed = false;
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      const status = (data: Record<string, unknown>) => send(`event: status\ndata: ${JSON.stringify(data)}\n\n`);

      const ws = new WebSocket(DNSE_WS);
      ws.binaryType = 'arraybuffer';
      const heartbeat = setInterval(() => send(': ping\n\n'), HEARTBEAT_MS);
      const lifetime = setTimeout(() => close(), STREAM_MS);
      close = () => {
        if (closed) return;
        closed = true;
        openStreams--;
        clearInterval(heartbeat);
        clearTimeout(lifetime);
        try {
          ws.close();
        } catch {
          // đã đóng
        }
        try {
          controller.close();
        } catch {
          // trình duyệt đã ngắt
        }
      };
      request.signal.addEventListener('abort', close);
      send('retry: 1000\n\n');

      ws.onmessage = (event) => {
        const text = typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data as ArrayBuffer);
        let message: { action?: string; a?: string; code?: string; T?: string };
        try {
          message = JSON.parse(text);
        } catch {
          return;
        }
        const action = message.action || message.a;
        if (action === 'welcome') {
          const timestamp = Math.floor(Date.now() / 1000);
          const nonce = String(Date.now() * 1000);
          const signature = crypto.createHmac('sha256', apiSecret).update(`${apiKey}:${timestamp}:${nonce}`).digest('hex');
          ws.send(JSON.stringify({ action: 'auth', api_key: apiKey, signature, timestamp, nonce }));
        } else if (action === 'auth_success') {
          ws.send(JSON.stringify({ action: 'subscribe', channels }));
          status({ ready: true, symbols: symbols.length, focus: focus ?? null });
        } else if (action === 'ping') {
          ws.send(JSON.stringify({ action: 'pong' }));
        } else if (action === 'error' || action === 'auth_error') {
          console.error('[dnse stream]', message.code || action);
          status({ ready: false, error: message.code || 'DNSE_ERROR' });
          send('retry: 60000\n\n');
          close();
        } else if (message.T && MARKET_TYPES.has(message.T)) {
          send(`data: ${text.replace(/[\r\n]+/g, ' ')}\n\n`);
        }
      };
      ws.onerror = () => {
        status({ ready: false, error: 'NETWORK' });
        send('retry: 15000\n\n');
        close();
      };
      ws.onclose = () => close();
    },
    cancel() {
      close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
