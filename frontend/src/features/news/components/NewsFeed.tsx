'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Newspaper, ArrowSquareOut, Funnel, Clock } from '@phosphor-icons/react';
import type { NewsItem } from '../rss';

const ALL = 'Tất cả';
const PAGE = 24;
const REFRESH_MS = 5 * 60_000;

function ago(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return 'Vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} giờ trước`;
  return new Date(at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export const NewsFeed: React.FC = () => {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);
  const [selectedSource, setSelectedSource] = useState(ALL);
  const [keyOnly, setKeyOnly] = useState(true);
  const [shown, setShown] = useState(PAGE);
  const lastTry = useRef(0);

  const load = useCallback(async () => {
    lastTry.current = Date.now();
    try {
      const json = await fetch('/api/news').then((r) => r.json());
      if (!json?.success) throw new Error('no data');
      setItems(json.data);
      setLoadedAt(Date.now());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  // Tải khi mở trang, và tải lại khi quay lại trang sau hơn 5 phút
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastTry.current > REFRESH_MS) void load();
    };
    onVisible();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const sources = [ALL, ...new Set((items ?? []).map((x) => x.source))];
  const scoped = (items ?? []).filter((x) => !keyOnly || x.key);
  const filtered = scoped.filter((x) => selectedSource === ALL || x.source === selectedSource);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-5 bg-zinc-900/60 border border-zinc-800/80 rounded-2xl backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <Newspaper className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-mono font-black text-xl text-zinc-100 tracking-tight">TIN TỨC CHỨNG KHOÁN & TÀI CHÍNH</h1>
            <p className="text-xs text-zinc-400">
              {items ? `${scoped.length} ${keyOnly ? 'tin chính' : 'tin'} từ ${sources.slice(1).join(', ')}` : 'Tin mới từ các báo kinh tế, tự cập nhật'}
            </p>
          </div>
        </div>

        {/* Source Filter Buttons */}
        {items && (
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1">
            <button
              onClick={() => {
                setKeyOnly((v) => !v);
                setShown(PAGE);
              }}
              aria-pressed={keyOnly}
              className={`mr-2 px-3 py-1.5 text-xs font-mono font-bold rounded-xl transition-all shrink-0 border ${
                keyOnly ? 'bg-amber-500/15 text-amber-300 border-amber-500/40' : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 border-zinc-800'
              }`}
            >
              Tin chính
            </button>
            <Funnel className="w-4 h-4 text-zinc-500 mr-1 shrink-0" />
            {sources.map((src) => (
              <button
                key={src}
                onClick={() => {
                  setSelectedSource(src);
                  setShown(PAGE);
                }}
                className={`px-3 py-1.5 text-xs font-mono font-medium rounded-xl transition-all shrink-0 ${
                  selectedSource === src
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 shadow-sm'
                    : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 border border-zinc-800'
                }`}
              >
                {src}
              </button>
            ))}
          </div>
        )}
      </div>

      {!items && (
        <div className="py-16 text-center text-sm text-zinc-400">
          {failed ? (
            <>
              <p>Chưa tải được tin mới.</p>
              <button onClick={() => void load()} className="mt-3 px-4 py-2 text-xs font-semibold rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 hover:bg-zinc-800">
                Thử lại
              </button>
            </>
          ) : (
            'Đang tải tin mới…'
          )}
        </div>
      )}

      {/* News Articles Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.slice(0, shown).map((article) => (
          <a
            key={article.url}
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group p-5 bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700/80 rounded-2xl transition-all duration-200 flex flex-col justify-between backdrop-blur-sm hover:shadow-[0_0_20px_rgba(16,185,129,0.05)]"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-semibold border border-emerald-500/20">
                  {article.source}
                </span>
                <span className="text-zinc-500 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {ago(article.at, loadedAt)}
                </span>
              </div>

              <h3 className="font-semibold text-base text-zinc-100 group-hover:text-emerald-400 transition-colors line-clamp-2 leading-snug">
                {article.title}
              </h3>

              <p className="text-xs text-zinc-400 line-clamp-3 leading-relaxed">{article.excerpt}</p>
            </div>

            <div className="pt-4 mt-4 border-t border-zinc-800/60 flex items-center justify-between text-xs font-mono text-zinc-400 group-hover:text-zinc-200">
              <span className="bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">{article.category}</span>
              <div className="flex items-center gap-1 text-emerald-400 font-bold opacity-0 group-hover:opacity-100 transition-opacity">
                <span>Đọc bài gốc</span>
                <ArrowSquareOut className="w-4 h-4" />
              </div>
            </div>
          </a>
        ))}
      </div>

      {filtered.length > shown && (
        <button
          onClick={() => setShown((n) => n + PAGE)}
          className="w-full py-3 text-xs font-mono font-semibold rounded-2xl bg-zinc-900/60 border border-zinc-800/80 text-zinc-300 hover:text-white hover:border-zinc-700"
        >
          Xem thêm {Math.min(PAGE, filtered.length - shown)} tin
        </button>
      )}
    </div>
  );
};
