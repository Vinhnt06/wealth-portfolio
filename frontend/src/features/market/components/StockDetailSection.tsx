'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import {
  Buildings,
  Users,
  UserGear,
  TrendUp,
  TrendDown,
  Star,
  ArrowLeft,
  Globe,
  IdentificationBadge,
  Calendar,
  CurrencyCircleDollar,
  ChartBar,
  ShieldCheck,
  CheckCircle,
  Database,
  Fish,
  ListNumbers,
  Sparkle,
  ArrowClockwise,
  Warning,
  X,
  Funnel,
  MagnifyingGlass,
  Scales,
  Lightning,
} from '@phosphor-icons/react';
import { useMarketStore } from '../store/marketStore';
import { useDnseWebSocket } from '../hooks/useDnseWebSocket';
import { tickSourceFromApi } from '../utils/tickGuard';
import { MarketCandleChart } from './MarketCandleChart';
import { OrderBook } from './OrderBook';
import { InvestorFlowAnalysis } from './InvestorFlowAnalysis';
import { VolumeSurgeTracker } from './VolumeSurgeTracker';
import { JournalStockStrip } from '../../journal/components/JournalStockStrip';
import { MinerviniStrategyPanel } from './MinerviniStrategyPanel';
import { StockShortTermPanel } from './ShortTermTemplateCard';
import { MinerviniExpectancyCalculator } from './MinerviniExpectancyCalculator';
import { ShareholderStructureView } from './ShareholderStructureView';
import { MinerviniAnalysisResult } from '../types/minervini.types';
import stockDatabase from '../data/stockDatabase.json';
import { getStockPriceColor, calculateExchangeCeilFloor } from '../utils/priceColors';
import { isMarketTradingSession } from '../utils/marketHours';
import { VN_MARKET_INDEXES, hasOrderBook, isMarketIndex, getMarketIndexMeta } from '../constants/marketIndexes';

// Chỉ tải khi mở tab: phần này có biểu đồ và bộ chấm điểm riêng
const FundamentalsTab = dynamic(() => import('./fundamentals/FundamentalsTab').then((m) => m.FundamentalsTab), {
  loading: () => <div className="h-48 animate-pulse rounded-2xl bg-zinc-900/60" />,
});

interface StockMetadata {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  isIndex?: boolean;
}

const STOCK_META_MAP = new Map<string, StockMetadata>();
(stockDatabase as StockMetadata[]).forEach((s) => {
  STOCK_META_MAP.set(s.symbol.toUpperCase().trim(), s);
});
VN_MARKET_INDEXES.forEach((idx) => {
  STOCK_META_MAP.set(idx.symbol.toUpperCase().trim(), {
    symbol: idx.symbol,
    name: idx.name,
    exchange: idx.exchange,
    sector: idx.sector,
    isIndex: true,
  });
});

interface CompanyData {
  symbol: string;
  info: {
    symbol: string;
    business_model?: string;
    founded_date?: string;
    charter_capital?: number;
    number_of_employees?: number;
    listing_date?: string;
    exchange?: string;
    ceo_name?: string;
    ceo_position?: string;
    tax_id?: string;
    auditor?: string;
    address?: string;
    website?: string;
    history?: string;
    outstanding_shares?: number;
  };
  shareholders: Array<{
    name: string;
    shares_owned: number;
    ownership_percentage: number;
    update_date?: string;
  }>;
  officers: Array<{
    name: string;
    owner_code: string;
    from_date?: string;
  }>;
  financials?: {
    pe?: number | null;
    pb?: number | null;
    roe?: number | null;
    roa?: number | null;
    year?: string | null;
    quarter?: number | null;
  };
}

interface ForeignTradingData {
  symbol: string;
  foreignBuyVolume: number;
  foreignSellVolume: number;
  foreignNetVolume: number;
  foreignBuyValue: number;
  foreignSellValue: number;
  foreignNetValue: number;
  currentRoom: number;
  totalRoom: number;
  roomRemainingPercent: number;
  roomUsedPercent: number;
  tradingSession: string;
}

interface StockDetailSectionProps {
  onBackToOverview: () => void;
}

