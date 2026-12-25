'use client';

import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../../app/components/LanguageContext';
import Link from 'next/link';
import { ArrowRight } from '@phosphor-icons/react';
import { vnClock } from '../utils/sessionVolume';

interface IndexQuote {
  symbol: string;
  totalValue: number;
  /** Số mã tăng / giảm / đứng giá do sàn công bố; thiếu khi nguồn không trả */
  advances?: number;
  declines?: number;
  noChanges?: number;
}

interface Breadth {
  up: number;
  down: number;
  flat: number;
}

/** Trạng thái phiên theo giờ Việt Nam, không theo giờ máy người xem */
function sessionStatus(): string {
  const { minutes, isWeekday } = vnClock();
  if (!isWeekday || minutes < 540 || minutes >= 885) return 'Thị Trường Đóng Cửa';
  if (minutes < 690) return 'Phiên Sáng (Khớp Lệnh Liên Tục)';
  if (minutes < 780) return 'Nghỉ Trưa (Chờ Phiên Chiều)';
  if (minutes < 870) return 'Phiên Chiều (Khớp Lệnh Liên Tục)';
  return 'Phiên Khớp Lệnh Định Kỳ Đóng Cửa (ATC)';
}

const STATUS_EN: Record<string, string> = {
  'Phiên Sáng (Khớp Lệnh Liên Tục)': 'Morning Session (Continuous Matching)',
  'Nghỉ Trưa (Chờ Phiên Chiều)': 'Lunch Break (Afternoon Session Pending)',
  'Phiên Chiều (Khớp Lệnh Liên Tục)': 'Afternoon Session (Continuous Matching)',
  'Phiên Khớp Lệnh Định Kỳ Đóng Cửa (ATC)': 'Closing Auction (ATC)',
  'Thị Trường Đóng Cửa': 'Market Closed',
};

export const MarketPulseRibbon: React.FC = () => {
  const { tr, language } = useLanguage();
  const locale = language === 'en' ? 'en-US' : 'vi-VN';
  const [totalLiquidity, setTotalLiquidity] = useState<number>(0);
  const [marketStatus, setMarketStatus] = useState<string>('');
  const [breadth, setBreadth] = useState<Breadth | null>(null);

  useEffect(() => {
    const fetchMarketData = async () => {
      setMarketStatus(sessionStatus());
      try {
        const res = await fetch('/api/market/quotes');
        const json = await res.json();
        if (!json.success || !Array.isArray(json.indexes)) return;
        // VN30 là một phần của VN-Index: cộng vào sẽ tính trùng
        const boards = (json.indexes as IndexQuote[]).filter((i) => i.symbol !== 'VN30');
        setTotalLiquidity(boards.reduce((sum, i) => sum + (i.totalValue || 0), 0));
        const sum = (key: 'advances' | 'declines' | 'noChanges') => boards.reduce((n, i) => n + (i[key] || 0), 0);
        const next = { up: sum('advances'), down: sum('declines'), flat: sum('noChanges') };
        setBreadth(next.up + next.down + next.flat > 0 ? next : null);
      } catch (err) {
        console.error('Failed to load market pulse:', err);
      }
    };

    fetchMarketData();
    const interval = setInterval(fetchMarketData, 15000);
    return () => clearInterval(interval);
  }, []);

  const totalBreadth = breadth ? breadth.up + breadth.down + breadth.flat : 0;
  const share = (n: number) => (totalBreadth > 0 ? (n / totalBreadth) * 100 : 0);

  const formatBillion = (val: number) => {
    if (!val) return '—';
    const bil = val / 1_000_000_000;
    if (bil >= 1000) {
      const t = (bil / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      return language === 'en' ? `${t}T VND` : `${t} nghìn tỷ`;
    }
    const b = bil.toLocaleString(locale, { maximumFractionDigits: 0 });
    return language === 'en' ? `${b}B VND` : `${b} tỷ`;
  };

  return (
    <div className="w-full bg-[#111111] border-b border-[#1a1a1a] px-4 sm:px-6 py-2.5 text-xs font-mono">
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-y-2 gap-x-6">
        {/* Left: Market Status & Real Liquidity */}
        <div className="flex flex-wrap items-center gap-4 text-zinc-400">
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                marketStatus.startsWith('Phiên') ? 'bg-[#10b981] animate-pulse' : 'bg-zinc-600'
              }`}
            />
            <span className="text-zinc-200 font-semibold">{language === 'en' ? STATUS_EN[marketStatus] || marketStatus : marketStatus}</span>
          </div>

          <span className="text-zinc-700 hidden sm:inline">|</span>

          <div className="flex items-center gap-1.5 text-zinc-400">
            <span className="text-[11px] text-zinc-500 uppercase">{tr('Thanh khoản thị trường:', 'Market liquidity:')}</span>
            <span className="text-zinc-100 font-bold tracking-tight">
              {formatBillion(totalLiquidity)}
            </span>
          </div>
        </div>

        {/* Center: Market Breadth Ratio (Realtime advances vs declines) */}
        {breadth && (
        <div className="hidden lg:flex items-center gap-3">
          <span className="text-[11px] text-zinc-500 uppercase">{tr('Độ rộng:', 'Breadth:')}</span>
          <div className="flex items-center gap-1.5">
            <span className="text-[#10b981] font-bold">{breadth.up}</span>
            <span className="text-[10px] text-zinc-600">{tr('Tăng', 'Up')}</span>
          </div>

          {/* Mini 1px Breadth ratio bar */}
          <div className="w-24 h-1.5 rounded-full bg-[#1a1a1a] overflow-hidden flex">
            <div className="h-full bg-[#10b981]" style={{ width: `${share(breadth.up)}%` }} />
            <div className="h-full bg-[#e5a93b]" style={{ width: `${share(breadth.flat)}%` }} />
            <div className="h-full bg-[#e5484d]" style={{ width: `${share(breadth.down)}%` }} />
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[#e5484d] font-bold">{breadth.down}</span>
            <span className="text-[10px] text-zinc-600">{tr('Giảm', 'Down')}</span>
          </div>
        </div>
        )}

        {/* Right: Direct Navigation to Full Terminal */}
        <div className="flex items-center gap-3">
          <Link
            href="/market"
            className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100 transition-colors py-0.5 px-2 rounded hover:bg-[#1a1a1a]"
          >
            <span>{tr('Bảng Giá Trực Tuyến', 'Live Board')}</span>
            <ArrowRight className="w-3 h-3 text-[#10b981]" />
          </Link>
        </div>
      </div>
    </div>
  );
};
