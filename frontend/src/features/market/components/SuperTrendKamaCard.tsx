'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { calculateSuperTrend, DEFAULT_SUPERTREND_SETTINGS } from '../utils/superTrend';
import { buildStPlan, BUY_ZONE_BARS, type StPlan } from '../utils/superTrendPlan';
import { isBarStillOpen } from '../utils/liveCandle';
import { isMarketTradingSession } from '../utils/marketHours';
import { useMarketStore } from '../store/marketStore';

interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

const REFRESH_MS = 60_000;
const vn = (v: number) => v.toFixed(2).replace('.', ',');
const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;
const dmy = (d: string) => d.split('-').reverse().slice(0, 2).join('/');

const BADGE: Record<StPlan['state'], { text: (p: StPlan) => string; cls: string }> = {
  BUY_ZONE: { text: (p) => (p.star ? 'MUA ★' : 'MUA'), cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' },
  PENDING: { text: (p) => `${p.signal?.type === 'BUY' ? 'MUA' : 'BÁN'}${p.star ? ' ★' : ''} · chờ đóng cửa`, cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
  MISSED: { text: () => 'Đã qua điểm mua', cls: 'bg-zinc-800 text-zinc-300 border-zinc-700' },
  TARGET: { text: () => 'Đã đạt chốt 3R', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40' },
  STOPPED: { text: () => 'Đã chạm dừng', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40' },
  OUT: { text: () => 'Đứng ngoài', cls: 'bg-rose-500/10 text-rose-300 border-rose-500/30' },
};

/** Một câu kết luận cho người chưa có vị thế và một câu cho người đang giữ */
function verdict(p: StPlan): { entry: string; holder: string } {
  const s = p.signal;
  const exitRule = 'giữ đến khi chạm Dừng, đạt Chốt 3R hoặc ST đảo xuống';
  switch (p.state) {
    case 'BUY_ZONE':
      return {
        entry: p.star
          ? `Mua được: phiên ${p.barsSince + 1}/${BUY_ZONE_BARS + 1} sau tín hiệu, giá còn sát giá vào`
          : `Mua thường (xác suất thấp hơn ★): phiên ${p.barsSince + 1}/${BUY_ZONE_BARS + 1}, giá còn sát giá vào`,
        holder: `Đang giữ: ${exitRule}`,
      };
    case 'PENDING':
      return s?.type === 'BUY'
        ? { entry: 'Tín hiệu MUA trên nến chưa đóng cửa: chờ sau 15:00 mới quyết', holder: `Đang giữ: ${exitRule}` }
        : { entry: 'Không mua', holder: 'Tín hiệu BÁN trên nến chưa đóng cửa: còn giữ đến cuối phiên rồi xét lại' };
    case 'MISSED':
      return {
        entry: `Không đuổi: giá đã cách giá vào ${pct(((p.price - (s?.entryPrice ?? p.price)) / (s?.entryPrice || 1)) * 100)}, chờ tín hiệu mới`,
        holder: `Đang giữ: ${exitRule}`,
      };
    case 'TARGET':
      return {
        entry: `Không đuổi: lệnh từ tín hiệu MUA ${dmy(p.recent[0]?.date ?? '')} đã đạt Chốt 3R, chờ tín hiệu mới`,
        holder: 'Đang giữ: đã đạt mục tiêu 3R, chốt hoặc dời dừng lên theo đường ST',
      };
    case 'STOPPED':
      return {
        entry: `Không mua: lệnh từ tín hiệu MUA ${dmy(p.recent[0]?.date ?? '')} đã chạm Dừng, chờ tín hiệu mới`,
        holder: 'Đang giữ theo tín hiệu này: đã chạm Dừng, theo luật là thoát',
      };
    default:
      return {
        entry: `Không mua: chờ ST đảo lên (giá cần vượt ${vn(p.stLine)}, ${pct(p.stDistPct)})`,
        holder: s?.type === 'SELL' ? `Đang giữ: ST đã báo BÁN ngày ${dmy(p.recent[0]?.date ?? '')}, nên thoát` : 'Đang giữ: nên thoát',
      };
  }
}

/** SuperTrend + KAMA trong bảng Chiến lược: điểm mua bán hiện tại của cổ phiếu (nến ngày) */
export function SuperTrendKamaCard({ symbol }: { symbol: string }) {
  const [bars, setBars] = useState<{ symbol: string; candles: Candle[] } | null>(null);
  const [showPoints, setShowPoints] = useState(false);
  const livePrice = useMarketStore((s) => s.ticks[symbol]?.price ?? 0);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/market/history?symbol=${encodeURIComponent(symbol)}&resolution=1D&days=0`);
        const json = await res.json();
        if (stop || !json.success || !Array.isArray(json.data)) return;
        const candles: Candle[] = json.data.map((c: { time: number; open: number; high: number; low: number; close: number }) => ({
          time: new Date((c.time + 7 * 3600) * 1000).toISOString().slice(0, 10),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));
        setBars({ symbol, candles });
      } catch {
        // giữ bản đang có
      }
    };
    load();
    const timer = setInterval(() => {
      if (!document.hidden && isMarketTradingSession()) load();
    }, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [symbol]);

  const result = useMemo(
    () => (bars && bars.symbol === symbol && bars.candles.length >= 60 ? calculateSuperTrend(bars.candles as never, DEFAULT_SUPERTREND_SETTINGS) : null),
    [bars, symbol]
  );

  if (!bars || bars.symbol !== symbol || !result) return null;
  const candles = bars.candles;
  const plan = buildStPlan(result, candles, livePrice > 0 ? livePrice / 1000 : null, isBarStillOpen(candles[candles.length - 1].time, '1D'));
  const badge = BADGE[plan.state];
  const v = verdict(plan);
  const s = plan.signal;
  const showLevels = s?.type === 'BUY' && plan.state !== 'STOPPED';
  const stopPct = s ? ((s.stopLossPrice - s.entryPrice) / s.entryPrice) * 100 : 0;

  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-[#0a111a]/90 p-3 space-y-2.5 font-mono text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#26c6a4' }}>
          SuperTrend + KAMA
        </span>
        <span
          className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${badge.cls}`}
          title="Kiểm chứng 185 mã, 7 năm, đã trừ phí: MUA ★ thắng 45%, +0,35R mỗi lệnh; MUA thường thắng 37%, +0,18R. Điểm mua còn hiệu lực trong 3 phiên khi giá chưa vượt giá vào quá 0,25R."
        >
          {badge.text(plan)}
        </span>
      </div>

      <div className="space-y-1">
        <p className="text-zinc-100 font-bold leading-snug">{v.entry}</p>
        <p className="text-zinc-400 leading-snug">{v.holder}</p>
      </div>

      {showLevels && s && (
        <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
          <div className="rounded-lg bg-zinc-900/70 border border-zinc-800 py-1">
            <div className="text-[9px] text-zinc-500">Vào {dmy(plan.recent[0]?.date ?? '')}</div>
            <div className="font-bold text-zinc-100">{vn(s.entryPrice)}</div>
          </div>
          <div className="rounded-lg bg-rose-500/5 border border-rose-500/25 py-1">
            <div className="text-[9px] text-rose-400/80">Dừng {pct(stopPct)}</div>
            <div className="font-bold text-rose-300">{vn(s.stopLossPrice)}</div>
          </div>
          <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 py-1">
            <div className="text-[9px] text-emerald-400/80">Chốt 1.5R</div>
            <div className="font-bold text-emerald-300">{vn(s.target1_5R)}</div>
          </div>
          <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 py-1">
            <div className="text-[9px] text-emerald-400/80">Chốt 3R</div>
            <div className="font-bold text-emerald-300">{vn(s.target3R)}</div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between text-[10px] text-zinc-500">
        <span>
          Xu hướng dài:{' '}
          <span className={plan.trendOk ? 'text-emerald-400' : 'text-zinc-400'}>
            {plan.trendOk === null ? 'chưa đủ dữ liệu' : plan.trendOk ? 'tốt (trên MA200)' : 'chưa tốt (dưới MA200)'}
          </span>
        </span>
        <span title="Lệnh MUA đã đóng trên mã này theo luật thật: số lệnh thắng / số lệnh">
          Mã này: ★ {plan.stats.wins}/{plan.stats.trades} · thường {plan.stats.plain.wins}/{plan.stats.plain.trades}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setShowPoints((x) => !x)}
        className="w-full flex items-center justify-between text-[10px] text-zinc-400 hover:text-zinc-200 pt-1 border-t border-zinc-800/70"
      >
        <span>Điểm mua bán gần đây</span>
        <CaretDown size={11} className={showPoints ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>
      {showPoints && (
        <ul className="space-y-1 text-[11px]">
          {plan.recent.map((p) => (
            <li key={`${p.date}-${p.type}`} className="flex items-center justify-between">
              <span className={p.type === 'BUY' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                {p.type === 'BUY' ? 'MUA' : 'BÁN'}
                {p.star ? ' ★' : ''}
              </span>
              <span className="text-zinc-500">{dmy(p.date)}/{p.date.slice(2, 4)}</span>
              <span className="text-zinc-300">{vn(p.price)}</span>
              <span
                className={`w-20 text-right ${
                  p.resultR === null ? 'text-zinc-500' : p.resultR > 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {p.type === 'SELL' ? '' : p.resultR === null ? 'đang mở' : `${p.resultR > 0 ? '+' : ''}${p.resultR.toFixed(2).replace('.', ',')}R`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
