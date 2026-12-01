import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { dnseTape, TapeTrade } from '../../../../features/market/utils/dnseMarket';
import { dbRowPrefix, fromDbRowId, latestSession, toDbRowId, vnDateOf } from '../../../../features/market/utils/tradeSession';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'sin1';

export interface RealTradeItem {
  id: string | number;
  time: string;
  price: number; // in thousand VND (e.g. 20.10)
  volume: number;
  value: number; // order value in VND
  investorType: 'Cá mập' | 'Sói già' | 'Cừu non';
  /** M = mua chủ động, B = bán chủ động, U = nguồn không xác định (không tính vào mua hay bán) */
  type: 'M' | 'B' | 'U';
  /** Khối lượng luỹ kế sau lệnh (chỉ có với nguồn DNSE) */
  seq?: number;
}

export interface InvestorStats {
  volume: number;
  value: number;
  count: number;
  pct: number;
}

export interface TradesResponseData {
  symbol: string;
  totalTrades: number;
  totalVolume: number;
  totalValue: number;
  netVolume: number;
  thresholds: {
    sharkMin: number;
    wolfMin: number;
    megaWhaleMin?: number;
    description: string;
  };
  summary: {
    netVolume: number;
    sharkNetVol: number;
    wolfNetVol: number;
    sheepNetVol: number;
    sharkBuyVal?: number;
    sharkSellVal?: number;
    sharkNetVal?: number;
    sharkBuyCount?: number;
    sharkSellCount?: number;
    wolfBuyVal?: number;
    wolfSellVal?: number;
    wolfNetVal?: number;
  };
  buy: {
    totalVolume: number;
    totalValue: number;
    shark: InvestorStats;
    wolf: InvestorStats;
    sheep: InvestorStats;
  };
  sell: {
    totalVolume: number;
    totalValue: number;
    shark: InvestorStats;
    wolf: InvestorStats;
    sheep: InvestorStats;
  };
  trades: RealTradeItem[];
  timestamp: number;
}

// In-Memory Persistent Store for Full Trading Day Log (No Trade Loss)
interface DailyTapeSession {
  dateKey: string;
  tradesMap: Map<string, RealTradeItem>;
  dbLoaded?: boolean;
  whaleCount: number;
}
const intradayTapeStore = new Map<string, DailyTapeSession>();

const memoryCache = new Map<string, { data: TradesResponseData; expiry: number }>();
const CACHE_TTL_MS = 1500; // 1.5s cache for high-frequency streaming

// ── BỘ ÁO GIÁP BẢO VỆ SUPABASE GÓI FREE (ZERO RISK PROTECTION) ──
// 1. Circuit breaker: Tự ngắt kết nối DB trong 5 phút nếu Supabase trả lỗi hoặc chậm
let supabaseCircuitBreakerUntil = 0;
// 2. Debounce: Mỗi mã cổ phiếu chỉ được phép ghi DB tối đa 1 lần mỗi 15 giây (chống spam request)
const lastDbWriteTimeMap = new Map<string, number>();
// 3. Hard Cap: Mỗi mã chỉ lưu tối đa 50 lệnh cá mập lớn nhất trong ngày (~6 KB / mã)
const MAX_WHALE_TRADES_PER_SYMBOL = 50;

/** Kho lệnh của đúng một phiên; sang phiên khác thì tạo mới. Phiên mới tạo được nạp lại lệnh lớn đã lưu trong DB */
async function openSession(symbol: string, date: string): Promise<DailyTapeSession> {
  let session = intradayTapeStore.get(symbol);
  if (!session || session.dateKey !== date) {
    session = { dateKey: date, tradesMap: new Map<string, RealTradeItem>(), dbLoaded: false, whaleCount: 0 };
    intradayTapeStore.set(symbol, session);
  }

  // Chỉ nạp nếu Circuit Breaker an toàn
  if (!session.dbLoaded && Date.now() >= supabaseCircuitBreakerUntil) {
    session.dbLoaded = true;
    try {
      const { data: dbTrades, error: dbErr } = await supabase
        .from('intraday_trades')
        .select('id, trade_time, price, volume, value, investor_type, match_type')
        .eq('symbol', symbol)
        .eq('trading_date', date)
        .like('id', `${dbRowPrefix(date)}%`)
        .order('trade_time', { ascending: false })
        .limit(MAX_WHALE_TRADES_PER_SYMBOL);

      if (!dbErr && Array.isArray(dbTrades) && dbTrades.length > 0) {
        session.whaleCount = dbTrades.length;
        for (const r of dbTrades) {
          const id = fromDbRowId(date, String(r.id));
          session.tradesMap.set(id, {
            id,
            time: r.trade_time,
            price: Number(r.price),
            volume: Number(r.volume),
            value: Number(r.value),
            investorType: r.investor_type as any,
            type: r.match_type as any,
          });
        }
      }
    } catch {
      // Tự ngắt kết nối DB trong 5 phút nếu có lỗi
      supabaseCircuitBreakerUntil = Date.now() + 5 * 60 * 1000;
    }
  }
  return session;
}

