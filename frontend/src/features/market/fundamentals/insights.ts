/** Kết luận bằng lời: tóm tắt, dấu hiệu cần để ý, điểm sáng và CANSLIM. */
import { growth, mean, type PeerStats } from './facts';
import { fmt, fmtPct, fmtSigned, fmtTy, fmtX } from './format';
import type { Evaluated } from './market';
import { contribution, type Criterion } from './scoring';
import { coreEbit, freeCashFlow, trailing } from './statements';
import type { CompanyRecord, Num } from './types';

export interface Verdict {
  /** Chất lượng doanh nghiệp */
  quality: { label: string; tone: Tone };
  /** Giá so với giá trị ước tính */
  price: { label: string; tone: Tone };
  text: string;
}
export type Tone = 'good' | 'warn' | 'bad' | 'none';

export function verdictOf(e: Evaluated): Verdict {
  const q = e.score.quality;
  const v = e.valuation;
  const quality = q >= 65 ? { label: 'Doanh nghiệp tốt', tone: 'good' as Tone } : q >= 50 ? { label: 'Doanh nghiệp trung bình', tone: 'warn' as Tone } : { label: 'Doanh nghiệp yếu', tone: 'bad' as Tone };
  const price =
    v.verdict === 'CHEAP'
      ? { label: 'Giá thấp hơn giá trị ước tính', tone: 'good' as Tone }
      : v.verdict === 'EXPENSIVE'
        ? { label: 'Giá cao hơn giá trị ước tính', tone: 'bad' as Tone }
        : v.verdict === 'FAIR'
          ? { label: 'Giá sát giá trị ước tính', tone: 'warn' as Tone }
          : { label: 'Chưa ước tính được giá trị', tone: 'none' as Tone };
  const sorted = [...e.score.groups].filter((g) => g.id !== 'value').sort((a, b) => b.score - a.score);
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  const lead = best && worst && best.id !== worst.id ? `Mạnh nhất ở ${best.label.toLowerCase()}, yếu nhất ở ${worst.label.toLowerCase()}.` : '';
  const trust = v.confidence === 'thấp' && v.fair ? ' Các cách định giá cho kết quả khác nhau nhiều, nên xem giá trị ước tính là con số tham khảo.' : '';
  return { quality, price, text: `${lead}${trust}`.trim() };
}

/** Ba tiêu chí cộng và ba tiêu chí trừ nhiều điểm nhất */
export function topDrivers(criteria: Criterion[], n = 3): { plus: Criterion[]; minus: Criterion[]; plusSum: number; minusSum: number } {
  const sorted = [...criteria].sort((a, b) => contribution(b) - contribution(a));
  const plus = sorted.filter((c) => contribution(c) > 0.05);
  const minus = sorted.filter((c) => contribution(c) < -0.05).reverse();
  const sum = (a: Criterion[]) => a.reduce((s, c) => s + contribution(c), 0);
  return { plus: plus.slice(0, n), minus: minus.slice(0, n), plusSum: sum(plus), minusSum: sum(minus) };
}

export interface Flag {
  tone: 'good' | 'warn' | 'bad';
  title: string;
  detail: string;
}

/** Quý gần nhất mà một báo cáo đáng lẽ đã phải có, tính cả 45 ngày công bố */
function quartersBehind(rec: CompanyRecord, now: Date): number {
  const last = rec.quarters.at(-1);
  if (!last) return 99;
  const ready = new Date(now.getTime() - 45 * 86400_000);
  const expected = ready.getUTCFullYear() * 4 + Math.floor(ready.getUTCMonth() / 3); // số quý đã kết thúc
  return expected - (last.y * 4 + last.q);
}

