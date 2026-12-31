'use client';

import React, { useMemo } from 'react';
import { useLanguage } from '../../../app/components/LanguageContext';
import { readTimeframes, type DayBar, type FrameState, type FrameVerdict, type MomentumLevel } from '../utils/timeframes';

type T = { vi: string; en: string };

const VERDICT: Record<FrameVerdict, { title: T; note: T; tone: string }> = {
  ALIGNED: {
    title: { vi: 'Ba khung cùng tăng', en: 'All three frames up' },
    note: { vi: 'Thuận xu hướng. Điểm mua xem ở Tổng kết.', en: 'With the trend. See Summary for the entry.' },
    tone: 'text-emerald-300',
  },
  WAIT_DAY: {
    title: { vi: 'Khung lớn tăng, ngày đang chỉnh', en: 'Bigger frames up, daily pulling back' },
    note: { vi: 'Chờ ngày quay lên rồi mới xét mua.', en: 'Wait for the daily frame to turn up.' },
    tone: 'text-amber-300',
  },
  WAIT_WEEK: {
    title: { vi: 'Tuần chưa tăng', en: 'Weekly not up yet' },
    note: { vi: 'Ngày có hồi cũng chưa đủ, chờ khung tuần.', en: 'A daily bounce is not enough; wait for the weekly.' },
    tone: 'text-amber-300',
  },
  MONTH_DOWN: {
    title: { vi: 'Tháng đang giảm', en: 'Monthly is down' },
    note: { vi: 'Nhịp tăng ở tuần hoặc ngày mới chỉ là hồi.', en: 'A weekly or daily rise is only a rebound so far.' },
    tone: 'text-rose-300',
  },
  ALL_DOWN: {
    title: { vi: 'Ba khung cùng giảm', en: 'All three frames down' },
    note: { vi: 'Đứng ngoài.', en: 'Stay out.' },
    tone: 'text-rose-300',
  },
};

const MOMENTUM: Record<MomentumLevel, { text: T; tone: string }> = {
  STRONG: { text: { vi: 'Mạnh', en: 'Strong' }, tone: 'text-emerald-300' },
  GOOD: { text: { vi: 'Khá', en: 'Good' }, tone: 'text-emerald-300' },
  SOFT: { text: { vi: 'Yếu', en: 'Soft' }, tone: 'text-zinc-300' },
};

const Row: React.FC<{ name: string; rule: string; frame: FrameState | null; lang: 'vi' | 'en' }> = ({ name, rule, frame, lang }) => {
  const num = (v: number) => (lang === 'vi' ? v.toFixed(2).replace('.', ',') : v.toFixed(2));
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="w-12 shrink-0 text-[12px] text-zinc-300">{name}</span>
      <span className="min-w-0 flex-1 text-[10.5px] tabular-nums text-zinc-500">
        {rule}
        {frame && ` ${num(frame.level)}`}
      </span>
      <span className={`shrink-0 text-[12px] font-semibold ${!frame ? 'text-zinc-500' : frame.up ? 'text-emerald-300' : 'text-rose-300'}`}>
        {!frame ? (lang === 'vi' ? 'Thiếu dữ liệu' : 'No data') : frame.up ? (lang === 'vi' ? '▲ Tăng' : '▲ Up') : lang === 'vi' ? '▼ Giảm' : '▼ Down'}
      </span>
    </div>
  );
};

/** Đọc xu hướng từ trên xuống: tháng → tuần → ngày, rồi mới tới lực của khung ngày */
export function TimeframeCard({ bars }: { bars: DayBar[] | null }) {
  const { tr, language } = useLanguage();
  const r = useMemo(() => (bars && bars.length ? readTimeframes(bars) : null), [bars]);
  // Giữ chỗ khi đang nạp để các thẻ phía dưới không bị đẩy xuống
  if (!r) return <div className="h-[212px] animate-pulse rounded-2xl bg-white/[0.03]" aria-busy />;
  const v = r.verdict ? VERDICT[r.verdict] : null;

  return (
    <section className="rounded-2xl border border-white/[0.06] bg-gradient-to-b from-white/[0.035] to-white/[0.012] px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12px] font-semibold tracking-wide text-zinc-200">{tr('Tháng → Tuần → Ngày', 'Month → Week → Day')}</span>
        {v && <span className="text-[11px] tabular-nums text-zinc-400">{tr(`${r.upCount}/3 khung tăng`, `${r.upCount}/3 up`)}</span>}
      </div>

      {v && (
        <p
          className="mt-2 text-[12px] leading-snug text-zinc-300"
          title={tr(
            'Kiểm chứng 187 mã, 2016–2026: sau 60 phiên, đủ ba khung tăng thì hơn mặt bằng cùng ngày 1,8 điểm %; thiếu một khung thì kém 0,7 điểm %.',
            'Checked on 187 stocks, 2016–2026: after 60 sessions, all three up beat the same-day average by 1.8 pts; missing one frame lagged by 0.7 pts.'
          )}
        >
          <span className={`font-semibold ${v.tone}`}>{v.title[language]}.</span> {v.note[language]}
        </p>
      )}

      <div className="mt-2 divide-y divide-white/[0.05]">
        <Row name={tr('Tháng', 'Month')} rule={tr('MA10 tháng', '10-month MA')} frame={r.month} lang={language} />
        <Row name={tr('Tuần', 'Week')} rule="SuperTrend" frame={r.week} lang={language} />
        <Row name={tr('Ngày', 'Day')} rule="SuperTrend" frame={r.day} lang={language} />
      </div>

      {r.indicators !== null && r.mcdx !== null && r.momentum && (
        <div
          className="mt-1.5 flex items-center justify-between gap-3 border-t border-white/[0.05] pt-2 text-[11px]"
          title={tr(
            'MCDX tính từ RSI 50 phiên, không phải dòng tiền thật của tạo lập. Chỉ báo và MCDX chỉ có giá trị khi ba khung cùng tăng.',
            'MCDX is derived from a 50-session RSI, not real institutional flow. Indicators and MCDX only add value when all three frames are up.'
          )}
        >
          <span className="tabular-nums text-zinc-500">
            {tr('Lực ngày', 'Daily strength')}: {tr('chỉ báo', 'indicators')} {r.indicators}/5 · MCDX {r.mcdx.toFixed(0)}/20
          </span>
          {r.verdict === 'ALIGNED' ? (
            <span className={`shrink-0 font-semibold ${MOMENTUM[r.momentum].tone}`}>{MOMENTUM[r.momentum].text[language]}</span>
          ) : (
            <span className="shrink-0 text-zinc-500">{tr('tham khảo', 'reference')}</span>
          )}
        </div>
      )}
    </section>
  );
}
