'use client';

import React, { useEffect, useState } from 'react';
import { CaretDown, CaretUp } from '@phosphor-icons/react';
import type { CapitalTrend, DepositInfo, TimingVerdict, Valuation, YieldTrend } from '../utils/buyTiming';

interface TimingData {
  verdict: TimingVerdict;
  market: {
    open: boolean;
    provisional: boolean;
    close: number;
    ma200: number;
    vol20: number;
    vol20Median: number;
  } | null;
  capital: YieldTrend | null;
  valuation: Valuation | null;
  deposit: DepositInfo | null;
}

const TREND_TEXT: Record<CapitalTrend, string> = { RISING: 'đang tăng', FALLING: 'đang giảm', FLAT: 'đi ngang' };

const HEAD: Record<TimingVerdict, { text: string; short: string; tone: string }> = {
  OK: { text: 'Được mua mới: chọn mã đạt chuẩn trong bộ lọc', short: 'ĐƯỢC MUA MỚI', tone: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  WAIT_MARKET: { text: 'Chưa mua mới: chờ thị trường', short: 'CHỜ THỊ TRƯỜNG', tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300' },
  WAIT_CAPITAL: { text: 'Chưa mua mới: chi phí vốn đang tăng', short: 'CHI PHÍ VỐN TĂNG', tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300' },
  WAIT_BOTH: { text: 'Chưa mua mới: thị trường yếu và chi phí vốn đang tăng', short: 'CHỜ TT & VỐN', tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300' },
  UNKNOWN: { text: 'Chưa đủ số liệu để kết luận', short: 'CHƯA ĐỦ SỐ LIỆU', tone: 'border-zinc-700 bg-zinc-900/70 text-zinc-300' },
};

const n = (v: number, d = 2) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });
const signed = (v: number) => `${v >= 0 ? '+' : ''}${n(v)}`;
const day = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

const Row: React.FC<{ ok: boolean | null; title: string; now: string; next: string }> = ({ ok, title, now, next }) => (
  <div className="flex gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
    <span
      aria-label={ok === null ? 'Chưa rõ' : ok ? 'Đạt' : 'Chưa đạt'}
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
        ok === null ? 'bg-zinc-800 text-zinc-400' : ok ? 'bg-emerald-400 text-zinc-950' : 'bg-rose-400 text-zinc-950'
      }`}
    >
      {ok === null ? '?' : ok ? '✓' : '✕'}
    </span>
    <div className="min-w-0 space-y-1">
      <div className="text-xs font-semibold text-zinc-100">{title}</div>
      <div className="text-[11px] text-zinc-400">{now}</div>
      <div className="text-[11px] text-amber-200/90">{next}</div>
    </div>
  </div>
);

/** Kết luận "Khi nào được mua mới" + chi phí vốn (thu gọn 1 thanh ngang, bấm Chi tiết để mở định giá & lãi gửi). */
export const BuyTimingPanel: React.FC = () => {
  const [data, setData] = useState<TimingData | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/macro/timing')
      .then((r) => r.json())
      .then((j) => alive && (j.success ? setData(j.data) : setFailed(true)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-2.5 text-xs text-zinc-400">Chưa tải được điều kiện mua. Thử tải lại trang.</div>;
  if (!data) return <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-2.5 text-xs text-zinc-500">Đang kiểm tra điều kiện mua…</div>;

  const { market: m, capital: c, valuation: v, deposit: dep } = data;
  const head = HEAD[data.verdict];
  const capitalOk = c ? c.trend !== 'RISING' : null;

  let marketNow = 'Chưa lấy được trạng thái VN-Index.';
  let marketNext = '';
  if (m) {
    const above = m.close >= m.ma200;
    const calm = m.vol20 <= m.vol20Median;
    marketNow = `VN-Index ${n(m.close, 1)} ${above ? 'trên' : 'dưới'} MA200 (${n(m.ma200, 1)}) · biến động ${n(m.vol20)}%/phiên, ${calm ? 'không cao hơn' : 'cao hơn'} mức thường ${n(m.vol20Median)}%${m.provisional ? ' · tạm tính' : ''}`;
    marketNext = m.open
      ? `Chuyển đỏ khi VN-Index dưới MA200 và biến động trên ${n(m.vol20Median)}%.`
      : `Mở lại khi VN-Index đóng cửa trên ${n(m.ma200, 0)} (còn ${signed((m.ma200 / m.close - 1) * 100)}%) hoặc biến động về ${n(m.vol20Median)}% trở xuống.`;
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-2.5 space-y-3">
      {/* Compact single horizontal bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className={`px-2.5 py-1 rounded-lg border font-bold whitespace-nowrap ${head.tone}`}>
            {head.short}
          </span>

          {m && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900/80 border border-zinc-800 text-zinc-300">
              <span className={`w-1.5 h-1.5 rounded-full ${m.open ? 'bg-emerald-400' : 'bg-rose-400'}`} />
              <span>
                1. Thị trường: VNI <b>{n(m.close, 0)}</b> vs MA200 {n(m.ma200, 0)}
              </span>
            </span>
          )}

          {c && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900/80 border border-zinc-800 text-zinc-300">
              <span className={`w-1.5 h-1.5 rounded-full ${capitalOk ? 'bg-emerald-400' : 'bg-rose-400'}`} />
              <span>
                2. TPCP 10N: <b>{n(c.value)}%</b> ({signed(c.change)}đ/6T · đỏ ≥ {n(c.tightFrom)}%)
              </span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400 hover:text-zinc-200 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          <span>{expanded ? 'Thu gọn chi tiết' : 'Chi tiết định giá & lãi gửi'}</span>
          {expanded ? <CaretUp className="w-3.5 h-3.5" /> : <CaretDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Expandable detailed 2x2 breakdown */}
      {expanded && (
        <div className="border-t border-zinc-800/80 pt-3 space-y-3">
          <div className="grid gap-2 md:grid-cols-2">
            <Row ok={m ? m.open : null} title="1. Thị trường" now={marketNow} next={marketNext} />
            <Row
              ok={capitalOk}
              title="2. Chi phí vốn (lợi suất TPCP 10 năm)"
              now={
                c
                  ? `${n(c.value)}% ngày ${day(c.date)}, 6 tháng trước ${n(c.past)}% (${signed(c.change)} điểm): ${TREND_TEXT[c.trend]}`
                  : 'Chưa có số lợi suất đủ mới.'
              }
              next={c ? (c.trend === 'RISING' ? `Xanh lại khi lợi suất xuống dưới ${n(c.tightFrom)}%.` : `Chuyển đỏ khi lợi suất từ ${n(c.tightFrom)}% trở lên.`) : ''}
            />
          </div>

          {(v || dep) && (
            <div className="grid gap-2 md:grid-cols-2">
              {v && (
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-[11px] text-zinc-400">
                  <div className="text-xs font-semibold text-zinc-100">Cổ phiếu so với chi phí vốn (tham khảo)</div>
                  <div className="mt-1">
                    Lợi nhuận trên giá <b className="text-zinc-100">{n(v.earningsYield, 1)}%/năm</b> (P/E {n(v.pe, 1)})
                    {v.overDeposit !== null && dep && (
                      <>
                        , hơn lãi gửi {n(dep.value)}% là <b className="text-zinc-100">{signed(v.overDeposit)} điểm</b>
                      </>
                    )}
                    .
                  </div>
                  {v.overBond !== null && v.typicalOverBond !== null && (
                    <div className="mt-1">
                      So với TPCP: {signed(v.overBond)} điểm, {v.overBond >= v.typicalOverBond ? 'cao hơn' : 'thấp hơn'} mức thường {signed(v.typicalOverBond)} → cổ phiếu đang {v.overBond >= v.typicalOverBond ? 'rẻ' : 'đắt'} tương đối.
                    </div>
                  )}
                </div>
              )}
              {dep && (
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-[11px] text-zinc-400">
                  <div className="text-xs font-semibold text-zinc-100">Lãi gửi tiết kiệm 12 tháng (để so sánh)</div>
                  <div className="mt-1">
                    <b className="text-sm text-zinc-100">{n(dep.value)}%/năm</b>
                    {dep.banks ? ` · trung vị ${dep.banks} ngân hàng` : ''}
                    {dep.updatedOn ? ` · cập nhật ${dep.updatedOn}` : ''}
                  </div>
                  <div className="mt-1">
                    {dep.trend
                      ? `6 tháng trước ${n(dep.trend.past)}% (${signed(dep.trend.change)} điểm): ${TREND_TEXT[dep.trend.trend]}.`
                      : dep.since && dep.readyFrom
                        ? `Xu hướng 6 tháng: đang ghi từ ${day(dep.since)}, đủ số khoảng ${day(dep.readyFrom)}.`
                        : 'Chưa có xu hướng 6 tháng.'}
                  </div>
                  <div className="mt-1">
                    Giữ một lệnh khoảng {dep.sessions} phiên bằng tiền của mình: mất cơ hội lãi gửi <b className="text-zinc-100">{n(dep.carryPct)}%</b> giá trị lệnh.
                  </div>
                </div>
              )}
            </div>
          )}

          <p className="text-[10px] text-zinc-500">
            Không có ngày cố định: đèn đổi khi số liệu chạm mốc. Đây là bộ lọc rủi ro, không đảm bảo có lãi; giai đoạn 2023–2026 điều kiện chi phí vốn làm lãi ít hơn nắm giữ.
          </p>
        </div>
      )}
    </section>
  );
};
