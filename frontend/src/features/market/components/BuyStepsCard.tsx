'use client';

import React, { useMemo } from 'react';
import { Check, Minus, X } from '@phosphor-icons/react';
import type { CandlestickData, Time } from 'lightweight-charts';
import { useLanguage } from '../../../app/components/LanguageContext';
import { useBuyContext } from '../hooks/useBuyContext';
import { useStPlan } from '../hooks/useStPlan';
import type { MinerviniAnalysisResult } from '../types/minervini.types';
import { buySteps, entryStatus, holdStatus, type EntryStatus, type HoldStatus } from '../utils/buySteps';
import { confluenceTrendSeries } from '../utils/confluenceTrend';
import { calculateGeneralEvaluationDataset } from '../utils/generalEvaluationIndicators';
import type { RRGQuadrant } from '../utils/rrgCalculator';
import { sectorContextOf } from '../utils/sectorContext';
import type { SectorTone } from '../utils/sectorStrength';
import type { DayBar } from '../utils/timeframes';

type T = { vi: string; en: string };
type Tone = 'good' | 'warn' | 'bad' | 'plain';

const TEXT_TONE: Record<Tone, string> = { good: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-rose-300', plain: 'text-zinc-200' };

const ENTRY: Record<EntryStatus, { text: T; tone: Tone }> = {
  BUY: { text: { vi: 'MUA ★, còn hiệu lực', en: 'BUY ★, still valid' }, tone: 'good' },
  WAIT_CLOSE: { text: { vi: 'MUA ★, chờ đóng cửa', en: 'BUY ★, wait for the close' }, tone: 'warn' },
  PLAIN: { text: { vi: 'MUA thường, chưa có ★', en: 'Plain BUY, no ★' }, tone: 'warn' },
  WAIT_WEEK: { text: { vi: 'MUA ★ nhưng tuần còn giảm', en: 'BUY ★ but weekly is down' }, tone: 'warn' },
  MISSED: { text: { vi: 'Đang tăng, đã qua điểm mua', en: 'Rising, entry has passed' }, tone: 'warn' },
  STOPPED: { text: { vi: 'Tín hiệu trước đã chạm dừng', en: 'Last signal was stopped out' }, tone: 'bad' },
  DOWN: { text: { vi: 'Đang giảm', en: 'Falling' }, tone: 'bad' },
};

const SECTOR: Record<SectorTone, { text: T; tone: Tone }> = {
  TAILWIND: { text: { vi: 'Ngành mạnh', en: 'Strong sector' }, tone: 'plain' },
  NEUTRAL: { text: { vi: 'Ngành trung bình', en: 'Average sector' }, tone: 'plain' },
  HEADWIND: { text: { vi: 'Ngành yếu, nên cẩn thận', en: 'Weak sector, be careful' }, tone: 'warn' },
  UNKNOWN: { text: { vi: 'Chưa xếp hạng', en: 'Not ranked' }, tone: 'plain' },
};

const QUADRANT: Record<RRGQuadrant, T> = {
  leading: { vi: 'Dẫn dắt', en: 'Leading' },
  weakening: { vi: 'Suy yếu', en: 'Weakening' },
  lagging: { vi: 'Tụt hậu', en: 'Lagging' },
  improving: { vi: 'Cải thiện', en: 'Improving' },
};

/** Hạng ngành đo 3 tháng, RRG đo nhịp gần đây: khi lệch nhau thì nói rõ ngành đang đổi chiều thay vì để hai chữ ngược nhau */
function sectorView(tone: SectorTone, q: RRGQuadrant | null | undefined): { text: T; tone: Tone } {
  if (tone === 'TAILWIND' && (q === 'lagging' || q === 'weakening')) return { text: { vi: 'Ngành mạnh, đang chậm lại', en: 'Strong sector, slowing' }, tone: 'plain' };
  if (tone === 'HEADWIND' && (q === 'leading' || q === 'improving')) return { text: { vi: 'Ngành yếu, đang hồi lại', en: 'Weak sector, recovering' }, tone: 'warn' };
  return SECTOR[tone];
}

const Row: React.FC<{ ok: boolean | null; optional?: boolean; label: string; value: string; tone: Tone; note?: string; title?: string }> = ({
  ok,
  optional,
  label,
  value,
  tone,
  note,
  title,
}) => (
  <li className="flex gap-3 py-2" title={title}>
    <span
      aria-hidden
      className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full ${
        optional || ok === null ? 'bg-white/[0.06] text-zinc-400' : ok ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
      }`}
    >
      {optional || ok === null ? <Minus size={10} weight="bold" /> : ok ? <Check size={10} weight="bold" /> : <X size={9} weight="bold" />}
    </span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-[12px] text-zinc-400">{label}</span>
        <span className={`text-[12px] font-semibold ${TEXT_TONE[tone]}`}>{value}</span>
      </div>
      {note && <p className="mt-0.5 text-[11px] leading-snug tabular-nums text-zinc-400">{note}</p>}
    </div>
  </li>
);

/** Các bước mua của mã đang xem: thị trường → ngành → cổ phiếu → thời điểm, và lúc nào bán */
export function BuyStepsCard({ data, bars }: { data: MinerviniAnalysisResult; bars: DayBar[] | null }) {
  const { tr, language: lang } = useLanguage();
  const { plan, sector } = useBuyContext();
  const st = useStPlan(data.symbol, bars);
  const confluence = useMemo(() => {
    if (!bars || !bars.length) return null;
    const candles = bars as unknown as CandlestickData<Time>[];
    return confluenceTrendSeries(candles, calculateGeneralEvaluationDataset(candles), true).at(-1)?.state ?? null;
  }, [bars]);

  if (!bars) return <div className="h-[290px] animate-pulse rounded-2xl bg-white/[0.03]" aria-busy />;

  const loadingText = tr('Đang tải…', 'Loading…');
  const noData = tr('Chưa có số liệu', 'No data');
  const num = (v: number) => (lang === 'vi' ? v.toFixed(2).replace('.', ',') : v.toFixed(2));

  const entry = st && entryStatus(st.plan, st.weekUp);
  const passedCount = data.passedCount;
  const ok = {
    MARKET: !plan || plan.tone === 'UNKNOWN' ? null : plan.openPct > 0,
    STOCK: passedCount === 8,
    ENTRY: entry ? entry === 'BUY' : null,
  };
  const s = buySteps(ok);
  const waitText = {
    MARKET: s.unknown ? tr('số liệu thị trường', 'market data') : tr('thị trường cho phép mua', 'the market to allow buying'),
    STOCK: tr('Minervini đủ 8/8', 'Minervini to reach 8/8'),
    ENTRY: s.unknown
      ? tr('đủ nến để tính SuperTrend', 'enough bars for SuperTrend')
      : entry === 'WAIT_WEEK'
        ? tr('khung tuần tăng trở lại', 'the weekly frame to turn up')
        : entry === 'WAIT_CLOSE'
          ? tr('phiên đóng cửa để chốt MUA ★', 'the close to confirm BUY ★')
          : entry === 'MISSED' || entry === 'STOPPED'
            ? tr('SuperTrend báo MUA ★ lần mới', 'a new SuperTrend BUY ★')
            : tr('SuperTrend báo MUA ★', 'a SuperTrend BUY ★'),
  };
  // Tổng kết còn đòi Wyckoff đồng ý, nên đủ ba bước vẫn có thể khác kết luận ở đó
  const wyckoffWaits = !s.waitFor && !!data.decision && data.decision.newBuyer.action !== 'BUY';

  const info = data.sectorInfo;
  const tone = info?.tone ?? 'UNKNOWN';
  const ctx = sector ? sectorContextOf(data.symbol, sector) : null;
  const sv = sectorView(tone, ctx?.quadrant);
  const sectorNote = [
    info?.rank && info.total ? tr(`${info.name}, hạng ${info.rank}/${info.total} theo 3 tháng`, `${info.name}, rank ${info.rank}/${info.total} over 3 months`) : info?.name,
    ctx?.quadrant && tr(`RRG tuần (${ctx.group}): ${QUADRANT[ctx.quadrant].vi}`, `Weekly RRG (${ctx.group}): ${QUADRANT[ctx.quadrant].en}`),
    ctx?.flowRatio && tr(`Thanh khoản 5 phiên bằng ${Math.round(ctx.flowRatio * 100)}% mức thường`, `5-day turnover at ${Math.round(ctx.flowRatio * 100)}% of normal`),
  ]
    .filter(Boolean)
    .join(' · ');

  const HOLD: Record<HoldStatus, { text: string; tone: Tone; note?: string }> = {
    HOLD: { text: tr('Giữ', 'Hold'), tone: 'good', note: st ? tr(`Bán khi đóng cửa dưới ${num(st.plan.stLine)}`, `Sell on a close below ${num(st.plan.stLine)}`) : undefined },
    HOLD_SOFT: {
      text: tr('Giữ, đà đang yếu', 'Hold, momentum is fading'),
      tone: 'warn',
      note: st
        ? tr(`Hệ 5 chỉ báo đã yếu, chưa phải lệnh bán. Bán khi đóng cửa dưới ${num(st.plan.stLine)}`, `The 5 indicators are soft, not a sell yet. Sell on a close below ${num(st.plan.stLine)}`)
        : undefined,
    },
    TARGET: { text: tr('Đã đạt chốt 3R', '3R target reached'), tone: 'good', note: st ? tr(`Chốt, hoặc giữ tới khi đóng cửa dưới ${num(st.plan.stLine)}`, `Take profit, or hold until a close below ${num(st.plan.stLine)}`) : undefined },
    WAIT_CLOSE: { text: tr('Báo bán, chờ đóng cửa', 'Sell signal, wait for the close'), tone: 'warn' },
    STOPPED: { text: tr('Bán, đã chạm dừng', 'Sell, stop was hit'), tone: 'bad' },
    SELL: { text: tr('Bán, SuperTrend đã đảo xuống', 'Sell, SuperTrend turned down'), tone: 'bad' },
  };
  const hold = st && HOLD[holdStatus(st.plan, confluence)];

  return (
    <section
      aria-label={tr(`Các bước mua ${data.symbol}`, `Buying steps for ${data.symbol}`)}
      className="rounded-2xl border border-white/[0.06] bg-gradient-to-b from-white/[0.035] to-white/[0.012] px-4 py-3.5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className={`text-[15px] font-bold ${s.waitFor ? 'text-zinc-100' : wyckoffWaits ? 'text-amber-300' : 'text-emerald-300'}`}>
          {data.symbol}:{' '}
          {s.waitFor ? tr('chưa mua', 'not yet') : wyckoffWaits ? tr('đủ 3 bước, còn chờ Wyckoff', 'all steps met, waiting for Wyckoff') : tr('có điểm mua', 'entry available')}
        </h3>
        <span className="shrink-0 text-[12px] tabular-nums text-zinc-300">{tr(`Đạt ${s.passed}/3 bước`, `${s.passed}/3 steps`)}</span>
      </div>
      <p className="mt-1 text-[12px] leading-snug text-zinc-300">
        {s.waitFor
          ? tr(`Đang chờ ${waitText[s.waitFor]}.`, `Waiting for ${waitText[s.waitFor]}.`)
          : tr(`Kế hoạch chung chỉ dùng tối đa ${plan?.openPct ?? 0}% vốn.`, `The overall plan uses at most ${plan?.openPct ?? 0}% of capital.`)}
        {wyckoffWaits && ` ${tr('Xem thêm ở Tổng kết.', 'See Summary for details.')}`}
      </p>

      <ol className="mt-2 divide-y divide-white/[0.05]">
        <Row
          ok={ok.MARKET}
          label={tr('Thị trường', 'Market')}
          value={plan === undefined ? loadingText : !plan ? noData : lang === 'vi' ? plan.title : plan.openPct > 0 ? 'Buying allowed' : 'No new buys'}
          tone={ok.MARKET === null ? 'plain' : !ok.MARKET ? 'bad' : plan && plan.openPct < 100 ? 'warn' : 'good'}
          note={plan && plan.openPct > 0 ? tr(`Dùng tối đa ${plan.openPct}% vốn`, `Up to ${plan.openPct}% of capital`) : undefined}
          title={tr('Quyết định mua bao nhiêu vốn, không giúp chọn mã.', 'Decides how much capital to use, not which stock to pick.')}
        />
        <Row
          ok={null}
          optional
          label={tr('Ngành (tham khảo)', 'Sector (reference)')}
          value={sv.text[lang]}
          tone={sv.tone}
          note={sector === undefined ? `${sectorNote ? `${sectorNote} · ` : ''}${loadingText}` : sectorNote}
          title={tr(
            'Kiểm chứng 2016–2026: mã thuộc ngành yếu kém mặt bằng 1,0 điểm % sau 60 phiên; ngành mạnh, RRG và thanh khoản ngành không cho lợi thế ổn định.',
            'Checked 2016–2026: stocks in weak sectors lagged by 1.0 pt after 60 sessions; strong sectors, RRG and sector turnover gave no stable edge.'
          )}
        />
        <Row
          ok={ok.STOCK}
          label="Minervini"
          value={`${passedCount}/8`}
          tone={ok.STOCK ? 'good' : passedCount >= 6 ? 'warn' : 'bad'}
          title={tr('Kiểm chứng 2016–2026: mã đủ 8/8 hơn mặt bằng cùng ngày 2,2 điểm % sau 60 phiên.', 'Checked 2016–2026: 8/8 stocks beat the same-day average by 2.2 pts after 60 sessions.')}
        />
        <Row
          ok={ok.ENTRY}
          label="SuperTrend"
          value={entry ? ENTRY[entry].text[lang] : noData}
          tone={entry ? ENTRY[entry].tone : 'plain'}
        />
      </ol>

      {hold && (
        <div
          className="mt-1 border-t border-white/[0.08] pt-2.5"
          title={tr(
            'Kiểm chứng 1.288 lệnh MUA ★: bán theo SuperTrend lãi 5,5% mỗi lệnh, bán theo hệ 5 chỉ báo lãi 2,2%.',
            'Checked on 1,288 BUY ★ trades: selling by SuperTrend made 5.5% per trade, by the 5 indicators 2.2%.'
          )}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-[12px] text-zinc-400">{tr('Nếu đã mua theo SuperTrend', 'If bought on SuperTrend')}</span>
            <span className={`text-[12px] font-semibold ${TEXT_TONE[hold.tone]}`}>{hold.text}</span>
          </div>
          {hold.note && <p className="mt-0.5 text-[11px] leading-snug tabular-nums text-zinc-400">{hold.note}</p>}
        </div>
      )}
    </section>
  );
}
