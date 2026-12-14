'use client';

/** Giá lịch sử, thông tin mã và trạng thái thị trường cho các mã có trong nhật ký. */
import { useEffect, useState } from 'react';
import { isMarketTradingSession } from '../../market/utils/marketHours';
import type { MarketStateKey } from '../../market/utils/marketState';
import type { SectorTone } from '../../market/utils/sectorStrength';
import type { Bar } from '../utils/performance';

export interface Candle extends Bar {
  time: string;
  open: number;
}

export interface SymbolMeta {
  name: string;
  exchange: string;
  sector: string;
  tone: SectorTone | null;
  rank: number | null;
  total: number | null;
}

export interface MarketData {
  prices: Record<string, Candle[]>;
  vni: Candle[];
  meta: Record<string, SymbolMeta>;
  market: MarketStateKey | null;
  loading: boolean;
}

const REFRESH_MS = 60_000;

export async function fetchCandles(symbol: string, days: number): Promise<Candle[]> {
  const res = await fetch(`/api/market/history?symbol=${encodeURIComponent(symbol)}&resolution=1D&days=${days}`);
  const json = await res.json();
  if (!json.success || !Array.isArray(json.data)) return [];
  return json.data.map((c: { time: number; open: number; high: number; low: number; close: number }) => {
    const date = new Date((c.time + 7 * 3600) * 1000).toISOString().slice(0, 10);
    return { date, time: date, open: c.open, high: c.high, low: c.low, close: c.close };
  });
}

export function useMarketData(symbols: string[], firstDate: string | null): MarketData {
  const [data, setData] = useState<MarketData & { key: string }>({ prices: {}, vni: [], meta: {}, market: null, loading: false, key: '' });
  const key = [...symbols].sort().join(',');

  useEffect(() => {
    if (!key) return;
    let stop = false;
    const list = key.split(',');
    // Đủ dài cho SuperTrend và MA50, và phủ hết lịch sử lệnh
    const since = firstDate ? Math.ceil((Date.now() - Date.parse(firstDate)) / 86400000) : 0;
    const days = Math.max(800, since + 400);

    const load = async () => {
      const prices: Record<string, Candle[]> = {};
      // Tải từng đợt để không gọi nguồn giá dồn dập
      for (let i = 0; i < list.length; i += 4) {
        await Promise.all(
          list.slice(i, i + 4).map(async (s) => {
            prices[s] = await fetchCandles(s, days).catch(() => []);
          })
        );
        if (stop) return;
      }
      const [vni, meta, state] = await Promise.all([
        fetchCandles('VNINDEX', days).catch(() => []),
        fetch(`/api/journal/symbols?symbols=${key}`).then((r) => r.json()).catch(() => null),
        fetch('/api/market/state').then((r) => r.json()).catch(() => null),
      ]);
      if (stop) return;
      setData((prev) => {
        // Lần tải lại bị lỗi thì giữ giá đang có
        const merged = { ...prices };
        for (const s of list) if (!merged[s]?.length && prev.prices[s]?.length) merged[s] = prev.prices[s];
        const current = state?.data?.confirmed ?? state?.data?.current;
        return {
          prices: merged,
          vni: vni.length ? vni : prev.vni,
          meta: meta?.data ?? prev.meta,
          market: current?.state ?? prev.market,
          loading: false,
          key,
        };
      });
    };

    load();
    const timer = setInterval(() => {
      if (!document.hidden && isMarketTradingSession()) load();
    }, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [key, firstDate]);

  return { ...data, loading: key !== '' && data.key !== key };
}
