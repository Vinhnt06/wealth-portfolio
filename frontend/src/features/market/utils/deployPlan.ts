/**
 * Kế hoạch giải ngân: một kết luận duy nhất, ba bước 30/30/40 mở lần lượt.
 * Khung 3 bước của VPBankS Research (10/12/2026), điều kiện và ngưỡng theo số đo của app.
 * Gộp từ bốn bảng cũ (Khi nào được mua mới, 6 biến số, Lợi nhuận × Vốn, Yếu tố vĩ mô) để mỗi điều kiện chỉ xét một lần.
 *
 * Kiểm chứng 31/12/2026 (VN-Index 01/2018–12/2026, xét cuối tuần, không nhìn trước, tiền mặt 4,5%/năm, phí 0,15%):
 *  - Luôn nắm giữ: +5,2%/năm, sụt −45%. Chỉ dùng cổng thị trường + lợi suất: +9,9%, −23%.
 *  - Bản cũ (bước 3 = vượt đỉnh 60 phiên + thanh khoản + khối ngoại mua ròng): +8,1%, −10%; bước 3 chỉ mở 17 phiên trong 9 năm.
 *  - Bản này (bước 3 = trên MA200 + thanh khoản ≥ mức thường): +9,8%, −14%, bước 3 mở 340 phiên.
 *    Hơn bản cũ ở cả 2018–2022 (+11,5 so với +9,1) và 2023–2026 (+7,7 so với +6,7).
 *  - Từng điều kiện, VN-Index sau 60 phiên (nền +1,7%): Fed tăng −1,2 / không tăng +3,5; tỷ giá căng +0,4 / ổn +2,2;
 *    định giá rẻ +2,5 / đắt +0,1; thanh khoản < 0,8 lần −1,0 / từ 1,2 lần +4,9. Fed chỉ khác biệt ở 2018–2022.
 *  - Khối ngoại mua ròng +1,0 / bán ròng +2,8: KHÔNG dự báo được nên không dùng làm điều kiện, chỉ hiện để tham khảo.
 * Hạn chế: các phiên chồng lấn, chỉ vài chu kỳ lãi suất. Là khung kiểm soát rủi ro, không phải dự báo.
 */
import type { Valuation, YieldTrend } from './buyTiming';

export interface MarketTape {
  date: string;
  /** Thanh khoản TB 20 phiên, tỷ đồng (HOSE) */
  avg20: number;
  /** avg20 / trung vị 250 phiên */
  ratio: number;
}

export interface PlanInputs {
  market: { open: boolean; close: number; ma200: number; vol20: number; vol20Median: number } | null;
  capital: YieldTrend | null;
  valuation: Valuation | null;
  tape: MarketTape | null;
  /** % thay đổi USD/VND 1 tháng và DXY 3 tháng */
  usdVnd1M: number | null;
  dxy3M: number | null;
  /** Thay đổi lãi suất Fed trong 6 tháng, điểm % */
  fed6M: number | null;
}

export interface Condition {
  label: string;
  /** null = chưa có số */
  ok: boolean | null;
  now: string;
  /** Mốc để đạt */
  need: string;
  /** Việc cần chờ, viết tiếp sau chữ "chờ" */
  wait: string;
}

export type StepStatus = 'OPEN' | 'WAIT' | 'UNKNOWN';
export interface Step {
  pct: number;
  title: string;
  status: StepStatus;
  conditions: Condition[];
}

export type PlanTone = 'GO' | 'PROBE' | 'STOP' | 'UNKNOWN';
export interface Plan {
  steps: Step[];
  /** % vốn cổ phiếu được giải ngân */
  openPct: number;
  tone: PlanTone;
  title: string;
  reason: string;
}

/** Tỷ giá coi là căng khi USD/VND tăng từ 1% trong 1 tháng hoặc DXY tăng từ 3% trong 3 tháng */
const USDVND_MAX = 1;
const DXY_MAX = 3;

const f = (v: number, d = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });
const s = (v: number, d = 1) => `${v > 0 ? '+' : ''}${f(v, d)}`;
const NO_DATA = 'Chưa có số';

const median = (a: number[]) => {
  const b = [...a].sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
};

/** `rows` tăng dần theo ngày, chỉ gồm phiên đã đóng cửa; value = tỷ đồng */
export function marketTape(rows: { date: string; value: number }[]): MarketTape | null {
  if (rows.length < 250) return null;
  const avg20 = rows.slice(-20).reduce((t, r) => t + r.value, 0) / 20;
  const mid = median(rows.slice(-250).map((r) => r.value));
  return mid > 0 ? { date: rows[rows.length - 1].date, avg20, ratio: avg20 / mid } : null;
}

/** Số liệu bổ sung, KHÔNG tính vào kết luận */
export interface PlanReference {
  label: string;
  value: string;
}

export interface PlanData {
  plan: Plan;
  references: PlanReference[];
  asOf: string | null;
}

