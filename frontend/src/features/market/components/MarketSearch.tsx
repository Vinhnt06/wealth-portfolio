'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { MagnifyingGlass, Command, X, TrendUp, Star, ChartLine, Globe } from '@phosphor-icons/react';
import { useMarketStore } from '../store/marketStore';
import { tickSourceFromApi } from '../utils/tickGuard';

import stockDatabase from '../data/stockDatabase.json';
import { getStockPriceColor } from '../utils/priceColors';
import { isMarketTradingSession } from '../utils/marketHours';
import { VN_MARKET_INDEXES, isMarketIndex, getMarketIndexMeta } from '../constants/marketIndexes';
import { GLOBAL_KIND_LABEL, GLOBAL_PRESETS, matchPresets, toAsset } from '../constants/globalAssets';
import type { GlobalAsset } from '../store/marketStore';

export interface SearchItem {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  isIndex?: boolean;
}

const VN_STOCK_DATABASE = stockDatabase as Array<{
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
}>;


// Popular market leaders for auto-suggestion when search query is empty
const POPULAR_LEADER_SYMBOLS = ['HPG', 'VCB', 'FPT', 'SSI', 'TCB', 'VHM', 'MBB', 'MWG', 'VNM', 'STB', 'DGC', 'GAS'];

export const MarketSearch: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [screenerMap, setScreenerMap] = useState<Record<string, { price: number; changePercent: number; rsRating: number; volume: number }>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  const {
    setSelectedSymbol,
    selectedSymbol,
    ticks,
    indexes,
    setSelectedIndexSymbol,
    toggleWatchlistSymbol,
    watchlistSymbols,
    updateTick,
    closeQuickView,
    setViewMode,
    openGlobalAsset,
  } = useMarketStore();
  const [remoteGlobal, setRemoteGlobal] = useState<{ term: string; items: (GlobalAsset & { exchange?: string })[] }>({ term: '', items: [] });

  // Helper to normalize any stock price input cleanly into VND
  const normalizeToVnd = (p: number | null | undefined): number | null => {
    if (!p || isNaN(p) || p <= 0) return null;
    return p < 1000 ? Math.round(p * 1000) : Math.round(p);
  };

  // Preload verified real universe data (DNSE candles & true Minervini RS ratings)
  useEffect(() => {
    fetch('/api/market/minervini/screener?minMktCap=0&minVol=0&minRS=1&stage2=false')
      .then((res) => res.json())
      .then((resData) => {
        if (resData.success && Array.isArray(resData.data)) {
          const map: Record<string, { price: number; changePercent: number; rsRating: number; volume: number }> = {};
          resData.data.forEach((item: any) => {
            const rawP = Number(item.price);
            const vnd = normalizeToVnd(rawP) || 0;
            const chg = item.changePct !== undefined ? Number(item.changePct) : (item.changePercent !== undefined ? Number(item.changePercent) : 0);
            map[item.symbol] = {
              price: vnd,
              changePercent: chg,
              rsRating: item.rsRating,
              volume: item.volume,
            };
          });
          setScreenerMap(map);
        }
      })
      .catch(() => {});
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Shortcut key handling (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const q = query.trim().toLowerCase();
  const qClean = q.replace(/[-_\s]/g, '');

  const filtered = useMemo<SearchItem[]>(() => {
    if (!q) {
      // Khi chưa gõ gì: Tự động đề xuất toàn bộ các Chỉ số thị trường trước, sau đó là Top cổ phiếu tâm điểm
      const popularStocks = POPULAR_LEADER_SYMBOLS.map((sym) =>
        VN_STOCK_DATABASE.find((s) => s.symbol === sym)
      ).filter(Boolean) as SearchItem[];
      return [...VN_MARKET_INDEXES, ...popularStocks];
    }

    // Kiểm tra nếu người dùng tìm kiếm từ khóa chỉ số
    const isExplicitIndexQuery = [
      'chiso',
      'chỉ số',
      'chi so',
      'index',
      'market',
      'vni',
      'thitruong',
      'thị trường',
      'vn-index',
      'vnindex',
    ].some((k) => qClean.includes(k.replace(/[-_\s]/g, '')) || q.includes(k));

    // Lọc các chỉ số thị trường
    const matchedIndices = VN_MARKET_INDEXES.filter((idx) => {
      if (isExplicitIndexQuery) return true;
      const symClean = idx.symbol.toLowerCase();
      const nameClean = idx.name.toLowerCase();
      const aliasesMatch = idx.aliases.some((al) => al.toLowerCase().replace(/[-_\s]/g, '').includes(qClean));
      return (
        symClean.includes(qClean) ||
        nameClean.includes(q) ||
        aliasesMatch
      );
    });

    // Lọc cổ phiếu thông thường
    const matchedStocks = VN_STOCK_DATABASE.filter(
      (item) =>
        item.symbol.toLowerCase().includes(qClean) ||
        item.name.toLowerCase().includes(q) ||
        item.sector.toLowerCase().includes(q)
    );

    matchedStocks.sort((a, b) => {
      const aSym = a.symbol.toLowerCase();
      const bSym = b.symbol.toLowerCase();
      if (aSym === qClean && bSym !== qClean) return -1;
      if (bSym === qClean && aSym !== qClean) return 1;
      if (aSym.startsWith(qClean) && !bSym.startsWith(qClean)) return -1;
      if (bSym.startsWith(qClean) && !aSym.startsWith(qClean)) return 1;
      if (aSym.includes(qClean) && bSym.includes(qClean)) {
        if (aSym.length !== bSym.length) return aSym.length - bSym.length;
      }
      return aSym.localeCompare(bSym);
    });

    // Ưu tiên hiển thị Chỉ số thị trường lên đầu danh sách tìm kiếm
    return [...matchedIndices, ...matchedStocks].slice(0, 18);
  }, [q, qClean]);

  // Tài sản quốc tế: gợi ý sẵn (gõ tiếng Việt được) + tìm trên Yahoo Finance
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    let alive = true;
    const timer = setTimeout(() => {
      fetch(`/api/global/search?q=${encodeURIComponent(term)}`)
        .then((r) => r.json())
        .then((j) => alive && setRemoteGlobal({ term, items: j.success ? j.data : [] }))
        .catch(() => alive && setRemoteGlobal({ term, items: [] }));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);

  const globalItems = useMemo<(GlobalAsset & { exchange?: string })[]>(() => {
    if (!q) return GLOBAL_PRESETS.slice(0, 5).map(toAsset);
    const local = matchPresets(q);
    // Từ khóa đã khớp gợi ý sẵn (thường là tiếng Việt như "dầu") thì Yahoo chỉ trả kết quả nhiễu
    if (local.length) return local;
    const seen = new Set(local.map((x) => x.symbol));
    // chỉ dùng kết quả tìm của đúng từ khóa đang gõ
    const remote = remoteGlobal.term === query.trim() ? remoteGlobal.items : [];
    return [...local, ...remote.filter((x) => !seen.has(x.symbol))].slice(0, 8);
  }, [q, query, remoteGlobal]);

  // Gõ đúng tên hàng hóa/crypto quen thuộc (vàng, dầu, bitcoin…) thì đưa mục quốc tế lên đầu
  const presetHit = q.length > 0 && matchPresets(q).length > 0;

  const handleSelectGlobal = (asset: GlobalAsset) => {
    openGlobalAsset({ symbol: asset.symbol, name: asset.name, kind: asset.kind });
    closeQuickView();
    setIsOpen(false);
    setQuery('');
    if (pathname !== '/market') router.push('/market?tab=global');
  };

  // Lazy fetch quote for top visible items in search popup if neither tick nor screener exists
  useEffect(() => {
    if (!isOpen || filtered.length === 0) return;
    const topSymbols = filtered.slice(0, 4).map((f) => f.symbol);
    topSymbols.forEach((sym) => {
      if (!ticks[sym] && !screenerMap[sym]) {
        fetch(`/api/market/quote?symbol=${sym}`)
          .then((res) => res.json())
          .then((resData) => {
            const src = tickSourceFromApi(resData.source);
            if (resData.success && resData.data && src) {
              updateTick(resData.data, src);
            }
          })
          .catch(() => {});
      }
    });
  }, [isOpen, filtered, ticks, screenerMap, updateTick]);

  const handleSelect = (symbol: string) => {
    const s = symbol.toUpperCase().trim();
    const isIdx = isMarketIndex(s);
    setSelectedSymbol(s);
    if (isIdx) {
      setSelectedIndexSymbol(s);
    }
    setViewMode('detail');
    closeQuickView();
    setIsOpen(false);
    setQuery('');

    if (pathname !== '/market') {
      router.push('/market');
    }

    // Instant quote fetch with failover
    fetch(`/api/market/quote?symbol=${s}`)
      .then((res) => res.json())
      .then((resData) => {
        const src = tickSourceFromApi(resData.source);
        if (resData.success && resData.data && src) {
          const d = resData.data;
          updateTick({
            symbol: d.symbol,
            price: d.price,
            change: d.change,
            changePercent: d.changePercent,
            volume: Math.floor(d.volume / 10),
            totalVolume: d.volume,
            high: d.high,
            low: d.low,
            open: d.open,
            referencePrice: d.referencePrice,
            ceilingPrice: d.ceilingPrice,
            floorPrice: d.floorPrice,
            timestamp: d.timestamp,
            matchType: 'B',
          }, src);
        }
      })
      .catch(() => {});
  };

  const handleKeyDownInput = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (presetHit && globalItems.length > 0) {
        handleSelectGlobal(globalItems[0]);
      } else if (filtered.length > 0) {
        handleSelect(filtered[0].symbol);
      } else if (globalItems.length > 0) {
        handleSelectGlobal(globalItems[0]);
      } else if (query.trim()) {
        handleSelect(query.trim());
      }
    }
  };

  // Group items when query is empty or when indices exist
  const indexItems = filtered.filter((item) => item.isIndex);
  const stockItems = filtered.filter((item) => !item.isIndex);

  const renderItemRow = (item: SearchItem) => {
    const isSelected = selectedSymbol === item.symbol;

    if (item.isIndex) {
      // Dữ liệu chỉ số thị trường (VNINDEX, VN30, HNX, UPCOM)
      const liveIndex = indexes[item.symbol];
      const liveTick = ticks[item.symbol];
      const val = liveIndex?.value ?? liveTick?.price;
      const chg = liveIndex?.change ?? liveTick?.change ?? 0;
      const pct = liveIndex?.changePercent ?? liveTick?.changePercent ?? 0;
      const isPositive = chg >= 0;

      const valDisplay = val ? val.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '--';
      const pctDisplay = val ? (pct > 0 ? `+${pct.toFixed(2)}%` : `${pct.toFixed(2)}%`) : '--';

      return (
        <div
          key={item.symbol}
          onClick={() => handleSelect(item.symbol)}
          className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors ${
            isSelected
              ? 'bg-cyan-950/60 border border-cyan-500/50 shadow-sm'
              : 'hover:bg-zinc-900/80'
          }`}
        >
          {/* Left: Index Icon + Symbol + Exchange + Index Badge + Name */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-cyan-950/80 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <ChartLine className="w-3.5 h-3.5 text-cyan-400" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono font-black text-xs sm:text-sm text-cyan-200">{item.symbol}</span>
                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-zinc-800 text-zinc-400">
                  {item.exchange}
                </span>
                <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  CHỈ SỐ
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 truncate max-w-[180px] sm:max-w-[210px] font-sans">
                {item.name}
              </p>
            </div>
          </div>

          {/* Right: Live Index Value + Change % */}
          <div className="text-right shrink-0 pl-2">
            <div className="flex items-baseline justify-end gap-1 font-mono">
              <span className={`text-xs sm:text-sm font-black ${isPositive ? 'text-emerald-400' : 'text-rose-400'}`}>
                {valDisplay}
              </span>
              <span className="text-[9px] text-zinc-500">điểm</span>
            </div>
            <div className="flex items-center gap-1 justify-end mt-0.5 font-mono text-[10px] font-bold">
              {val ? (
                <span className={`px-1.5 py-0.2 rounded border ${isPositive ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-rose-500/10 text-rose-400 border-rose-500/30'}`}>
                  {pctDisplay}
                </span>
              ) : (
                <span className="text-[9px] text-zinc-500 font-mono">Đang cập nhật</span>
              )}
            </div>
          </div>
        </div>
      );
    }

    // Dữ liệu cổ phiếu thông thường
    const liveTick = ticks[item.symbol];
    const screenerItem = screenerMap[item.symbol];

    const rawPrice = liveTick?.price ?? (screenerItem ? screenerItem.price : null);
    const price = normalizeToVnd(rawPrice);

    const rawRef = liveTick?.referencePrice ?? (screenerItem && price ? Math.round(price / (1 + (screenerItem.changePercent || 0) / 100)) : price);
    const ref = normalizeToVnd(rawRef);

    const isOutsideHours = !isMarketTradingSession();
    const change = liveTick?.change ?? (price && ref ? price - ref : 0);
    const changePercent =
      isOutsideHours && (!liveTick || liveTick.changePercent === 0) && screenerItem?.changePercent
        ? screenerItem.changePercent
        : (liveTick?.changePercent ?? (screenerItem?.changePercent ?? (price && ref && ref > 0 ? ((price - ref) / ref) * 100 : 0)));
    const isStarred = watchlistSymbols.includes(item.symbol);

    const priceColor = getStockPriceColor({
      price,
      refPrice: ref,
      change,
      changePercent,
      exchange: item.exchange,
    });

    // Chỉ hiện RS đã tính thật từ bộ lọc; mã ngoài rổ để trống, không suy từ % tăng trong ngày
    const rsRating = screenerItem?.rsRating ?? null;

    const priceDisplayK = price ? (price / 1000).toFixed(2) : '--';
    const pctDisplay = changePercent !== undefined && price ? (changePercent > 0 ? `+${changePercent.toFixed(2)}%` : `${changePercent.toFixed(2)}%`) : '--';

    return (
      <div
        key={item.symbol}
        onClick={() => handleSelect(item.symbol)}
        className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors ${
          isSelected
            ? 'bg-emerald-950/50 border border-emerald-500/40 shadow-sm'
            : 'hover:bg-zinc-900/80'
        }`}
      >
        {/* Left: Star + Symbol + Exchange + Company Name */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleWatchlistSymbol(item.symbol);
            }}
            className="text-zinc-500 hover:text-amber-400 transition-colors shrink-0"
            title={isStarred ? 'Bỏ theo dõi' : 'Thêm vào theo dõi'}
          >
            <Star className={`w-3.5 h-3.5 ${isStarred ? 'text-amber-400 fill-amber-400' : ''}`} />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono font-black text-xs sm:text-sm text-zinc-100">{item.symbol}</span>
              <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-zinc-800 text-zinc-400">
                {item.exchange}
              </span>
              {rsRating ? (
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold border ${
                  rsRating >= 80
                    ? 'bg-amber-500/20 text-amber-300 border-amber-400/50 shadow-[0_0_8px_rgba(245,158,11,0.2)]'
                    : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                }`}>
                  RS {rsRating}
                </span>
              ) : (
                <span className="px-1.5 py-0.2 rounded text-[9px] font-mono text-zinc-500 bg-zinc-900 border border-zinc-800">
                  RS --
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400 truncate max-w-[180px] sm:max-w-[210px] font-sans">
              {item.name}
            </p>
          </div>
        </div>

        {/* Right: Live Price + Change % */}
        <div className="text-right shrink-0 pl-2">
          <div className="flex items-baseline justify-end gap-1 font-mono">
            <span className={`text-xs sm:text-sm font-black ${priceColor.colorClass}`}>
              {priceDisplayK !== '--' ? priceDisplayK : '--'}
            </span>
            {price && (
              <span className="text-[9px] text-zinc-500">({price.toLocaleString('vi-VN')}đ)</span>
            )}
          </div>
          <div className="flex items-center gap-1 justify-end mt-0.5 font-mono text-[10px] font-bold">
            {price ? (
              <span className={`px-1.5 py-0.2 rounded border ${priceColor.badgeBgClass}`}>
                {pctDisplay}
              </span>
            ) : (
              <span className="text-[9px] text-zinc-500 font-mono">Đang cập nhật</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative w-full z-[9999]">
      {/* Direct Header Search Input */}
      <div
        className={`flex items-center px-3 py-2 bg-zinc-900/90 border rounded-xl transition-all shadow-inner ${
          isOpen ? 'border-emerald-500/50 ring-2 ring-emerald-500/20 bg-zinc-950' : 'border-zinc-800 hover:border-zinc-700'
        }`}
      >
        <MagnifyingGlass className="w-4 h-4 text-emerald-400 mr-2 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDownInput}
          placeholder="Tìm mã CP, chỉ số, crypto, cổ phiếu Mỹ, vàng, dầu…"
          className="w-full bg-transparent text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none"
        />
        {query ? (
          <button
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="p-1 text-zinc-400 hover:text-zinc-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd className="flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-mono bg-zinc-800 border border-zinc-700/60 rounded text-zinc-400 ml-1">
            <Command className="w-2.5 h-2.5" />K
          </kbd>
        )}
      </div>

      {/* Floating Autocomplete Dropdown List with Indices + Stocks + RS */}
      {isOpen && (
        <div className="fixed left-4 right-4 sm:absolute sm:left-0 sm:right-auto sm:w-[460px] max-w-[480px] top-16 sm:top-full mt-2 z-[99999] bg-zinc-950/98 border border-zinc-700/80 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.9)] overflow-hidden backdrop-blur-2xl animate-in fade-in duration-150 ring-1 ring-white/10">
          <div className="max-h-96 overflow-y-auto p-1.5 flex flex-col gap-1 scrollbar-none">
            {filtered.length === 0 && globalItems.length === 0 ? (
              <div
                onClick={() => query.trim() && handleSelect(query.trim())}
                className="p-4 text-center cursor-pointer hover:bg-zinc-800/60 rounded-xl text-xs font-mono text-emerald-400"
              >
                Nhấn Enter để chọn mã &quot;<span className="font-bold uppercase">{query}</span>&quot;
              </div>
            ) : (
              <>
                {/* Section 1: Chỉ số thị trường (Hiển thị đầu tiên nếu có) */}
                {indexItems.length > 0 && (
                  <div className="pb-1">
                    <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-cyan-400/90 flex items-center gap-1.5 font-bold">
                      <ChartLine className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{q ? 'Chỉ Số Thị Trường' : 'Chỉ Số Thị Trường Đề Xuất'}</span>
                    </div>
                    <div className="space-y-0.5">
                      {indexItems.map(renderItemRow)}
                    </div>
                  </div>
                )}

                {/* Section 2: Cổ phiếu niêm yết */}
                {stockItems.length > 0 && (
                  <div className={indexItems.length > 0 ? 'pt-1.5' : ''}>
                    <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500 flex items-center gap-1.5 font-semibold">
                      <TrendUp className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{q ? 'Cổ Phiếu Niêm Yết' : 'Cổ Phiếu Tâm Điểm'}</span>
                    </div>
                    <div className="space-y-0.5">
                      {stockItems.map(renderItemRow)}
                    </div>
                  </div>
                )}

                {/* Section 3: Quốc tế (crypto, cổ phiếu Mỹ, vàng, dầu) */}
                {globalItems.length > 0 && (
                  <div className={presetHit ? 'order-first' : ''}>
                    <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-cyan-400/90 flex items-center gap-1.5 font-bold">
                      <Globe className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Quốc tế: crypto, Mỹ, vàng, dầu</span>
                    </div>
                    <div className="space-y-0.5">
                      {globalItems.map((g) => (
                        <div
                          key={g.symbol}
                          onClick={() => handleSelectGlobal(g)}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl cursor-pointer transition-colors hover:bg-zinc-900/80"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-black text-xs sm:text-sm text-zinc-100">{g.symbol}</span>
                              <span className="px-1.5 rounded text-[9px] font-mono font-bold bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                                {GLOBAL_KIND_LABEL[g.kind]}
                              </span>
                              {g.exchange && <span className="text-[9px] font-mono text-zinc-500">{g.exchange}</span>}
                            </div>
                            <p className="text-[11px] text-zinc-400 truncate max-w-[260px]">{g.name}</p>
                          </div>
                          <span className="text-[10px] font-mono text-zinc-500 shrink-0">Xem biểu đồ</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="px-3 py-2 bg-zinc-950/90 border-t border-zinc-800/80 flex items-center justify-between text-[10px] font-mono text-zinc-400">
            <span>Bấm <kbd className="text-zinc-200 font-bold bg-zinc-800 px-1 rounded">↵</kbd> để chọn</span>
            <span className="text-emerald-400 font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Chỉ số & Cổ phiếu Thời gian thực
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
