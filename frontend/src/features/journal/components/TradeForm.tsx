'use client';

/** Ghi / sửa một lần khớp. Xem trước ngay giá vốn mới, rủi ro (khi mua) và lãi lỗ (khi bán). */
import React, { useEffect, useMemo, useState } from 'react';
import { saveTrade, savePlan } from '../data/journalRepo';
import { fetchCandles, type Candle } from '../hooks/useMarketData';
import { buildLedger, holdingAt, newIssues, type Cycle } from '../utils/ledger';
import type { Side, SymbolPlan, Trade, TradeInput } from '../types';
import { LevelAdvice } from './LevelAdvice';
import { PercentPrice } from './PercentPrice';
import { RRHint } from './RRHint';
import { btnGhost, btnPrimary, Chips, Field, inputCls, Modal, money, parseNum, pct, price as fmtPrice, qty as fmtQty, today, tone, vnd } from './ui';

export const SETUPS = ['Phá vỡ nền', 'Mua điều chỉnh', 'SuperTrend ★', 'Bắt đáy', 'Theo tin / phím hàng', 'Tích sản dài hạn'];
export const EMOTIONS = ['Bình tĩnh', 'Sợ lỡ sóng', 'Lo sợ', 'Tham', 'Nóng vội gỡ lỗ', 'Quá tự tin'];
export const MISTAKES = ['Mua đuổi', 'Không cắt lỗ đúng điểm', 'Bán quá sớm', 'Gồng lỗ', 'Bình quân giá xuống', 'Vào quá lớn', 'Mua theo tin đồn', 'Không có kế hoạch'];
export const SIDE_TEXT: Record<Side, string> = { BUY: 'Mua', SELL: 'Bán', DIV_CASH: 'Cổ tức tiền', DIV_STOCK: 'Cổ tức cổ phiếu' };

export interface FormPreset {
  trade?: Trade;
  symbol?: string;
  side?: Side;
}