/** Thống kê mua/bán theo quy mô lệnh trên toàn bộ danh sách khớp */
function summarize(symbol: string, allTrades: RealTradeItem[]): TradesResponseData {
  // THRESHOLDS DEFINED BY USER:
  const SHARK_MIN_VALUE = 1_000_000_000;
  const WOLF_MIN_VALUE = 500_000_000;

  let totalBuyVolume = 0;
  let totalBuyValue = 0;
  let totalSellVolume = 0;
  let totalSellValue = 0;

  let sharkBuyVol = 0;
  let sharkBuyVal = 0;
  let sharkBuyCount = 0;

  let wolfBuyVol = 0;
  let wolfBuyVal = 0;
  let wolfBuyCount = 0;

  let sheepBuyVol = 0;
  let sheepBuyVal = 0;
  let sheepBuyCount = 0;

  let sharkSellVol = 0;
  let sharkSellVal = 0;
  let sharkSellCount = 0;

  let wolfSellVol = 0;
  let wolfSellVal = 0;
  let wolfSellCount = 0;

  let sheepSellVol = 0;
  let sheepSellVal = 0;
  let sheepSellCount = 0;

  for (const trade of allTrades) {
    if (trade.type === 'M') {
      totalBuyVolume += trade.volume;
      totalBuyValue += trade.value;
      if (trade.investorType === 'Cá mập') {
        sharkBuyVol += trade.volume;
        sharkBuyVal += trade.value;
        sharkBuyCount += 1;
      } else if (trade.investorType === 'Sói già') {
        wolfBuyVol += trade.volume;
        wolfBuyVal += trade.value;
        wolfBuyCount += 1;
      } else {
        sheepBuyVol += trade.volume;
        sheepBuyVal += trade.value;
        sheepBuyCount += 1;
      }
    } else if (trade.type === 'B') {
      totalSellVolume += trade.volume;
      totalSellValue += trade.value;
      if (trade.investorType === 'Cá mập') {
        sharkSellVol += trade.volume;
        sharkSellVal += trade.value;
        sharkSellCount += 1;
      } else if (trade.investorType === 'Sói già') {
        wolfSellVol += trade.volume;
        wolfSellVal += trade.value;
        wolfSellCount += 1;
      } else {
        sheepSellVol += trade.volume;
        sheepSellVal += trade.value;
        sheepSellCount += 1;
      }
    }
  }

  const buyBase = totalBuyVolume || 1;
  const sellBase = totalSellVolume || 1;

  const sharkNetVol = sharkBuyVol - sharkSellVol;
  const wolfNetVol = wolfBuyVol - wolfSellVol;
  const sheepNetVol = sheepBuyVol - sheepSellVol;
  const netVolume = totalBuyVolume - totalSellVolume;

  const payload: TradesResponseData = {
    symbol,
    totalTrades: allTrades.length,
    totalVolume: totalBuyVolume + totalSellVolume,
    totalValue: totalBuyValue + totalSellValue,
    netVolume,
    thresholds: {
      sharkMin: SHARK_MIN_VALUE,
      wolfMin: WOLF_MIN_VALUE,
      megaWhaleMin: 3_000_000_000,
      description: 'Cá mập >= 1 Tỷ | Sói già >= 500Tr | Cừu non < 500Tr',
    },
    summary: {
      netVolume,
      sharkNetVol,
      wolfNetVol,
      sheepNetVol,
      sharkBuyVal,
      sharkSellVal,
      sharkNetVal: sharkBuyVal - sharkSellVal,
      sharkBuyCount,
      sharkSellCount,
      wolfBuyVal,
      wolfSellVal,
      wolfNetVal: wolfBuyVal - wolfSellVal,
    },
    buy: {
      totalVolume: totalBuyVolume,
      totalValue: totalBuyValue,
      shark: {
        volume: sharkBuyVol,
        value: sharkBuyVal,
        count: sharkBuyCount,
        pct: Number(((sharkBuyVol / buyBase) * 100).toFixed(2)),
      },
      wolf: {
        volume: wolfBuyVol,
        value: wolfBuyVal,
        count: wolfBuyCount,
        pct: Number(((wolfBuyVol / buyBase) * 100).toFixed(2)),
      },
      sheep: {
        volume: sheepBuyVol,
        value: sheepBuyVal,
        count: sheepBuyCount,
        pct: Number(((sheepBuyVol / buyBase) * 100).toFixed(2)),
      },
    },
    sell: {
      totalVolume: totalSellVolume,
      totalValue: totalSellValue,
      shark: {
        volume: sharkSellVol,
        value: sharkSellVal,
        count: sharkSellCount,
        pct: Number(((sharkSellVol / sellBase) * 100).toFixed(2)),
      },
      wolf: {
        volume: wolfSellVol,
        value: wolfSellVal,
        count: wolfSellCount,
        pct: Number(((wolfSellVol / sellBase) * 100).toFixed(2)),
      },
      sheep: {
        volume: sheepSellVol,
        value: sheepSellVal,
        count: sheepSellCount,
        pct: Number(((sheepSellVol / sellBase) * 100).toFixed(2)),
      },
    },
    trades: allTrades,
    timestamp: Date.now(),
  };
  return payload;
}