function buildSteps(i: PlanInputs): Step[] {
  const { valuation: v, market: m, capital: c, tape: t } = i;
  const cheap = v && v.overBond !== null && v.typicalOverBond !== null ? v.overBond >= v.typicalOverBond : null;
  // Một trong hai đã vượt mốc thì chắc chắn là căng, dù số kia bị thiếu
  const fxTight =
    (i.usdVnd1M ?? -Infinity) >= USDVND_MAX || (i.dxy3M ?? -Infinity) >= DXY_MAX ? true : i.usdVnd1M === null || i.dxy3M === null ? null : false;

  const plan: Omit<Step, 'status'>[] = [
    {
      pct: 30,
      title: 'Giá rẻ, không hoảng loạn',
      conditions: [
        {
          label: 'Định giá',
          ok: cheap,
          now: v ? `P/E ${f(v.pe)}${cheap === null ? '' : cheap ? ', rẻ hơn mức thường' : ', đắt hơn mức thường'}` : NO_DATA,
          need: 'Rẻ hơn mức thường so với trái phiếu',
          wait: 'định giá rẻ lại',
        },
        {
          label: 'Biến động',
          ok: m ? m.open : null,
          now: m ? `${f(m.vol20, 2)}%/phiên` : NO_DATA,
          need: m ? `Từ ${f(m.vol20Median, 2)}% trở xuống, hoặc VN-Index trên MA200` : '',
          wait: 'thị trường bớt biến động',
        },
        {
          label: 'Lãi suất trong nước',
          ok: c ? c.trend !== 'RISING' : null,
          now: c ? `TPCP 10 năm ${f(c.value, 2)}%` : NO_DATA,
          need: c ? `Dưới ${f(c.tightFrom, 2)}%` : '',
          wait: 'lợi suất trái phiếu ngừng tăng',
        },
      ],
    },
    {
      pct: 30,
      title: 'Hết áp lực từ bên ngoài',
      conditions: [
        {
          label: 'Lãi suất Fed',
          ok: i.fed6M === null ? null : i.fed6M <= 0,
          now: i.fed6M === null ? NO_DATA : i.fed6M === 0 ? 'Giữ nguyên 6 tháng' : `${i.fed6M > 0 ? 'Tăng' : 'Giảm'} ${f(Math.abs(i.fed6M), 2)} điểm trong 6 tháng`,
          need: 'Ngừng tăng',
          wait: 'Fed ngừng tăng lãi suất',
        },
        {
          label: 'Tỷ giá',
          ok: fxTight === null ? null : !fxTight,
          now:
            [i.dxy3M === null ? '' : `Đồng USD ${s(i.dxy3M)}%/3 tháng`, i.usdVnd1M === null ? '' : `USD/VND ${s(i.usdVnd1M)}%/tháng`].filter(Boolean).join(', ') ||
            NO_DATA,
          need: `USD dưới +${DXY_MAX}% và USD/VND dưới +${USDVND_MAX}%`,
          wait: 'tỷ giá hạ nhiệt',
        },
      ],
    },
    {
      pct: 40,
      title: 'Xu hướng tăng trở lại',
      conditions: [
        {
          label: 'VN-Index',
          ok: m ? m.close >= m.ma200 : null,
          now: m ? `${f(m.close, 0)}, ${m.close >= m.ma200 ? 'trên' : 'dưới'} MA200` : NO_DATA,
          need: m ? `Từ ${f(m.ma200, 0)} (${m.close >= m.ma200 ? 'đang giữ được' : `còn ${s((m.ma200 / m.close - 1) * 100)}%`})` : '',
          wait: 'VN-Index vượt MA200',
        },
        {
          label: 'Thanh khoản',
          ok: t ? t.ratio >= 1 : null,
          now: t ? `${f(t.avg20, 0)} tỷ/phiên, bằng ${f(t.ratio * 100, 0)}% mức thường` : NO_DATA,
          need: 'Từ 100% mức thường',
          wait: 'thanh khoản về mức thường',
        },
      ],
    },
  ];

  // Mở lần lượt: bước sau chỉ mở khi bước trước đã mở
  let prevOpen = true;
  return plan.map((p) => {
    const failed = p.conditions.some((x) => x.ok === false);
    const unknown = p.conditions.some((x) => x.ok === null);
    const status: StepStatus = failed || (!prevOpen && !unknown) ? 'WAIT' : unknown ? 'UNKNOWN' : 'OPEN';
    prevOpen = status === 'OPEN';
    return { ...p, status };
  });
}

const join = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} và ${a[a.length - 1]}` : a[0] ?? '');
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function deployPlan(i: PlanInputs): Plan {
  const steps = buildSteps(i);
  const openPct = steps.reduce((t, x) => t + (x.status === 'OPEN' ? x.pct : 0), 0);
  const next = steps.find((x) => x.status !== 'OPEN');
  const waits = next ? next.conditions.filter((x) => x.ok === false).map((x) => x.wait) : [];
  const missing = next ? next.conditions.filter((x) => x.ok === null).map((x) => x.label.charAt(0).toLowerCase() + x.label.slice(1)) : [];
  const waitText = waits.length ? `chờ ${join(waits)}` : `chưa có số ${join(missing)}`;
  const base = { steps, openPct };

  if (openPct === 100) return { ...base, tone: 'GO', title: 'Được mua đủ', reason: 'Giá rẻ, áp lực bên ngoài đã giảm và xu hướng đang tăng.' };
  if (openPct > 0) {
    return { ...base, tone: openPct > 30 ? 'GO' : 'PROBE', title: openPct > 30 ? 'Mua từng phần' : 'Chỉ mua thăm dò', reason: `Muốn mua thêm: ${waitText}.` };
  }
  if (!waits.length) return { ...base, tone: 'UNKNOWN', title: 'Chưa đủ số liệu', reason: `${cap(waitText)}.` };
  return { ...base, tone: 'STOP', title: 'Chưa mua mới', reason: `${cap(waitText)}.` };
}