interface Props {
  preset: FormPreset;
  trades: Trade[];
  plans: SymbolPlan[];
  feeRate: number;
  targetRR: number;
  closed: Cycle[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

const str = (v: number | null | undefined) => (v === null || v === undefined || v === 0 ? '' : String(v).replace('.', ','));

export function TradeForm({ preset, trades, plans, feeRate, targetRR, closed, onClose, onSaved }: Props) {
  const t = preset.trade;
  const [side, setSide] = useState<Side>(t?.side ?? preset.side ?? 'BUY');
  const [symbol, setSymbol] = useState(t?.symbol ?? preset.symbol ?? '');
  const [date, setDate] = useState(t?.tradeDate ?? today());
  const [quantity, setQuantity] = useState(str(t?.quantity));
  // Cổ tức tiền nhập bằng đồng/CP cho dễ
  const [priceText, setPriceText] = useState(str(t ? (t.side === 'DIV_CASH' ? Math.round(t.price * 1000) : t.price) : null));
  const [rate, setRate] = useState(String(+(feeRate * 100).toFixed(3)).replace('.', ','));
  const [feeText, setFeeText] = useState(t ? String(t.fee) : '');
  const [taxText, setTaxText] = useState(t ? String(t.tax) : '');
  const [feeTouched, setFeeTouched] = useState(!!t);
  const [taxTouched, setTaxTouched] = useState(!!t);
  const plan = plans.find((p) => p.symbol === symbol);
  const [stop, setStop] = useState(str(t?.stopLoss));
  const [target, setTarget] = useState(str(t?.target));
  const [reason, setReason] = useState(t?.reason ?? '');
  const [setup, setSetup] = useState(t?.setup ?? '');
  const [emotion, setEmotion] = useState(t?.emotion ?? '');
  const [lesson, setLesson] = useState(t?.lesson ?? '');
  const [mistakes, setMistakes] = useState<string[]>(t?.mistakes ?? []);
  const [followed, setFollowed] = useState<boolean | null>(t?.followedPlan ?? null);
  const [quote, setQuote] = useState<{ symbol: string; close: number | null; bars: Candle[] } | null>(null);
  const [adjust, setAdjust] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Kiểm tra mã và lấy giá gần nhất để đối chiếu
  useEffect(() => {
    if (symbol.length < 3) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      const bars = await fetchCandles(symbol, 150).catch(() => []);
      if (!stopped) setQuote({ symbol, close: bars.length ? bars[bars.length - 1].close : null, bars });
    }, 400);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [symbol]);

  const others = useMemo(() => (t ? trades.filter((x) => x.id !== t.id) : trades), [trades, t]);
  const held = useMemo(() => (symbol ? holdingAt(others, symbol, date) : { qty: 0, avgCost: 0 }), [others, symbol, date]);

  const isTrade = side === 'BUY' || side === 'SELL';
  const q = parseNum(quantity);
  const typed = parseNum(priceText);
  const p = side === 'DIV_STOCK' ? 0 : typed === null ? null : side === 'DIV_CASH' ? typed / 1000 : typed;
  const value = q && p ? Math.round(q * p * 1000) : 0;
  const rateNum = (parseNum(rate) ?? 0) / 100;
  const fee = feeTouched ? Math.round(parseNum(feeText) ?? 0) : isTrade ? Math.round(value * rateNum) : 0;
  const tax = taxTouched ? Math.round(parseNum(taxText) ?? 0) : side === 'SELL' ? Math.round(value * 0.001) : side === 'DIV_CASH' ? Math.round(value * 0.05) : 0;
  const sl = parseNum(stop);
  const tp = parseNum(target);

  const newAvg = side === 'BUY' && q && value ? (held.avgCost * 1000 * held.qty + value + fee) / (held.qty + q) / 1000 : null;
  const sellPnl = side === 'SELL' && q && value && held.qty > 0 ? value - fee - tax - q * held.avgCost * 1000 : null;
  const risk = side === 'BUY' && q && p && sl && sl < p ? q * (p - sl) * 1000 + fee : null;

  // Cổ tức làm giá tham chiếu giảm: cắt lỗ / mục tiêu đang áp dụng phải hạ theo, không thì báo thủng oan
  const openCycle = useMemo(() => buildLedger(others.filter((x) => x.symbol === symbol), today()).open[0], [others, symbol]);
  const levelsNow = openCycle ? { stop: plan ? plan.stopLoss : openCycle.initialStop, target: plan ? plan.target : openCycle.initialTarget } : null;
  const afterDividend = (v: number | null) => {
    if (v === null || !q) return v;
    if (side === 'DIV_STOCK') return held.qty > 0 ? +((v * held.qty) / (held.qty + q)).toFixed(2) : v;
    return p ? +(v - p).toFixed(2) : v;
  };
  const adjusted =
    !t && (side === 'DIV_CASH' || side === 'DIV_STOCK') && q && (side === 'DIV_STOCK' || p) && levelsNow && (levelsNow.stop || levelsNow.target)
      ? { stop: afterDividend(levelsNow.stop), target: afterDividend(levelsNow.target) }
      : null;

  const validate = (): string | null => {
    if (!/^[A-Z0-9]{3,10}$/.test(symbol)) return 'Nhập mã cổ phiếu (3–10 ký tự).';
    if (!date || date > today()) return 'Ngày không được ở tương lai.';
    if (!q || q <= 0 || !Number.isInteger(q)) return 'Khối lượng phải là số nguyên lớn hơn 0.';
    if (side !== 'DIV_STOCK' && (!p || p <= 0)) return side === 'DIV_CASH' ? 'Nhập cổ tức trên mỗi cổ phiếu.' : 'Nhập giá khớp.';
    if (side === 'SELL' && q > held.qty) return `Đến ngày này bạn chỉ giữ ${fmtQty(held.qty)} CP ${symbol}.`;
    if (side === 'BUY' && sl && p && sl >= p) return 'Giá cắt lỗ phải thấp hơn giá mua.';
    if (side === 'BUY' && tp && p && tp <= p) return 'Giá mục tiêu phải cao hơn giá mua.';
    if (isTrade && reason.trim().length < 3) return side === 'BUY' ? 'Ghi lý do mua — đây là phần để học về sau.' : 'Ghi lý do bán — đây là phần để học về sau.';
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) return setError(problem);
    const input: TradeInput = {
      symbol, side, tradeDate: date, quantity: q!, price: p ?? 0, fee, tax,
      reason: reason.trim(), setup: side === 'BUY' ? setup : '', emotion: isTrade ? emotion : '',
      stopLoss: side === 'BUY' ? sl : null, target: side === 'BUY' ? tp : null,
      lesson: lesson.trim(), mistakes: side === 'SELL' ? mistakes : [], followedPlan: side === 'SELL' ? followed : null,
    };
    const after = [...others, { ...input, id: t?.id ?? 'new', createdAt: t?.createdAt ?? new Date().toISOString() }];
    const broken = newIssues(trades, after, today());
    if (broken.length) return setError(`Không lưu được: ${broken[0].symbol} ngày ${broken[0].date} — ${broken[0].message}.`);

    setBusy(true);
    setError('');
    try {
      await saveTrade(input, t?.id);
      // Kế hoạch đang áp dụng = mức mới nhất bạn ghi khi mua
      // Mở vị thế mới thì thay hẳn, để không thừa hưởng cắt lỗ / mục tiêu của lần giao dịch trước
      const opening = held.qty === 0;
      if (side === 'BUY' && !t && (opening || sl || tp)) {
        await savePlan({ symbol, stopLoss: opening ? sl : sl ?? plan?.stopLoss ?? null, target: opening ? tp : tp ?? plan?.target ?? null, note: plan?.note ?? '' });
      }
      // Sửa cắt lỗ / mục tiêu trên lệnh mua của vị thế đang giữ thì kế hoạch đang áp dụng đổi theo
      if (side === 'BUY' && t && (sl !== t.stopLoss || tp !== t.target)) {
        const cycle = buildLedger(after.filter((x) => x.symbol === symbol), today()).open.find((c) => c.trades.some((x) => x.id === t.id));
        if (cycle) {
          await savePlan({
            symbol,
            stopLoss: sl !== t.stopLoss ? sl : plan ? plan.stopLoss : cycle.initialStop,
            target: tp !== t.target ? tp : plan ? plan.target : cycle.initialTarget,
            note: plan?.note ?? '',
          });
        }
      }
      if (adjusted && adjust) {
        await savePlan({ symbol, stopLoss: adjusted.stop, target: adjusted.target, note: plan?.note ?? '' });
      }
      if (isTrade && Math.abs(rateNum - feeRate) > 1e-9 && rateNum >= 0 && rateNum < 0.02) {
        localStorage.setItem('yourfin-journal-fee', String(rateNum));
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title={t ? 'Sửa lệnh' : 'Ghi giao dịch'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-900 p-1 text-sm sm:grid-cols-4">
          {(Object.keys(SIDE_TEXT) as Side[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => { setSide(s); setError(''); setPriceText(''); }}
              className={`rounded-md py-1.5 ${side === s ? (s === 'SELL' ? 'bg-rose-500 font-semibold text-white' : 'bg-emerald-500 font-semibold text-black') : 'text-zinc-400'}`}
            >
              {SIDE_TEXT[s]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Mã cổ phiếu"
            hint={
              quote?.symbol === symbol && symbol.length >= 3
                ? quote.close ? `Giá gần nhất ${fmtPrice(quote.close)}` : 'Không tìm thấy giá cho mã này'
                : held.qty > 0 ? `Đang giữ ${fmtQty(held.qty)} CP` : undefined
            }
          >
            <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))} placeholder="FPT" className={`${inputCls} font-mono uppercase`} autoFocus={!symbol} />
          </Field>
          <Field label={side === 'BUY' || side === 'SELL' ? 'Ngày khớp' : 'Ngày không hưởng quyền'}>
            <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </Field>
          <Field
            label={side === 'DIV_STOCK' ? 'Số CP nhận thêm' : side === 'DIV_CASH' ? 'Số CP được hưởng' : 'Khối lượng (CP)'}
            hint={
              held.qty > 0 && (side === 'SELL' || side === 'DIV_CASH') ? (
                <span>
                  Đang giữ {fmtQty(held.qty)} ·{' '}
                  <button type="button" className="text-emerald-400 underline" onClick={() => setQuantity(String(held.qty))}>Tất cả</button>
                  {side === 'SELL' && held.qty >= 2 && (
                    <>
                      {' · '}
                      <button type="button" className="text-emerald-400 underline" onClick={() => setQuantity(String(Math.floor(held.qty / 2)))}>Một nửa</button>
                    </>
                  )}
                </span>
              ) : undefined
            }
          >
            <input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="1000" className={inputCls} />
          </Field>
          {side !== 'DIV_STOCK' && (
            <Field
              label={side === 'DIV_CASH' ? 'Cổ tức mỗi CP (đồng)' : 'Giá khớp (nghìn đồng)'}
              hint={
                side !== 'DIV_CASH' && typed && typed >= 1000 ? (
                  <button type="button" className="text-amber-400 underline" onClick={() => setPriceText(str(typed / 1000))}>
                    Ý bạn là {fmtPrice(typed / 1000)} (= {vnd(typed)})?
                  </button>
                ) : typed && side !== 'DIV_CASH' ? `= ${vnd(typed * 1000)}/CP` : undefined
              }
            >
              <input inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value)} placeholder={side === 'DIV_CASH' ? '1500' : '25,4'} className={inputCls} />
              {side === 'DIV_CASH' && <span className="mt-1 block text-[11px] text-zinc-500">Công bố 15% nghĩa là 1.500 đ/CP</span>}
            </Field>
          )}
        </div>

        {isTrade && (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Phí GD (%)">
              <input inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); setFeeTouched(false); }} className={inputCls} />
            </Field>
            <Field label="Phí (đồng)">
              <input inputMode="numeric" value={feeTouched ? feeText : String(fee)} onChange={(e) => { setFeeTouched(true); setFeeText(e.target.value); }} className={inputCls} />
            </Field>
            <Field label="Thuế (đồng)">
              <input inputMode="numeric" value={taxTouched ? taxText : String(tax)} onChange={(e) => { setTaxTouched(true); setTaxText(e.target.value); }} className={inputCls} />
            </Field>
          </div>
        )}

        {side === 'BUY' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <PercentPrice kind="stop" label="Giá cắt lỗ" value={stop} onChange={setStop} base={p || null} baseName="giá mua" placeholder={plan?.stopLoss ? str(plan.stopLoss) : ''} />
            <PercentPrice kind="target" label="Giá mục tiêu" value={target} onChange={setTarget} base={p || null} baseName="giá mua" placeholder={plan?.target ? str(plan.target) : ''} />
          </div>
        )}

        {side === 'BUY' && <RRHint entry={p || null} stop={sl} target={tp} targetRR={targetRR} closed={closed} setup={setup} onSetTarget={setTarget} />}

        {side === 'BUY' && <LevelAdvice symbol={symbol} bars={quote?.symbol === symbol ? quote.bars : []} entry={p || null} stop={sl} target={tp} />}

        {adjusted && (
          <label className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200">
            <input type="checkbox" checked={adjust} onChange={(e) => setAdjust(e.target.checked)} className="accent-emerald-500" />
            <span>
              Hạ cắt lỗ / mục tiêu theo cổ tức:
              {levelsNow?.stop ? ` cắt lỗ ${fmtPrice(levelsNow.stop)} → ${fmtPrice(adjusted.stop!)}` : ''}
              {levelsNow?.target ? ` · mục tiêu ${fmtPrice(levelsNow.target)} → ${fmtPrice(adjusted.target!)}` : ''}
            </span>
          </label>
        )}

        {value > 0 && (
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-xs text-zinc-400">
            <p>
              {side === 'DIV_CASH' ? 'Tiền cổ tức sau thuế' : side === 'BUY' ? 'Tổng tiền mua' : 'Tiền bán thực nhận'}:{' '}
              <b className="text-white">{vnd(side === 'BUY' ? value + fee + tax : value - fee - tax)}</b>
            </p>
            {newAvg !== null && <p>Giá vốn{held.qty > 0 ? ` mới (đang giữ ${fmtQty(held.qty)} CP, vốn ${fmtPrice(held.avgCost)})` : ''}: <b className="text-white">{fmtPrice(newAvg)}</b></p>}
            {risk !== null && <p>Nếu chạm cắt lỗ, mất khoảng <b className="text-rose-400">{money(risk)}</b></p>}
            {sellPnl !== null && q && q <= held.qty && (
              <p>
                Lãi/lỗ lần bán này: <b className={tone(sellPnl)}>{money(sellPnl, true)} ({pct((sellPnl / (q * held.avgCost * 1000)) * 100)})</b> trên giá vốn {fmtPrice(held.avgCost)}
              </p>
            )}
          </div>
        )}

        {side === 'BUY' && (
          <Field label="Kiểu vào lệnh">
            <Chips options={SETUPS} value={[setup]} onChange={(v) => setSetup(v === setup ? '' : v)} />
          </Field>
        )}
        {isTrade && (
          <Field label="Tâm lý lúc đặt lệnh">
            <Chips options={EMOTIONS} value={[emotion]} onChange={(v) => setEmotion(v === emotion ? '' : v)} />
          </Field>
        )}
        <Field label={side === 'BUY' ? 'Vì sao mua?' : side === 'SELL' ? 'Vì sao bán?' : 'Ghi chú'}>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={inputCls} placeholder={side === 'BUY' ? 'Luận điểm, tín hiệu nhìn thấy, điều gì sẽ chứng minh mình sai' : side === 'SELL' ? 'Chạm mục tiêu, chạm cắt lỗ, đổi quan điểm…' : ''} />
        </Field>

        {side === 'SELL' && (
          <>
            <Field label="Có làm đúng kế hoạch không?">
              <Chips options={['Đúng kế hoạch', 'Không đúng']} value={followed === null ? [] : [followed ? 'Đúng kế hoạch' : 'Không đúng']} onChange={(v) => setFollowed(v === 'Đúng kế hoạch')} />
            </Field>
            <Field label="Lỗi mắc phải (nếu có)">
              <Chips options={MISTAKES} value={mistakes} onChange={(v) => setMistakes((m) => (m.includes(v) ? m.filter((x) => x !== v) : [...m, v]))} />
            </Field>
          </>
        )}
        <Field label="Bài học rút ra" hint={side === 'BUY' ? 'Có thể để trống, sửa lại sau' : undefined}>
          <textarea value={lesson} onChange={(e) => setLesson(e.target.value)} rows={2} className={inputCls} placeholder="Lần sau sẽ làm gì khác?" />
        </Field>

        {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>Huỷ</button>
          <button type="submit" disabled={busy} className={btnPrimary}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
        </div>
      </form>
    </Modal>
  );
}