export const StockDetailSection: React.FC<StockDetailSectionProps> = ({ onBackToOverview }) => {
  useDnseWebSocket();
  const { selectedSymbol, setSelectedSymbol, setSelectedIndexSymbol, ticks, watchlistSymbols, toggleWatchlistSymbol, updateTick, setViewMode } = useMarketStore();
  const [chosenTab, setActiveTab] = useState<'profile' | 'volume-surge' | 'orderbook' | 'shareholders' | 'officers' | 'financials' | 'foreign' | 'minervini-expectancy'>('profile');
  const [companyData, setCompanyData] = useState<CompanyData | null>(null);
  const [foreignData, setForeignData] = useState<ForeignTradingData | null>(null);
  const [minerviniData, setMinerviniData] = useState<MinerviniAnalysisResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isScanningMinervini, setIsScanningMinervini] = useState(false);
  const [quickSymbolInput, setQuickSymbolInput] = useState('');
  const [scanFeedback, setScanFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const handleScanCurrentSymbol = async () => {
    if (!selectedSymbol) return;
    setIsScanningMinervini(true);
    setScanFeedback(null);
    try {
      const [analysisRes, screenerRes] = await Promise.all([
        fetch(`/api/market/minervini/analysis?symbol=${selectedSymbol}&refresh=true`).then((r) => r.json()),
        fetch(`/api/market/minervini/screener?symbols=${selectedSymbol}&refresh=true`).then((r) => r.json()),
      ]);

      if (analysisRes.success && analysisRes.data) {
        setMinerviniData(analysisRes.data);
        const d = analysisRes.data;
        const targetSector = meta.sector || d.sector || 'Chung';

        // Persist scanned symbol into browser localStorage
        try {
          if (typeof window !== 'undefined') {
            const saved: string[] = JSON.parse(localStorage.getItem('yourfin_minervini_custom_scans') || '[]');
            if (!saved.includes(selectedSymbol)) {
              localStorage.setItem('yourfin_minervini_custom_scans', JSON.stringify([...saved, selectedSymbol]));
            }
          }
        } catch {}

        if (d.isStage2Eligible) {
          setScanFeedback({
            type: 'success',
            message: `🎉 ${selectedSymbol} ĐẠT CHUẨN MARK MINERVINI: ${d.passedCount}/8 tiêu chí Trend Template (Stage 2 Tăng trưởng), RS Rating: ${d.rsRating}/99. ĐÃ TỰ ĐỘNG THÊM VÀO BỘ LỌC VÀ NHÓM NGÀNH [${targetSector}]!`,
          });
        } else {
          setScanFeedback({
            type: 'warning',
            message: `⚠️ ${selectedSymbol}: Đạt ${d.passedCount}/8 tiêu chí Trend Template (${d.stageName || 'Chưa đạt Stage 2'}), RS Rating: ${d.rsRating}/99. ĐÃ TỰ ĐỘNG LƯU VÀO BỘ LỌC VÀ NHÓM NGÀNH [${targetSector}] ĐỂ BẠN THEO DÕI.`,
          });
        }
      }
    } catch (err: any) {
      setScanFeedback({
        type: 'error',
        message: `Lỗi khi quét mã ${selectedSymbol}: ${err.message || 'Không thể kết nối API'}`,
      });
    } finally {
      setIsScanningMinervini(false);
    }
  };

  const handleSwitchAndScanSymbol = (inputVal: string) => {
    const sym = inputVal.trim().toUpperCase();
    if (!sym || sym.length < 3 || sym.length > 8) return;
    setSelectedSymbol(sym);
    if (isMarketIndex(sym)) {
      setSelectedIndexSymbol(sym);
    }
    setQuickSymbolInput('');
    setScanFeedback(null);
  };

  const isIndex = isMarketIndex(selectedSymbol);
  const showOrderBook = hasOrderBook(selectedSymbol);
  // Chỉ số không có cổ đông, lãnh đạo, báo cáo tài chính, sổ lệnh: đang ở các tab đó thì về tab đầu
  const activeTab =
    (isIndex && ['shareholders', 'officers', 'financials'].includes(chosenTab)) || (!showOrderBook && chosenTab === 'orderbook') ? 'profile' : chosenTab;
  const indexMeta = getMarketIndexMeta(selectedSymbol);
  const tick = ticks[selectedSymbol];
  const meta: StockMetadata = indexMeta
    ? {
        symbol: indexMeta.symbol,
        name: indexMeta.name,
        exchange: indexMeta.exchange,
        sector: indexMeta.sector,
        isIndex: true,
      }
    : STOCK_META_MAP.get(selectedSymbol) || {
        symbol: selectedSymbol,
        name: isIndex ? `Chỉ số ${selectedSymbol}` : `Công ty Cổ phần ${selectedSymbol}`,
        exchange: isIndex ? (selectedSymbol.includes('HNX') ? 'HNX' : selectedSymbol === 'UPCOM' ? 'UPCOM' : 'HOSE') : 'HOSE',
        sector: isIndex ? 'Chỉ số thị trường' : 'Doanh nghiệp niêm yết',
        isIndex,
      };

  const isStarred = watchlistSymbols.includes(selectedSymbol);

  // Fetch verified real quote, company profile, foreign trading & Minervini Stage 2/RS when selectedSymbol changes
  useEffect(() => {
    if (!selectedSymbol) return;
    setIsLoading(true);

    const fetchQuote = () => {
      // Tab đang ẩn thì không cần gọi (tránh dữ liệu thừa)
      if (typeof document !== 'undefined' && document.hidden) return;
      fetch(`/api/market/quote?symbol=${selectedSymbol}`)
        .then((res) => res.json())
        .then((resData) => {
          const src = tickSourceFromApi(resData.source);
          if (resData.success && resData.data && src) {
            updateTick(resData.data, src);
          }
        })
        .catch(() => {});
    };

    fetchQuote();
    // Continuous live quote polling (every 4s) during trading session
    const quoteInterval = setInterval(fetchQuote, 4000);

    fetch(`/api/market/company?symbol=${selectedSymbol}`)
      .then((res) => res.json())
      .then((resData) => {
        if (resData.success && resData.data) {
          setCompanyData(resData.data);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));

    fetch(`/api/market/foreign?symbol=${selectedSymbol}`)
      .then((res) => res.json())
      .then((resData) => {
        if (resData.success && resData.data) {
          setForeignData(resData.data);
        }
      })
      .catch(() => {});

    // Fetch Minervini RS and Trend Template
    fetch(`/api/market/minervini/analysis?symbol=${selectedSymbol}`)
      .then((res) => res.json())
      .then((resData) => {
        if (resData.success && resData.data) {
          setMinerviniData(resData.data);
        }
      })
      .catch(() => {});

    return () => clearInterval(quoteInterval);
  }, [selectedSymbol, updateTick]);

  const isOutside = !isMarketTradingSession();
  const rawPrice = isIndex
    ? (tick?.price || 0)
    : (tick?.price || (minerviniData?.price ? Math.round(minerviniData.price * 1000) : 0));
  const price = rawPrice;

  const minerviniChg = minerviniData?.change ? (isIndex ? minerviniData.change : Math.round(minerviniData.change * 1000)) : 0;
  const minerviniPct = minerviniData?.changePct || 0;

  const change =
    isOutside && (!tick || tick.change === 0) && minerviniChg !== 0
      ? minerviniChg
      : (tick?.change !== undefined ? tick.change : minerviniChg);

  const changePercent =
    isOutside && (!tick || tick.changePercent === 0) && minerviniPct !== 0
      ? minerviniPct
      : (tick?.changePercent !== undefined ? tick.changePercent : minerviniPct);
  const isUp = change > 0;
  const isDown = change < 0;

  const refPrice = tick?.referencePrice || (price > 0 ? (isIndex ? Number((price - change).toFixed(2)) : Math.round(price - change)) : 0);
  const calculatedCeilFloor = calculateExchangeCeilFloor(refPrice, meta.exchange);
  const ceilPrice = isIndex ? Number((refPrice * 1.07).toFixed(2)) : (tick?.ceilingPrice || calculatedCeilFloor.ceilingPrice);
  const floorPrice = isIndex ? Number((refPrice * 0.93).toFixed(2)) : (tick?.floorPrice || calculatedCeilFloor.floorPrice);

  const priceColor = getStockPriceColor({
    price,
    refPrice,
    ceilPrice,
    floorPrice,
    change,
    changePercent,
    exchange: meta.exchange,
  });

  const colorClass = isIndex ? (isUp ? 'text-emerald-400' : isDown ? 'text-rose-400' : 'text-amber-400') : priceColor.colorClass;
  const bgBadgeClass = isIndex
    ? (isUp ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : isDown ? 'bg-rose-500/10 text-rose-400 border-rose-500/20' : 'bg-amber-500/10 text-amber-400 border-amber-500/20')
    : priceColor.badgeBgClass;

  const totalVol = tick?.totalVolume || tick?.volume || (minerviniData?.volume ? minerviniData.volume : 0);
  const rawHigh = tick?.high || 0;
  const rawLow = tick?.low || 0;
  const rawOpen = tick?.open || 0;
  const highPrice = isIndex ? (rawHigh || price) : (rawHigh > 0 ? (rawHigh < 1000 ? Math.round(rawHigh * 1000) : rawHigh) : 0);
  const lowPrice = isIndex ? (rawLow || price) : (rawLow > 0 ? (rawLow < 1000 ? Math.round(rawLow * 1000) : rawLow) : 0);
  const openPrice = isIndex ? (rawOpen || price) : (rawOpen > 0 ? (rawOpen < 1000 ? Math.round(rawOpen * 1000) : rawOpen) : 0);
  const matchValueBillion = tick?.totalValue ? tick.totalValue / 1_000_000_000 : (price > 0 && totalVol > 0 ? (price * totalVol) / 1_000_000_000 : 0);

  const info = companyData?.info;
  const shareholders = companyData?.shareholders || [];
  const officers = companyData?.officers || [];

  return (
    <div className="space-y-6">
      {/* Top Navigation & Stock Header Bar */}
      <div className="bg-zinc-950 border border-zinc-800/80 rounded-2xl p-5 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              onClick={onBackToOverview}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-zinc-100 text-xs font-medium transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Tổng quan</span>
            </button>
            <button
              onClick={() => setViewMode('screener')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-amber-300 text-xs font-medium transition-colors"
            >
              <Funnel className="w-3.5 h-3.5" />
              <span>Bộ lọc Minervini</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Symbol Switcher */}
            <div className="flex items-center gap-1.5 bg-zinc-900/80 border border-zinc-800 px-2.5 py-1 rounded-xl">
              <input
                type="text"
                placeholder="Đổi mã..."
                value={quickSymbolInput}
                onChange={(e) => setQuickSymbolInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickSymbolInput.trim().length >= 3) {
                    handleSwitchAndScanSymbol(quickSymbolInput);
                  }
                }}
                className="w-20 sm:w-24 text-xs font-mono bg-transparent text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
              />
              <button
                onClick={() => handleSwitchAndScanSymbol(quickSymbolInput)}
                disabled={quickSymbolInput.trim().length < 3}
                className="px-2 py-0.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-medium transition-colors disabled:opacity-30 cursor-pointer"
              >
                Xem
              </button>
            </div>

            {/* Nút QUÉT CHUẨN MINERVINI NỔI BẬT */}
            <button
              onClick={handleScanCurrentSymbol}
              disabled={isScanningMinervini}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-xs transition-colors active:scale-95 cursor-pointer disabled:opacity-50"
              title={`Quét tiêu chí Minervini cho ${selectedSymbol}`}
            >
              {isScanningMinervini ? (
                <ArrowClockwise className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkle className="w-3.5 h-3.5" weight="fill" />
              )}
              <span>{isScanningMinervini ? 'Đang quét...' : `Quét chuẩn (${selectedSymbol})`}</span>
            </button>

            <button
              onClick={() => toggleWatchlistSymbol(selectedSymbol)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                isStarred
                  ? 'bg-amber-400/10 border-amber-400/30 text-amber-300'
                  : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isStarred ? 'fill-amber-400' : ''}`} />
              <span>{isStarred ? 'Đang theo dõi' : 'Theo dõi'}</span>
            </button>

            {/* Nút Nhảy Nhanh Đến So Sánh Nổ Vol */}
            <button
              onClick={() => {
                setActiveTab('volume-surge');
                setTimeout(() => {
                  document.getElementById('stock-orderbook-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 50);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 font-mono text-xs font-bold transition-all active:scale-95 shadow-sm cursor-pointer"
              title={`So sánh đường cong thanh khoản & Nổ Vol của ${selectedSymbol}`}
            >
              <span>So Sánh Nổ Vol</span>
            </button>

            {/* Nút Nhảy Nhanh Đến Điểm Mua & Kỳ Vọng R:R Minervini */}
            <button
              onClick={() => {
                setActiveTab('minervini-expectancy');
                setTimeout(() => {
                  document.getElementById('stock-orderbook-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 50);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-mono text-xs font-bold transition-all active:scale-95 shadow-sm cursor-pointer"
              title={`Hàm kỳ vọng toán học & Cắt lỗ tối ưu theo Mark Minervini cho ${selectedSymbol}`}
            >
              <span>Kỳ Vọng R:R Minervini</span>
            </button>

            {/* Nút Nhảy Nhanh Đến Sổ Lệnh & Khớp Lệnh */}
            {showOrderBook && (
              <button
                onClick={() => {
                  setActiveTab('orderbook');
                  setTimeout(() => {
                    document.getElementById('stock-orderbook-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 50);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 font-mono text-xs font-bold transition-all active:scale-95 shadow-sm cursor-pointer"
                title={`Mở nhanh Sổ Lệnh & Nhật Ký Khớp Lệnh của ${selectedSymbol}`}
              >
                <span>Sổ Lệnh & Khớp Lệnh</span>
              </button>
            )}

            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono text-zinc-500">
              <Database className="w-3 h-3 text-emerald-500" />
              <span>Đã xác minh</span>
            </span>
          </div>
        </div>

        {/* Scan feedback alert banner if present */}
        {scanFeedback && (
          <div
            className={`mt-4 p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs font-mono transition-all animate-in fade-in ${
              scanFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : scanFeedback.type === 'warning'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            }`}
          >
            <div className="flex items-center gap-2 flex-wrap flex-1">
              {scanFeedback.type === 'success' && <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />}
              {scanFeedback.type === 'warning' && <Warning className="w-4 h-4 text-amber-400 shrink-0" />}
              {scanFeedback.type === 'error' && <X className="w-4 h-4 text-rose-400 shrink-0" />}
              <span className="font-medium">{scanFeedback.message}</span>
            </div>
            <div className="flex items-center gap-2">
              {scanFeedback.type !== 'error' && (
                <button
                  onClick={() => setViewMode('screener')}
                  className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-mono font-black text-xs transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1.5"
                >
                  <Sparkle className="w-3.5 h-3.5" weight="fill" />
                  <span>XEM TRONG BỘ LỌC MINERVINI</span>
                </button>
              )}
              <button
                onClick={() => setScanFeedback(null)}
                className="p-1 text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Stock Headline Info & Full-Width Realtime Telemetry Bar */}
        <div className="space-y-4 pt-4">
          {/* Row 1: Stock Identity & Minervini Telemetry */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
                <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">
                  {selectedSymbol}
                </h1>
                <span className="text-zinc-600 font-light select-none">|</span>
                <span className="text-xs font-mono text-zinc-400">
                  {meta.exchange}
                </span>
                <span className="text-zinc-600 font-light select-none">|</span>
                <span className="text-xs text-zinc-400">
                  {meta.sector}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">{meta.name}</p>
            </div>

            {/* Minervini Live RS Rating & Stage 2 Status OR Market Index Badge */}
            {isIndex ? (
              <div className="flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-cyan-950/40 border border-cyan-800/40 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                  <span className="text-cyan-300 font-mono font-bold">CHỈ SỐ THỊ TRƯỜNG</span>
                </div>
                <span className="text-zinc-700 font-light select-none">|</span>
                <span className="text-zinc-400 font-mono text-[11px]">Sở GDCK {meta.exchange}</span>
              </div>
            ) : (
              minerviniData && (
                <div className="flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80 text-xs">
                  {/* 1. RS Rating (Hero Stat) */}
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[11px] text-zinc-400 font-medium">RS Rating:</span>
                    <span className="font-mono font-bold text-amber-300 text-base leading-none">
                      {minerviniData.rsRating}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">/99</span>
                    {minerviniData.rsRating >= 80 && (
                      <span className="ml-1 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-400/30">
                        Leader
                      </span>
                    )}
                  </div>

                  <span className="text-zinc-700 font-light select-none">|</span>

                  {/* 2. Minervini Trend Template Criteria */}
                  <div className="flex items-center gap-1.5">
                    <span className={`w-1.5 h-1.5 rounded-full ${minerviniData.isStage2Eligible ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
                    <span className="text-zinc-300 font-medium">
                      {minerviniData.isStage2Eligible ? 'Stage 2 (8/8 Đạt)' : `${minerviniData.passedCount}/8 Tiêu chí`}
                    </span>
                  </div>

                  {minerviniData.sectorRank && (
                    <>
                      <span className="text-zinc-700 font-light select-none hidden sm:inline">|</span>
                      {/* 3. Sector Rank */}
                      <div className="hidden sm:flex items-center gap-1 text-zinc-400">
                        <span>{minerviniData.sectorRank}</span>
                        {minerviniData.sectorStatus && (
                          <span className="text-zinc-500">
                            ({minerviniData.sectorStatus})
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )
            )}
          </div>

          {/* Row 2: Full-Width Realtime Pricing & Market Telemetry Bar */}
          <div className="w-full flex flex-wrap xl:flex-nowrap items-center justify-between gap-y-3 gap-x-4 lg:gap-x-6 bg-zinc-900/70 border border-zinc-800/80 p-3.5 sm:p-4 rounded-2xl backdrop-blur-md shadow-xl">
            {/* 1. Giá khớp lệnh */}
            <div className="shrink-0 border-r border-zinc-800/80 pr-4 lg:pr-5">
              <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 block whitespace-nowrap">
                {isIndex ? 'ĐIỂM CHỈ SỐ' : 'GIÁ KHỚP LỆNH'}
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className={`text-2xl sm:text-3xl font-mono font-black tracking-tight whitespace-nowrap ${colorClass}`}>
                  {price > 0 ? (isIndex ? price.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : price.toLocaleString('vi-VN')) : '--'}
                </span>
                <span className="text-xs font-mono text-zinc-500 font-bold">{isIndex ? 'điểm' : 'đ'}</span>
              </div>
            </div>

            {/* 2. Biến động */}
            <div className="shrink-0 border-r border-zinc-800/80 pr-4 lg:pr-5">
              <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 block whitespace-nowrap">BIẾN ĐỘNG</span>
              <div className={`inline-flex items-center gap-1 mt-1 text-xs sm:text-sm font-mono font-bold whitespace-nowrap ${bgBadgeClass} px-2.5 py-0.5 rounded-xl border`}>
                {isUp ? <TrendUp className="w-3.5 h-3.5 shrink-0" /> : isDown ? <TrendDown className="w-3.5 h-3.5 shrink-0" /> : null}
                <span>
                  {change > 0 ? `+${change}` : change} ({changePercent > 0 ? `+${changePercent.toFixed(2)}` : changePercent.toFixed(2)}%)
                </span>
              </div>
            </div>

            {/* 3. Khung Trần / Sàn / TC */}
            <div className="shrink-0 border-r border-zinc-800/80 pr-4 lg:pr-5">
              <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 block whitespace-nowrap">
                {isIndex ? 'ĐÓNG CỬA TRƯỚC' : 'TRẦN / SÀN / TC'}
              </span>
              {isIndex ? (
                <div className="mt-1 text-xs font-mono font-bold text-amber-400 whitespace-nowrap">
                  {refPrice > 0 ? refPrice.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '--'} <span className="text-[10px] text-zinc-500 font-normal">điểm</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 sm:gap-2 mt-1 text-xs font-mono font-bold whitespace-nowrap">
                  <span className="text-fuchsia-400" title="Giá Trần (CE)">{ceilPrice > 0 ? ceilPrice.toLocaleString('vi-VN') : '--'}</span>
                  <span className="text-zinc-600">/</span>
                  <span className="text-cyan-400" title="Giá Sàn (FL)">{floorPrice > 0 ? floorPrice.toLocaleString('vi-VN') : '--'}</span>
                  <span className="text-zinc-600">/</span>
                  <span className="text-amber-400" title="Tham Chiếu (TC)">{refPrice > 0 ? refPrice.toLocaleString('vi-VN') : '--'}</span>
                </div>
              )}
            </div>

            {/* 4. Cao / Thấp trong phiên */}
            <div className="shrink-0 border-r border-zinc-800/80 pr-4 lg:pr-5">
              <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 block whitespace-nowrap">CAO / THẤP PHIÊN</span>
              <div className="flex items-center gap-1.5 mt-1 text-xs font-mono font-bold whitespace-nowrap">
                <span className="text-emerald-400">{highPrice > 0 ? (isIndex ? highPrice.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : highPrice.toLocaleString('vi-VN')) : '--'}</span>
                <span className="text-zinc-600">/</span>
                <span className="text-rose-400">{lowPrice > 0 ? (isIndex ? lowPrice.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : lowPrice.toLocaleString('vi-VN')) : '--'}</span>
              </div>
            </div>

            {/* 5. Mở cửa */}
            <div className="shrink-0 border-r border-zinc-800/80 pr-4 lg:pr-5">
              <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 block whitespace-nowrap">
                {isIndex ? 'ĐIỂM MỞ CỬA' : 'GIÁ MỞ CỬA'}
              </span>
              <div className="mt-1 text-xs font-mono font-bold text-zinc-200 whitespace-nowrap">
                {openPrice > 0 ? (isIndex ? openPrice.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : openPrice.toLocaleString('vi-VN')) : (refPrice > 0 ? (isIndex ? refPrice.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : refPrice.toLocaleString('vi-VN')) : '--')}
              </div>
            </div>

            {/* 6. Tổng khối lượng */}
            <div className="shrink-0 border-r border-zinc-800/80 pr-4 lg:pr-5">
              <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 block whitespace-nowrap">TỔNG KHỐI LƯỢNG</span>
              <div className="mt-1 text-xs font-mono font-bold text-cyan-400 whitespace-nowrap">
                {totalVol > 0 ? totalVol.toLocaleString('vi-VN') : '--'} <span className="text-[10px] text-zinc-500 font-normal">cp</span>
              </div>
            </div>

            {/* 7. Giá trị giao dịch */}
            <div className="shrink-0">
              <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 block whitespace-nowrap">GIÁ TRỊ GD</span>
              <div className="mt-1 text-xs font-mono font-bold text-amber-300 whitespace-nowrap">
                {matchValueBillion > 0 ? `${matchValueBillion.toFixed(2)} tỷ` : '--'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {!isIndex && <JournalStockStrip key={selectedSymbol} symbol={selectedSymbol} livePrice={price > 0 ? price / 1000 : null} />}

      {/* Main Terminal Grid: Candlestick Chart (Expanded Space) + Minervini Strategy Terminal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        <div className="lg:col-span-8 2xl:col-span-9">
          <MarketCandleChart />
        </div>
        <div className="lg:col-span-4 2xl:col-span-3 h-[550px] lg:h-[580px] flex flex-col overflow-hidden bg-zinc-950/95 border border-zinc-800/80 rounded-2xl shadow-xl">
          <MinerviniStrategyPanel symbol={selectedSymbol} />
        </div>
      </div>

      {!isMarketIndex(selectedSymbol) && <StockShortTermPanel symbol={selectedSymbol} />}

      {/* Corporate Deep Dive Workspace (Tabs: Sổ Lệnh, Hồ Sơ, Cổ Đông, Lãnh Đạo, Chỉ Số TC, Khối Ngoại) */}
      <div id="stock-orderbook-section" className="bg-zinc-950/90 border border-zinc-800/80 rounded-2xl overflow-hidden shadow-xl scroll-mt-6">
        {/* Tab Navigation */}
        <div className="flex flex-wrap items-center gap-2 p-3 bg-zinc-900/60 border-b border-zinc-800/80">
          <button
            onClick={() => setActiveTab('profile')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
              activeTab === 'profile'
                ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
            }`}
          >
            <Buildings className="w-4 h-4" />
            <span>{isIndex ? 'Thông Tin Chỉ Số' : 'Hồ Sơ Doanh Nghiệp'}</span>
          </button>

          {/* Tab So Sánh Nổ Vol (Volume Surge) */}
          <button
            onClick={() => setActiveTab('volume-surge')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
              activeTab === 'volume-surge'
                ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
            }`}
          >
            <span>So Sánh Nổ Vol</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          </button>

          {/* Tab Kỳ Vọng & Cắt Lỗ Minervini */}
          <button
            onClick={() => setActiveTab('minervini-expectancy')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
              activeTab === 'minervini-expectancy'
                ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
            }`}
          >
            <span>Kỳ Vọng & Cắt Lỗ (Minervini)</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          </button>

          {/* Đưa Tab Sổ Lệnh & Dòng Tiền lên vị trí ưu tiên ngay cạnh Hồ Sơ */}
          {showOrderBook && (
            <button
              onClick={() => setActiveTab('orderbook')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
                activeTab === 'orderbook'
                  ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              <ListNumbers className="w-4 h-4" />
              <span>Sổ Lệnh & Dòng Tiền (Order Book)</span>
            </button>
          )}

          {!isIndex && (
            <>
              <button
                onClick={() => setActiveTab('shareholders')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
                  activeTab === 'shareholders'
                    ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Cổ Đông & Sở Hữu ({shareholders.length})</span>
              </button>

              <button
                onClick={() => setActiveTab('officers')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
                  activeTab === 'officers'
                    ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
                }`}
              >
                <UserGear className="w-4 h-4" />
                <span>Ban Lãnh Đạo & HĐQT ({officers.length})</span>
              </button>

              <button
                onClick={() => setActiveTab('financials')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
                  activeTab === 'financials'
                    ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
                }`}
              >
                <Scales className="w-4 h-4" />
                <span>Phân Tích Cơ Bản</span>
              </button>
            </>
          )}

          <button
            onClick={() => setActiveTab('foreign')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
              activeTab === 'foreign'
                ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
            }`}
          >
            <CurrencyCircleDollar className="w-4 h-4" />
            <span>Khối Ngoại Giao Dịch</span>
          </button>
        </div>

        {/* Tab Content Panel */}
        <div className="p-6">
          {isLoading && activeTab !== 'financials' && (
            <div className="py-12 text-center text-xs font-mono text-zinc-500 animate-pulse">
              Đang tải dữ liệu hồ sơ từ hệ thống...
            </div>
          )}

          {!isLoading && activeTab === 'profile' && (
            isIndex ? (
              <div className="space-y-6">
                {/* Core index metrics grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                    <span className="text-[10px] font-mono text-zinc-500 block uppercase">Phân Loại</span>
                    <span className="text-base font-mono font-bold text-cyan-400 mt-1 block">
                      Chỉ Số Thị Trường
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                    <span className="text-[10px] font-mono text-zinc-500 block uppercase">Sàn Giao Dịch</span>
                    <span className="text-base font-mono font-bold text-zinc-100 mt-1 block">
                      {meta.exchange}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                    <span className="text-[10px] font-mono text-zinc-500 block uppercase">Đơn Vị Đo Lường</span>
                    <span className="text-base font-mono font-bold text-emerald-400 mt-1 block">
                      Điểm Số (Points)
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                    <span className="text-[10px] font-mono text-zinc-500 block uppercase">Nguồn Dữ Liệu</span>
                    <span className="text-base font-mono font-bold text-zinc-100 mt-1 block">
                      DNSE
                    </span>
                  </div>
                </div>

                {/* Index Methodology & Overview */}
                <div className="p-5 rounded-2xl bg-zinc-900/30 border border-zinc-800/60 space-y-3">
                  <h3 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-cyan-400" />
                    Giới Thiệu Chỉ Số & Quy Chuẩn Tính Toán
                  </h3>
                  <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-line">
                    {info?.business_model || `${meta.name} là chỉ số đo lường hiệu suất của rổ cổ phiếu niêm yết trên sàn ${meta.exchange}. Được tính toán dựa trên phương pháp trọng số vốn hóa thị trường có điều chỉnh tỷ lệ tự do chuyển nhượng (free-float), phản ánh xu hướng toàn diện của dòng tiền và sức khỏe thị trường chứng khoán Việt Nam.`}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
              {/* Core metrics grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                  <span className="text-[10px] font-mono text-zinc-500 block uppercase">Vốn Điều Lệ</span>
                  <span className="text-base font-mono font-bold text-zinc-100 mt-1 block">
                    {info?.charter_capital ? `${info.charter_capital.toLocaleString('vi-VN')} tỷ VNĐ` : '--'}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                  <span className="text-[10px] font-mono text-zinc-500 block uppercase">CP Lưu Hành</span>
                  <span className="text-base font-mono font-bold text-zinc-100 mt-1 block">
                    {info?.outstanding_shares ? `${(info.outstanding_shares / 1000000).toFixed(1)} tr CP` : '--'}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                  <span className="text-[10px] font-mono text-zinc-500 block uppercase">Ngày Niêm Yết</span>
                  <span className="text-base font-mono font-bold text-zinc-100 mt-1 block">
                    {info?.listing_date || '--'}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70">
                  <span className="text-[10px] font-mono text-zinc-500 block uppercase">Nhân Sự</span>
                  <span className="text-base font-mono font-bold text-zinc-100 mt-1 block">
                    {info?.number_of_employees ? `${info.number_of_employees.toLocaleString('vi-VN')} người` : '--'}
                  </span>
                </div>
              </div>

              {/* Business Model & Operations */}
              <div className="p-5 rounded-2xl bg-zinc-900/30 border border-zinc-800/60 space-y-3">
                <h3 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Mô Hình Kinh Doanh & Hoạt Động Cốt Lõi
                </h3>
                <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-line">
                  {info?.business_model || `${meta.name} hoạt động chuyên sâu trong lĩnh vực ${meta.sector}.`}
                </p>
              </div>

              {/* Corporate Contact & Identity */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl bg-zinc-900/40 border border-zinc-800/60 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Người Đại Diện / CEO:</span>
                    <span className="font-mono font-bold text-zinc-200">{info?.ceo_name || '--'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Đơn vị Kiểm toán:</span>
                    <span className="font-mono text-zinc-300">{info?.auditor || 'KPMG / Ernst & Young'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Mã Số Thuế:</span>
                    <span className="font-mono text-zinc-300">{info?.tax_id || '--'}</span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-zinc-900/40 border border-zinc-800/60 space-y-2.5">
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-zinc-500 shrink-0">Trụ sở:</span>
                    <span className="text-right text-zinc-300 truncate">{info?.address || 'Hà Nội / TP.HCM'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Trang web:</span>
                    {info?.website ? (
                      <a href={info.website} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline flex items-center gap-1 font-mono">
                        <Globe className="w-3.5 h-3.5" />
                        {info.website}
                      </a>
                    ) : (
                      <span className="text-zinc-500 font-mono">--</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}

          {!isLoading && activeTab === 'shareholders' && (
            <ShareholderStructureView companyData={companyData} livePrice={price} />
          )}

          {!isLoading && activeTab === 'officers' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-zinc-200">Hội Đồng Quản Trị & Ban Điều Hành</h3>
                <span className="text-xs font-mono text-zinc-500">Nhiệm kỳ hiện tại</span>
              </div>

              {officers.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500 font-mono">Chưa có dữ liệu ban lãnh đạo</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {officers.map((off, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl bg-zinc-900/40 border border-zinc-800/60 flex items-center justify-between">
                      <div>
                        <div className="font-sans font-bold text-xs text-zinc-200">{off.name}</div>
                        <div className="text-[11px] font-mono text-emerald-400 mt-0.5">{off.owner_code}</div>
                      </div>
                      {off.from_date && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">
                          Từ {off.from_date}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'financials' && (
            <FundamentalsTab symbol={selectedSymbol} price={price} minervini={minerviniData} onSelectSymbol={setSelectedSymbol} />
          )}

          {!isLoading && activeTab === 'foreign' && (
            <div className="space-y-4">
              {foreignData ? (
                <>
                  <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/70 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <span className="text-xs font-medium text-zinc-400">Khối Ngoại Giao Dịch Phiên Gần Nhất</span>
                      <div className="flex items-center gap-2 mt-1">
                        <span
                          className={`text-xl font-mono font-bold ${
                            foreignData.foreignNetVolume > 0
                              ? 'text-emerald-400'
                              : foreignData.foreignNetVolume < 0
                              ? 'text-rose-400'
                              : 'text-zinc-300'
                          }`}
                        >
                          {foreignData.foreignNetVolume > 0 ? '+' : ''}
                          {foreignData.foreignNetVolume.toLocaleString('vi-VN')} CP
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                            foreignData.foreignNetVolume > 0
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : foreignData.foreignNetVolume < 0
                              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                          }`}
                        >
                          {foreignData.foreignNetVolume > 0
                            ? 'Mua Ròng'
                            : foreignData.foreignNetVolume < 0
                            ? 'Bán Ròng'
                            : 'Cân Bằng'}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-zinc-400 mt-1">
                        Giá trị ròng:{' '}
                        <strong
                          className={
                            foreignData.foreignNetValue >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {foreignData.foreignNetValue >= 0 ? '+' : ''}
                          {(foreignData.foreignNetValue / 1_000_000_000).toFixed(2)} Tỷ VNĐ
                        </strong>
                      </div>
                    </div>

                    <div className="flex flex-col items-start md:items-end gap-1.5">
                      <span className="px-3 py-1 rounded-xl bg-zinc-800/80 border border-zinc-700/60 text-zinc-200 text-xs font-mono">
                        Tỷ lệ hở Room:{' '}
                        <strong className="text-emerald-400 font-bold">
                          {foreignData.roomRemainingPercent}%
                        </strong>
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500">
                        Room ngoại sở hữu: {foreignData.roomUsedPercent}%
                      </span>
                    </div>
                  </div>

                  {/* Chi tiết Mua/Bán & Room */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-zinc-900/30 border border-zinc-800/60">
                      <span className="text-[10px] font-mono text-zinc-500 block uppercase">Khối Ngoại Mua</span>
                      <span className="text-sm font-mono font-bold text-emerald-400 mt-1 block">
                        +{foreignData.foreignBuyVolume.toLocaleString('vi-VN')} CP
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 block mt-0.5">
                        {(foreignData.foreignBuyValue / 1_000_000_000).toFixed(2)} Tỷ VNĐ
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-zinc-900/30 border border-zinc-800/60">
                      <span className="text-[10px] font-mono text-zinc-500 block uppercase">Khối Ngoại Bán</span>
                      <span className="text-sm font-mono font-bold text-rose-400 mt-1 block">
                        -{foreignData.foreignSellVolume.toLocaleString('vi-VN')} CP
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 block mt-0.5">
                        {(foreignData.foreignSellValue / 1_000_000_000).toFixed(2)} Tỷ VNĐ
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-zinc-900/30 border border-zinc-800/60">
                      <span className="text-[10px] font-mono text-zinc-500 block uppercase">Room Còn Trống</span>
                      <span className="text-sm font-mono font-bold text-zinc-200 mt-1 block">
                        {foreignData.currentRoom.toLocaleString('vi-VN')} CP
                      </span>
                      <span className="text-[11px] font-mono text-emerald-400 block mt-0.5">
                        {foreignData.roomRemainingPercent}% room trống
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-zinc-900/30 border border-zinc-800/60">
                      <span className="text-[10px] font-mono text-zinc-500 block uppercase">Tổng Room Tối Đa</span>
                      <span className="text-sm font-mono font-bold text-zinc-200 mt-1 block">
                        {foreignData.totalRoom.toLocaleString('vi-VN')} CP
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 block mt-0.5">
                        {foreignData.roomUsedPercent}% đã sở hữu
                      </span>
                    </div>
                  </div>

                  {/* Thanh trực quan Room Sở Hữu */}
                  <div className="p-3.5 rounded-xl bg-zinc-900/40 border border-zinc-800/60 space-y-2">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-zinc-400">Tỷ lệ lấp đầy Room nước ngoài</span>
                      <span className="text-zinc-200 font-bold">{foreignData.roomUsedPercent}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(foreignData.roomUsedPercent, 100)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] font-mono text-zinc-500 pt-0.5">
                      <span>Đã sở hữu: {(foreignData.totalRoom - foreignData.currentRoom).toLocaleString('vi-VN')} CP</span>
                      <span>Còn trống: {foreignData.currentRoom.toLocaleString('vi-VN')} CP</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-6 text-center text-xs text-zinc-500 font-mono">
                  Đang tải dữ liệu giao dịch khối ngoại thời gian thực từ sàn...
                </div>
              )}
            </div>
          )}

          {!isLoading && activeTab === 'volume-surge' && (
            <VolumeSurgeTracker symbol={selectedSymbol} />
          )}

          {!isLoading && activeTab === 'minervini-expectancy' && (
            <div className="p-4 sm:p-6">
              <MinerviniExpectancyCalculator initialSymbol={selectedSymbol} initialPrice={price} />
            </div>
          )}

          {!isLoading && activeTab === 'orderbook' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
              {/* Cột trái: Sổ lệnh 3 bước giá dư mua / dư bán */}
              <div className="xl:col-span-5 flex flex-col">
                <OrderBook />
              </div>
              {/* Cột phải: Dòng tiền Cá Mập / Sói / Cừu & Nhật ký khớp lệnh chi tiết */}
              <div className="xl:col-span-7 flex flex-col">
                <InvestorFlowAnalysis />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