const investorTypeOf = (value: number): RealTradeItem['investorType'] =>
  value >= 1_000_000_000 ? 'Cá mập' : value >= 500_000_000 ? 'Sói già' : 'Cừu non';

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });

function fromDnse(symbol: string, t: TapeTrade): RealTradeItem {
  const value = Math.round(t.price * 1000) * t.volume;
  return { id: `dnse-${symbol}-${t.seq}`, seq: t.seq, time: clock(t.timeMs), price: t.price, volume: t.volume, value, investorType: investorTypeOf(value), type: t.type };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get('symbol') || 'HPG').toUpperCase().trim();
  const limitParam = Math.max(100, Number(searchParams.get('limit') || 1000));
  if (!/^[A-Z0-9]{3}$/.test(symbol)) {
    return NextResponse.json({ success: false, error: 'Mã không hợp lệ' }, { status: 400 });
  }

  // 0. Ưu tiên DNSE: đủ toàn bộ lệnh khớp trong phiên. `after=<seq>` chỉ trả các lệnh mới hơn.
  //    DNSE lỗi hoặc chưa cấu hình khoá → đi tiếp nguồn Vietcap bên dưới (chỉ có khoảng 100 lệnh gần nhất).
  const tape = await dnseTape(symbol);
  if (tape) {
    const all = tape.trades.map((t) => fromDnse(symbol, t));
    const after = searchParams.get('after');
    const trades = after !== null ? all.filter((t) => (t.seq ?? 0) > Number(after)) : all.slice(0, limitParam);
    return NextResponse.json({
      success: true,
      source: 'dnse',
      data: { ...summarize(symbol, all), trades, source: 'dnse', sessionDate: tape.date, complete: tape.complete },
    });
  }

  // 1. Check short-lived cache
  const cached = memoryCache.get(symbol);
  if (cached && cached.expiry > Date.now()) {
    return NextResponse.json({
      success: true,
      source: 'cache',
      data: cached.data,
    });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const res = await fetch('https://trading.vietcap.com.vn/api/market-watch/LEData/getAll', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://trading.vietcap.com.vn',
        'Referer': 'https://trading.vietcap.com.vn/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        symbol,
        limit: limitParam,
      }),
      signal: controller.signal,
      // Không dùng bộ đệm dữ liệu: bản cũ trả lại có thể là của phiên trước
      cache: 'no-store',
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`Vietcap LEData HTTP ${res.status}`);
    }

    const list = await res.json();
    // Chỉ lấy lệnh của phiên mới nhất trong danh sách, và không lùi về phiên cũ hơn phiên đang giữ
    const latest = latestSession(Array.isArray(list) ? list : []);
    const held = intradayTapeStore.get(symbol);
    const stale = !!held && (!latest.date || latest.date < held.dateKey);
    const sessionDate = stale ? held.dateKey : latest.date ?? vnDateOf(Date.now());
    const dailySession = await openSession(symbol, sessionDate);

    if (!stale && latest.items.length > 0) {
      const newRowsToUpsert: any[] = [];

      // Ingest & merge all incoming ticks into the persistent day store
      for (const { item, ms } of latest.items) {
        const rawPrice = Number(item.matchPrice || 0);
        const rawVol = Number(item.matchVol || item.volume || 0);
        if (rawPrice <= 0 || rawVol <= 0) continue;

        const priceInVnd = rawPrice < 500 ? Math.round(rawPrice * 1000) : Math.round(rawPrice);
        const orderValue = priceInVnd * rawVol;

        let investorType: 'Cá mập' | 'Sói già' | 'Cừu non';
        if (orderValue >= 1_000_000_000) {
          investorType = 'Cá mập';
        } else if (orderValue >= 500_000_000) {
          investorType = 'Sói già';
        } else {
          investorType = 'Cừu non';
        }

        const sideRaw = String(item.matchType || '').toLowerCase();
        const isBuy = sideRaw === 'b' || sideRaw === 'buy';
        const isSell = sideRaw === 's' || sideRaw === 'sell';
        const type: 'M' | 'B' = isBuy ? 'M' : isSell ? 'B' : 'M';

        const timeStr = new Date(ms).toLocaleTimeString('vi-VN', {
          timeZone: 'Asia/Ho_Chi_Minh',
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        const tradeItem: RealTradeItem = {
          id: item.id ? String(item.id) : `${timeStr}_${rawVol}_${rawPrice}_${type}`,
          time: timeStr,
          price: Number((priceInVnd / 1000).toFixed(2)),
          volume: rawVol,
          value: orderValue,
          investorType,
          type,
        };

        const uniqueKey = item.id ? String(item.id) : `${timeStr}_${rawVol}_${priceInVnd}_${type}`;
        
        // CHỈ LƯU VÀO DATABASE CÁC LỆNH TAY TO (CÁ MẬP >= 1 TỶ & SÓI GIÀ >= 500TR)
        // LOẠI BỎ 100% LỆNH NHỎ LẺ CỪU NON (< 500TR) ĐỂ DATABASE SIÊU NHẸ
        const isWhaleTrade = investorType === 'Cá mập' || investorType === 'Sói già';
        if (
          isWhaleTrade &&
          !dailySession.tradesMap.has(uniqueKey) &&
          dailySession.whaleCount < MAX_WHALE_TRADES_PER_SYMBOL
        ) {
          dailySession.whaleCount++;
          newRowsToUpsert.push({
            id: toDbRowId(sessionDate, uniqueKey),
            symbol,
            trading_date: sessionDate,
            trade_time: timeStr,
            price: tradeItem.price,
            volume: tradeItem.volume,
            value: tradeItem.value,
            investor_type: tradeItem.investorType,
            match_type: tradeItem.type,
          });
        }
        dailySession.tradesMap.set(uniqueKey, tradeItem);
      }

      // Batch persist vào Supabase trong nền (Có Debounce 15s và Circuit Breaker bảo vệ Free tier)
      const now = Date.now();
      const lastWriteTime = lastDbWriteTimeMap.get(symbol) || 0;

      if (
        newRowsToUpsert.length > 0 &&
        now - lastWriteTime >= 15000 &&
        now >= supabaseCircuitBreakerUntil
      ) {
        lastDbWriteTimeMap.set(symbol, now);
        Promise.resolve(
          supabase.from('intraday_trades').upsert(newRowsToUpsert, { onConflict: 'id', ignoreDuplicates: true })
        )
          .then(({ error }: any) => {
            if (error) {
              if (error.code !== 'PGRST205') {
                console.warn('[Supabase Circuit Breaker Activated]', error.message);
                // Ngắt kết nối Supabase trong 5 phút để bảo vệ tài khoản Free
                supabaseCircuitBreakerUntil = Date.now() + 5 * 60 * 1000;
              }
            }
          })
          .catch(() => {
            supabaseCircuitBreakerUntil = Date.now() + 5 * 60 * 1000;
          });
      }
    }

    // Retrieve ALL accumulated trades for this trading day (No trade is deleted or sliced)
    const allTrades: RealTradeItem[] = Array.from(dailySession.tradesMap.values()).sort((x, y) => y.time.localeCompare(x.time));
    const responsePayload = { ...summarize(symbol, allTrades), sessionDate };

    memoryCache.set(symbol, {
      data: responsePayload,
      expiry: Date.now() + CACHE_TTL_MS,
    });

    return NextResponse.json({
      success: true,
      source: 'vietcap_real',
      data: responsePayload,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: (error as Error).message || 'Failed to fetch intraday trades',
      },
      { status: 502 }
    );
  }
}