export function flagsOf(rec: CompanyRecord, e: Evaluated, now = new Date()): Flag[] {
  const out: Flag[] = [];
  const { c } = e.facts;
  const q = rec.quarters;
  const ttm = trailing(q);
  const before = trailing(q, q.length - 5);
  const at = (tone: Flag['tone'], title: string, detail: string) => out.push({ tone, title, detail });
  const ordinary = rec.kind === 'CT';

  const behind = quartersBehind(rec, now);
  if (behind >= 2) at('bad', 'Báo cáo đã cũ', `Báo cáo quý gần nhất là ${q.length ? `Q${q[q.length - 1].q}/${q[q.length - 1].y}` : 'chưa có'}, chậm ${Math.min(behind, 20)} quý so với bình thường.`);
  if (c.eq[4] !== null && c.eq[4] <= 0) at('bad', 'Vốn chủ âm', 'Nợ phải trả lớn hơn toàn bộ tài sản.');
  const retained = q.at(-1)?.retained ?? rec.years.at(-1)?.retained ?? null;
  if (retained !== null && retained < 0) at('bad', 'Còn lỗ luỹ kế', `Lợi nhuận chưa phân phối đang âm ${fmtTy(Math.abs(retained), true)}.`);
  const lossQuarters = q.slice(-4).filter((p) => (p.np ?? 0) < 0).length;
  if (lossQuarters >= 2) at('bad', 'Lỗ nhiều quý', `${lossQuarters}/4 quý gần nhất bị lỗ.`);
  if (e.valuation.normalized) at('warn', 'Lợi nhuận tăng đột biến', `Lãi 4 quý ${fmtTy(c.np[4], true)}, gấp ${fmt((c.np[4] ?? 0) / (mean(c.np.slice(1, 4)) || 1), 1)} lần bình quân 3 năm. Phần định giá đã giảm bớt khoản này.`);

  const par = q.at(-1)?.charter ?? rec.years.at(-1)?.charter ?? null;
  const issued = par && rec.shares ? (rec.shares / (par / 10) - 1) * 100 : 0;
  if (issued >= 8) at('warn', 'Số cổ phiếu tăng sau báo cáo', `Hiện nhiều hơn ${fmtPct(issued, 0)} so với báo cáo gần nhất. EPS và giá trị sổ sách ở đây đã chia cho số cổ phiếu mới; nếu đợt phát hành có thu tiền thì vốn chủ thực tế cao hơn.`);

  if (ordinary && ttm) {
    const core = coreEbit(ttm);
    const other = ttm.pbt !== null && core !== null ? ttm.pbt - core : null;
    if (ttm.pbt !== null && ttm.pbt > 0 && other !== null && other / ttm.pbt > 0.5) {
      at('warn', 'Lãi phần lớn không từ kinh doanh chính', `${fmtPct((other / ttm.pbt) * 100, 0)} lợi nhuận trước thuế đến từ tài chính, công ty liên kết hoặc thu nhập khác.`);
    }
    if (before) {
      const rec1 = growth(ttm.recv, before.recv);
      if (rec1 !== null && e.facts.revG !== null && rec1 > 25 && rec1 > e.facts.revG + 25 && (ttm.recv ?? 0) > 0.15 * (ttm.ta ?? Infinity)) {
        at('warn', 'Khoản phải thu tăng nhanh hơn doanh thu', `Phải thu ${fmtSigned(rec1, 0)}, doanh thu ${fmtSigned(e.facts.revG, 0)} so với một năm trước: bán được hàng nhưng tiền về chậm.`);
      }
      const debtNow = (ttm.stDebt ?? 0) + (ttm.ltDebt ?? 0);
      const debtBefore = (before.stDebt ?? 0) + (before.ltDebt ?? 0);
      if (debtBefore > 0 && debtNow / debtBefore > 1.4 && debtNow > 0.3 * (ttm.eq ?? Infinity)) at('warn', 'Nợ vay tăng nhanh', `Nợ vay ${fmtSigned((debtNow / debtBefore - 1) * 100, 0)} trong một năm, lên ${fmtTy(debtNow, true)}.`);
    }
    if (e.facts.coverage !== null && e.facts.coverage < 1.5) at('bad', 'Lợi nhuận mỏng so với lãi vay', `Lợi nhuận kinh doanh chỉ gấp ${fmt(e.facts.coverage, 1)} lần lãi vay phải trả.`);
  }
  if (ordinary) {
    const fcf = rec.years.slice(-3).map(freeCashFlow);
    if (fcf.length === 3 && fcf.every((x) => x !== null && x < 0) && (freeCashFlow(ttm ?? rec.years[rec.years.length - 1]) ?? 0) < 0) at('warn', 'Dòng tiền tự do âm nhiều năm', 'Tiền làm ra chưa đủ bù tiền đầu tư trong cả 3 năm gần nhất và 4 quý gần đây.');
    if (e.facts.cfoNp !== null && e.facts.cfoNp < 0.4) at('warn', 'Lãi trên sổ nhiều hơn tiền thu về', e.facts.cfoNp <= 0 ? 'Có lãi nhưng hoạt động kinh doanh chi nhiều tiền hơn thu, tính chung 3 kỳ gần đây.' : `Cứ 1 đồng lãi chỉ thu về ${fmt(e.facts.cfoNp, 2)} đồng tiền mặt trong 3 kỳ gần đây.`);
    if (e.facts.cfoNp !== null && e.facts.cfoNp >= 1.1) at('good', 'Lợi nhuận đi kèm tiền thật', `Cứ 1 đồng lãi thu về ${fmt(e.facts.cfoNp, 2)} đồng tiền mặt.`);
    if (c.debt !== null && c.cash !== null && c.cash > c.debt * 1.2 && c.cash > 0.15 * (c.eq[4] ?? Infinity)) at('good', 'Tiền nhiều hơn nợ vay', `Có ${fmtTy(c.cash, true)} tiền và tiền gửi, nợ vay ${fmtTy(c.debt, true)}.`);
  }
  if (rec.kind === 'NH' && c.b) {
    if (c.b.npl !== null && c.b.npl > 2.5) at('bad', 'Nợ xấu cao', `Tỷ lệ nợ xấu ${fmtPct(c.b.npl, 2)}.`);
    if (c.b.llr !== null && c.b.llr < 60) at('warn', 'Dự phòng nợ xấu mỏng', `Dự phòng mới bằng ${fmtPct(c.b.llr, 0)} nợ xấu.`);
    if (c.b.npl !== null && c.b.npl < 1.2 && (c.b.llr ?? 0) > 120) at('good', 'Nợ xấu thấp, dự phòng dày', `Nợ xấu ${fmtPct(c.b.npl, 2)}, dự phòng bằng ${fmtPct(c.b.llr, 0)} nợ xấu.`);
  }
  const roe = e.facts.roe.filter((x) => x !== null) as number[];
  if (roe.length === 5 && roe.every((x) => x >= 15)) at('good', 'Sinh lời cao đều đặn', `ROE luôn từ ${fmtPct(Math.min(...roe), 0)} trở lên trong cả 5 kỳ.`);
  const np = c.np;
  if (np.every((x) => x !== null) && np.every((x, i) => i === 0 || (x as number) > (np[i - 1] as number)) && (np[0] as number) > 0) at('good', 'Lợi nhuận tăng liên tục', 'Lãi kỳ sau luôn cao hơn kỳ trước trong cả 5 kỳ.');
  const order = { bad: 0, warn: 1, good: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}

export interface CanslimContext {
  price: Num;
  /** 1–99, null nếu chưa có */
  rsRating: Num;
  /** % cách đỉnh 52 tuần (số âm hoặc 0) */
  fromHigh52: Num;
  /** Khối lượng phiên gần nhất / bình quân 20 phiên */
  volumeRatio: Num;
  market: { label: string; ok: boolean | null } | null;
}
export interface CanslimRow {
  letter: string;
  name: string;
  question: string;
  value: string;
  goal: string;
  /** null = chưa đủ dữ liệu */
  pass: boolean | null;
}

export function canslim(rec: CompanyRecord, e: Evaluated, ctx: CanslimContext): CanslimRow[] {
  const { c } = e.facts;
  const qG = c.nq !== null && c.nq0 !== null ? (c.nq0 > 0 ? growth(c.nq, c.nq0) : null) : null;
  const turned = c.nq !== null && c.nq0 !== null && c.nq0 <= 0 && c.nq > 0;
  const rG = growth(c.rq, c.rq0);
  const roe = e.facts.roe[4];
  const cagr = e.facts.npCagr;
  const held = (rec.foreignPct ?? 0) + (rec.statePct ?? 0);
  const room = rec.foreignPct !== null && rec.foreignPct >= 5;
  return [
    {
      letter: 'C',
      name: 'Lợi nhuận quý gần nhất',
      question: 'Quý này có lãi tăng mạnh so với cùng kỳ?',
      value: turned ? 'Từ lỗ sang lãi' : qG === null ? (c.nq !== null && c.nq <= 0 ? 'Đang lỗ' : '—') : `${fmtSigned(qG, 0)} (doanh thu ${fmtSigned(rG, 0)})`,
      goal: 'từ +25%',
      pass: turned ? true : qG === null ? (c.nq !== null && c.nq <= 0 ? false : null) : qG >= 25,
    },
    {
      letter: 'A',
      name: 'Tăng trưởng hằng năm',
      question: 'Lãi có tăng đều qua các năm và ROE đủ cao?',
      value: `${cagr === null ? '—' : `${fmtSigned(cagr, 0)}/năm`} · ROE ${fmtPct(roe, 1)}`,
      goal: 'từ +20%/năm, ROE từ 17%',
      pass: roe === null ? null : cagr === null ? (roe < 17 ? false : null) : cagr >= 20 && roe >= 17,
    },
    {
      letter: 'N',
      name: 'Gần đỉnh giá mới',
      question: 'Giá có đang ở gần đỉnh 52 tuần?',
      value: ctx.fromHigh52 === null ? '—' : `Cách đỉnh ${fmtPct(Math.abs(ctx.fromHigh52), 0)}`,
      goal: 'cách đỉnh dưới 15%',
      pass: ctx.fromHigh52 === null ? null : Math.abs(ctx.fromHigh52) <= 15,
    },
    {
      letter: 'S',
      name: 'Cung và cầu',
      question: 'Khối lượng có tăng so với bình thường?',
      value: ctx.volumeRatio === null ? '—' : `${fmtX(ctx.volumeRatio, 1)} bình quân 20 phiên`,
      goal: 'từ 1,2 lần',
      pass: ctx.volumeRatio === null ? null : ctx.volumeRatio >= 1.2,
    },
    {
      letter: 'L',
      name: 'Dẫn đầu hay tụt lại',
      question: 'Cổ phiếu có mạnh hơn phần lớn thị trường?',
      value: ctx.rsRating === null ? '—' : `Sức mạnh giá ${ctx.rsRating}/99`,
      goal: 'từ 80',
      pass: ctx.rsRating === null ? null : ctx.rsRating >= 80,
    },
    {
      letter: 'I',
      name: 'Nhà đầu tư lớn nắm giữ',
      question: 'Có khối ngoại và tổ chức tham gia?',
      value: rec.foreignPct === null ? '—' : `Khối ngoại ${fmtPct(rec.foreignPct, 1)}${held > (rec.foreignPct ?? 0) ? ` · Nhà nước ${fmtPct(rec.statePct, 1)}` : ''}`,
      goal: 'khối ngoại từ 5%',
      pass: rec.foreignPct === null ? null : room,
    },
    {
      letter: 'M',
      name: 'Thị trường chung',
      question: 'Thị trường chung có thuận lợi?',
      value: ctx.market?.label ?? '—',
      goal: 'thuận lợi',
      pass: ctx.market?.ok ?? null,
    },
  ];
}

/** Câu so sánh ngắn cho từng tiêu chí trong thẻ điểm cộng, điểm trừ */
export function explain(x: Criterion, peers: PeerStats): string {
  const unit = (v: Num) => (x.unit === '%' ? fmtPct(v) : x.unit === 'x' ? fmtX(v, 2) : x.unit === 'ty' ? fmtTy(v, true) : fmt(v, 0));
  if (x.id === 'coverage' && x.now === null) return 'Gần như không vay nợ';
  if (x.id === 'netDebt' && x.now !== null && x.now < 0) return 'Tiền và tiền gửi nhiều hơn nợ vay';
  if (x.id === 'npG' && x.now === null) return x.score > 5 ? 'Từ lỗ chuyển sang lãi' : 'Kỳ trước lỗ, kỳ này chưa phục hồi';
  if (x.id === 'pe' && x.now === null) return 'Đang lỗ nên không có P/E';
  if (x.id === 'stable') return `${x.now}/5 kỳ có lãi`;
  if (x.id === 'fair') return `Giá trị ước tính ${x.now !== null && x.now >= 0 ? 'cao hơn' : 'thấp hơn'} thị giá ${fmtPct(Math.abs(x.now ?? 0), 0)}`;
  if (x.group === 'industry') return `${peers.sector} ${unit(x.now)}, toàn thị trường ${unit(x.peerNow)}`;
  return x.peerNow === null ? `${unit(x.now)}, điểm tối đa khi ${x.goal}` : `${unit(x.now)} so với ngành ${unit(x.peerNow)}`;
}
