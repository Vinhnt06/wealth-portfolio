'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X } from '@phosphor-icons/react';
import { changeKey, summarizeChanges, type RateChange, type RateEvent } from '../utils/depositChanges';

interface Payload {
  checkedAt: string;
  startedAt: string;
  banks: number;
  median12M: number | null;
  events: RateEvent[];
}

const REFRESH_MS = 30 * 60_000;
/** Chỉ báo "chưa xem" cho thay đổi trong khoảng này */
const NOTIFY_DAYS = 14;
const SEEN_KEY = 'yf_deposit_seen';
const PUSHED_KEY = 'yf_deposit_pushed';
const TOAST_ROWS = 5;

const vn = (v: number) => v.toFixed(2).replace('.', ',');
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' });

const readList = (key: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const addToList = (key: string, items: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(new Set([...readList(key), ...items])).slice(-500)));
  } catch {
    // trình duyệt chặn lưu: lần sau báo lại
  }
};

function Rows({ changes }: { changes: RateChange[] }) {
  // Kỳ hạn 12 tháng và mức đổi lớn đứng trước
  const sorted = [...changes].sort((a, b) => (a.term === '12T' ? 0 : 1) - (b.term === '12T' ? 0 : 1) || Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
  return (
    <ul className="space-y-0.5">
      {sorted.map((c) => (
        <li key={`${c.bank}-${c.term}-${c.from}-${c.to}`} className="flex items-center justify-between gap-3 text-[11px] font-mono">
          <span className="text-zinc-200 font-bold truncate">
            {c.bank} <span className="text-zinc-500 font-normal">{c.term.replace('T', ' tháng')}</span>
          </span>
          <span className={`shrink-0 font-bold ${c.to < c.from ? 'text-rose-400' : 'text-emerald-400'}`}>
            {vn(c.from)} → {vn(c.to)}% {c.to < c.from ? '▼' : '▲'}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Chuông trên thanh đầu trang: báo khi lãi suất huy động của ngân hàng thay đổi */
export function DepositRateBell() {
  const [data, setData] = useState<Payload | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [toastClosed, setToastClosed] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('unsupported');

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch('/api/macro/deposit-changes');
        const json = await res.json();
        if (!stop && json.success) {
          setSeen(readList(SEEN_KEY));
          if (typeof Notification !== 'undefined') setPermission(Notification.permission);
          setData(json);
        }
      } catch {
        // thử lại ở lượt sau
      }
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  // Mốc "gần đây" tính theo lúc máy chủ kiểm tra, để giá trị không đổi giữa các lần vẽ
  const since = data ? Date.parse(data.checkedAt) - NOTIFY_DAYS * 86400_000 : 0;
  const unseen = (data?.events ?? [])
    .filter((e) => Date.parse(e.at) >= since)
    .flatMap((e) => e.changes.map((c) => ({ change: c, key: changeKey(c, e.at) })))
    .filter((x) => !seen.includes(x.key));
  const unseenKeys = unseen.map((x) => x.key).join(',');
  const summary = summarizeChanges(unseen.map((x) => x.change));

  const markSeen = () => {
    if (!unseenKeys) return;
    addToList(SEEN_KEY, unseenKeys.split(','));
    setSeen(readList(SEEN_KEY));
  };

  // Thông báo của máy (khi người dùng đã cho phép): mỗi thay đổi báo một lần
  useEffect(() => {
    if (!unseenKeys || permission !== 'granted') return;
    const pushed = readList(PUSHED_KEY);
    const fresh = unseenKeys.split(',').filter((k) => !pushed.includes(k));
    if (!fresh.length) return;
    try {
      new Notification('Lãi suất huy động thay đổi', { body: summary, tag: 'yf-deposit' });
      addToList(PUSHED_KEY, fresh);
    } catch {
      // vài trình duyệt chỉ cho thông báo qua service worker: đã có hộp trên màn hình
    }
  }, [unseenKeys, permission, summary]);

  const askPermission = async () => {
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      setPermission('denied');
    }
  };

  const toggle = () => {
    if (open) markSeen();
    setOpen(!open);
    setToastClosed(true);
  };

  const close = () => {
    markSeen();
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        className="text-zinc-500 hover:text-white transition-colors relative p-1"
        aria-label={unseen.length ? `Thông báo: ${summary}` : 'Thông báo lãi suất'}
        title={unseen.length ? summary : 'Thông báo lãi suất huy động'}
      >
        <Bell size={18} className={unseen.length ? 'text-amber-300' : undefined} weight={unseen.length ? 'fill' : 'regular'} />
        {unseen.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
            {new Set(unseen.map((x) => x.change.bank)).size}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={close} />
            <div role="dialog" aria-label="Thông báo lãi suất" className="fixed right-3 top-16 z-[71] w-80 max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto rounded-2xl border border-zinc-700/80 bg-[#101216] p-3 shadow-2xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-100">Lãi suất huy động</span>
                <button type="button" onClick={close} className="p-1 text-zinc-500 hover:text-white" aria-label="Đóng">
                  <X size={14} />
                </button>
              </div>
              {!data ? (
                <p className="text-[11px] text-zinc-400">Đang tải…</p>
              ) : (
                <>
                  <p className="text-[11px] text-zinc-400">
                    Trung vị 12 tháng: <span className="text-zinc-100 font-bold">{data.median12M === null ? '—' : `${vn(data.median12M)}%`}</span> · {data.banks} ngân hàng, lãi tại quầy
                  </p>
                  {data.events.length === 0 ? (
                    <p className="text-[11px] text-zinc-400">Chưa có thay đổi nào từ ngày {dayLabel(data.startedAt)}.</p>
                  ) : (
                    data.events.map((e) => (
                      <div key={e.at} className="border-t border-zinc-800 pt-2 space-y-1">
                        <div className="text-[10px] text-zinc-500">
                          {dayLabel(e.at)} · {summarizeChanges(e.changes)}
                        </div>
                        <Rows changes={e.changes} />
                      </div>
                    ))
                  )}
                  {permission === 'default' && (
                    <button type="button" onClick={askPermission} className="w-full rounded-lg border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20">
                      Bật thông báo trên máy
                    </button>
                  )}
                </>
              )}
            </div>
          </>,
          document.body
        )}

      {unseen.length > 0 &&
        !open &&
        !toastClosed &&
        createPortal(
          <div role="status" className="fixed bottom-4 right-4 z-[72] w-80 max-w-[calc(100vw-32px)] rounded-2xl border border-amber-500/40 bg-[#14110a] p-3 shadow-2xl space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell size={16} weight="fill" className="text-amber-300 shrink-0" />
                <span className="text-xs font-bold text-zinc-100">{summary}</span>
              </div>
              <button type="button" onClick={() => setToastClosed(true)} className="p-0.5 text-zinc-500 hover:text-white" aria-label="Đóng">
                <X size={14} />
              </button>
            </div>
            <Rows changes={unseen.map((x) => x.change).sort((a, b) => (a.term === '12T' ? -1 : 1) - (b.term === '12T' ? -1 : 1)).slice(0, TOAST_ROWS)} />
            <div className="flex items-center justify-between pt-1">
              <button type="button" onClick={toggle} className="text-[11px] text-amber-300 hover:underline">
                {unseen.length > TOAST_ROWS ? `Xem cả ${unseen.length} mức` : 'Xem chi tiết'}
              </button>
              <button type="button" onClick={markSeen} className="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-3 py-1 text-[11px] font-bold text-zinc-100">
                Đã xem
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
