/**
 * Chu kỳ theo dòng tiền xoay tua (cẩm nang "Chu kỳ, xoay tua dòng tiền, suy tàn thị trường 2020–2026").
 * Pha 1: Chứng khoán, Ngân hàng, Thép, Đầu tư công dẫn dắt (tiền rẻ, phục hồi)
 * Pha 2: Bất động sản, hạ tầng dẫn dắt (bùng nổ tài sản)
 * Pha 3: Phân bón, Hóa chất, Dầu khí, Cảng biển dẫn dắt (lạm phát, hàng hóa)
 * Pha 4: không nhóm nào dẫn dắt (thắt chặt, suy tàn)
 *
 * Quy tắc (đo tại phiên cuối, không nhìn trước):
 *  - Mỗi nhóm là chỉ số cân bằng của các mã đại diện (trung bình lợi suất ngày).
 *  - Pha 4: VN-Index dưới MA200 và MA200 đi xuống so với 20 phiên trước, đồng thời cả 3 nhóm giảm trong 63 phiên.
 *  - Ngược lại: nhóm có mức hơn VN-Index (63 phiên) lớn nhất, nếu hơn VN-Index và tự tăng, là pha hiện tại; không có thì "chưa rõ".
 *
 * Kiểm chứng 30/11/2026 (Entrade, 2017–11/2026, mẫu mỗi 5 phiên, VN-Index 6 tháng sau, trung bình theo năm):
 *  - Trình tự 2020–2022 khớp cẩm nang: Pha 1 (10/2020–06/2021) → Pha 3 sơ khai (07–10/2021) → Pha 2 (11/2021–02/2022)
 *    → Pha 3 (03–05/2022) → Pha 4 (06–12/2022). Khác cẩm nang: nhóm hàng hóa/cảng dẫn trước BĐS ở giữa 2021.
 *  - Pha 1 dẫn: +8,0%/6 tháng (6/9 năm dương). Pha 2 (BĐS) dẫn: −2,2% (5/9 năm) — yếu nhất, khớp ý "Pha 2 là hưng phấn".
 *    Pha 3 dẫn: +6,8% (8/9 năm) — không xấu như cẩm nang gợi ý. Cùng chiều với lookback 42 và 126 phiên.
 *  - Pha 4 (theo quy tắc giá): +9,9% (4/5 năm) — khi đủ điều kiện thì thường đã gần đáy, nên KHÔNG dùng làm lệnh bán;
 *    cẩm nang nói "thoát 100%" là cho lúc khóa van tiền tệ, quy tắc giá không bắt được lúc đó sớm.
 * Hạn chế: chỉ khoảng 2 chu kỳ đầy đủ; rổ mã chọn theo cẩm nang (có nhìn lại). Không phải tín hiệu mua bán.
 *
 * Đối chiếu các mốc ngày của cẩm nang với giá Entrade (30/11/2026): đỉnh/đáy lớn đúng hoặc lệch 1–4 ngày
 * (DIG 10/01/2022, VN-Index đáy 15/11/2022, VND đỉnh 20/09/2023, DIG 12/04/2024, VIC 19,85 → 265, ×13,4, +40,78% tháng 3/2025).
 * Sai: "HAH bứt phá 28/06/2021" (KL 0,6 lần TB20), "VND bứt phá 05/05/2023" (−0,9%, KL 0,4 lần), "DPM thoát đáy 7/2021"
 * (đáy 29/01/2021), "VND bật chữ V 21/11/2022" (+1,9%, đáy 14/11).
 */

export type RotationPhase = 'P1' | 'P2' | 'P3' | 'P4' | 'NONE';
export type GroupKey = 'P1' | 'P2' | 'P3';

export const ROTATION_GROUPS: Record<GroupKey, { label: string; hint: string; symbols: string[] }> = {
  P1: {
    label: 'Chứng khoán, Ngân hàng, Thép, Đầu tư công',
    hint: 'Pha 1: tiền rẻ, phục hồi',
    symbols: 'SSI VND VCI HCM TCB VPB MBB CTG STB ACB HPG HSG NKG VCG LCG HHV'.split(' '),
  },
  P2: {
    label: 'Bất động sản, hạ tầng',
    hint: 'Pha 2: bùng nổ tài sản',
    symbols: 'DIG CEO NLG KDH DXG PDR NVL CII'.split(' '),
  },
  P3: {
    label: 'Phân bón, Hóa chất, Dầu khí, Cảng biển',
    hint: 'Pha 3: lạm phát, hàng hóa',
    symbols: 'DPM DCM DGC CSV PVD PVS BSR GAS HAH GMD VSC PVT'.split(' '),
  },
};

export const PHASE_LABEL: Record<RotationPhase, string> = {
  P1: 'Pha 1 · Tiền rẻ & phục hồi',
  P2: 'Pha 2 · Bùng nổ tài sản',
  P3: 'Pha 3 · Lạm phát & hàng hóa',
  P4: 'Pha 4 · Thắt chặt & suy tàn',
  NONE: 'Chưa rõ nhóm dẫn dắt',
};

export const LOOKBACK = 63;
const SHORT = 21;

/** Chuỗi giá đóng cửa theo ngày (yyyy-mm-dd) */
export type CloseSeries = Map<string, number>;

export interface GroupState {
  key: GroupKey;
  /** % thay đổi 63 phiên của nhóm và mức hơn/kém VN-Index (điểm %) */
  ret: number;
  rs: number;
  /** Mức hơn/kém VN-Index 21 phiên gần nhất: tiền đang vào thêm hay rút ra */
  rsShort: number;
  /** % mã trong nhóm có giá trên MA50 */
  above50: number;
  /** Mã mạnh nhất nhóm (63 phiên) */
  leaders: { symbol: string; ret: number }[];
}

/**
 * Nhóm đang hưởng lợi theo RS 6 tháng (126 phiên) so với VN-Index.
 * Kiểm chứng 30/11/2026 (2017–2026, 8 nhóm dưới đây, mỗi quý xếp hạng một lần, không chồng mẫu):
 * 2 nhóm mạnh nhất hơn 2 nhóm yếu nhất +4,9 điểm %/quý sau đó (so với VN-Index), 8/10 năm dương, 2022–2026 +3,1.
 * Xét 3 tháng thì yếu hơn (+3,7, 2022–2026 −0,9); 12 ngành ICB xét 6 tháng chỉ +0,8 (5/10 năm). Khoảng 40 mẫu mỗi cách.
 */
export const RS_LOOKBACK = 126;
/** Số nhóm đứng đầu/cuối được gọi là "đang hưởng lợi"/"đang yếu" (1/3 của 8 nhóm, như lúc kiểm chứng) */
export const RS_TOP_N = 2;

export interface SectorRs {
  label: string;
  sector: string;
  symbols: string[];
  /** Hơn/kém VN-Index trong 6 tháng, điểm % */
  rs: number;
}

export interface RotationResult {
  date: string;
  phase: RotationPhase;
  groups: GroupState[];
  vni: { close: number; ma200: number; ma200Rising: boolean; ret: number };
  /** 8 nhóm cẩm nang xếp theo RS 6 tháng (mạnh → yếu) */
  sectors: SectorRs[];
  /** RS 6 tháng theo tên nhóm cho danh sách theo pha */
  chipRs: Record<string, number>;
  /** Pha theo phiên cuối mỗi tháng, 24 tháng gần nhất */
  timeline: { month: string; phase: RotationPhase }[];
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;

export function computeRotation(stocks: Record<string, CloseSeries>, vni: CloseSeries): RotationResult | null {
  const dates = [...vni.keys()].sort();
  if (dates.length < 300) return null;
  const vc = dates.map((d) => vni.get(d)!);

  // Chỉ số cân bằng của một nhóm mã
  const groupIndex = (symbols: string[]) => {
    let v = 100;
    return dates.map((d, i) => {
      if (i === 0) return v;
      const rs = symbols
        .map((s) => {
          const a = stocks[s]?.get(d);
          const b = stocks[s]?.get(dates[i - 1]);
          return a && b ? a / b - 1 : null;
        })
        .filter((x): x is number => x !== null && Math.abs(x) < 0.5);
      if (rs.length) v *= 1 + mean(rs);
      return v;
    });
  };
  const idx = {} as Record<GroupKey, number[]>;
  for (const g of Object.keys(ROTATION_GROUPS) as GroupKey[]) idx[g] = groupIndex(ROTATION_GROUPS[g].symbols);
  const ret = (a: number[], i: number, n: number) => (i >= n ? a[i] / a[i - n] - 1 : NaN);
  const sma = (a: number[], n: number, i: number) => (i < n - 1 ? NaN : mean(a.slice(i - n + 1, i + 1)));

  const phaseAt = (i: number): RotationPhase => {
    const keys = Object.keys(ROTATION_GROUPS) as GroupKey[];
    const raw = keys.map((g) => ret(idx[g], i, LOOKBACK));
    const rs = raw.map((r) => r - ret(vc, i, LOOKBACK));
    const m200 = sma(vc, 200, i);
    if (vc[i] < m200 && m200 < sma(vc, 200, i - 20) && raw.every((r) => r < 0)) return 'P4';
    const best = rs.indexOf(Math.max(...rs));
    return rs[best] > 0 && raw[best] > 0 ? keys[best] : 'NONE';
  };

  const k = dates.length - 1;
  const groups: GroupState[] = (Object.keys(ROTATION_GROUPS) as GroupKey[]).map((g) => {
    const syms = ROTATION_GROUPS[g].symbols.filter((s) => stocks[s]?.size);
    const per = syms.map((s) => {
      const arr = dates.map((d) => stocks[s].get(d)).filter((x): x is number => typeof x === 'number');
      const n = arr.length - 1;
      return { symbol: s, ret: n >= LOOKBACK ? arr[n] / arr[n - LOOKBACK] - 1 : NaN, above: arr[n] > sma(arr, 50, n) };
    });
    return {
      key: g,
      ret: ret(idx[g], k, LOOKBACK) * 100,
      rs: (ret(idx[g], k, LOOKBACK) - ret(vc, k, LOOKBACK)) * 100,
      rsShort: (ret(idx[g], k, SHORT) - ret(vc, k, SHORT)) * 100,
      above50: (100 * per.filter((p) => p.above).length) / Math.max(1, per.length),
      leaders: per
        .filter((p) => Number.isFinite(p.ret))
        .sort((a, b) => b.ret - a.ret)
        .slice(0, 3)
        .map((p) => ({ symbol: p.symbol, ret: p.ret * 100 })),
    };
  });

  const lastOfMonth = new Map<string, number>();
  dates.forEach((d, i) => lastOfMonth.set(d.slice(0, 7), i));
  const timeline = [...lastOfMonth.entries()].slice(-24).map(([month, i]) => ({ month, phase: phaseAt(i) }));

  const rs6 = (c: PlaybookChip) => (ret(groupIndex(c.symbols), k, RS_LOOKBACK) - ret(vc, k, RS_LOOKBACK)) * 100;
  const sectors: SectorRs[] = SECTOR_GROUPS.map((c) => ({ label: c.label, sector: c.sector, symbols: c.symbols, rs: rs6(c) }))
    .filter((x) => Number.isFinite(x.rs))
    .sort((a, b) => b.rs - a.rs);
  // RS 6 tháng của mọi nhóm xuất hiện trong danh sách theo pha (kể cả nhóm không nằm trong 8 nhóm xếp hạng)
  const chipRs: Record<string, number> = {};
  for (const ph of Object.values(PLAYBOOK_SECTORS)) for (const c of [...ph.lead, ...ph.avoid]) if (!(c.label in chipRs)) chipRs[c.label] = rs6(c);

  const m200 = sma(vc, 200, k);
  return {
    sectors,
    chipRs,
    date: dates[k],
    phase: phaseAt(k),
    groups,
    vni: { close: vc[k], ma200: m200, ma200Rising: m200 >= sma(vc, 200, k - 20), ret: ret(vc, k, LOOKBACK) * 100 },
    timeline,
  };
}

/** Yếu tố vĩ mô theo Module 1 của cẩm nang: +1 thuận, −1 nghịch, 0 trung tính, null chưa có số */
export interface RegimeFactor {
  key: 'liquidity' | 'rates' | 'fx' | 'credit';
  score: 1 | 0 | -1 | null;
  value: string;
}

/** Nhóm ngành theo cẩm nang cho từng pha của vòng tròn vĩ mô. `sector` là ngành ICB để lọc bộ lọc khi bấm. */
export interface PlaybookChip {
  label: string;
  sector: string;
  symbols: string[];
}

const CK: PlaybookChip = { label: 'Chứng khoán', sector: 'Dịch vụ tài chính', symbols: ['SSI', 'VND', 'VCI', 'HCM'] };
const NH: PlaybookChip = { label: 'Ngân hàng', sector: 'Ngân hàng', symbols: ['TCB', 'VPB', 'MBB', 'CTG', 'STB', 'ACB'] };
const THEP: PlaybookChip = { label: 'Thép', sector: 'Nguyên vật liệu', symbols: ['HPG', 'HSG', 'NKG'] };
const DTC: PlaybookChip = { label: 'Đầu tư công', sector: 'Hàng hóa công nghiệp', symbols: ['VCG', 'LCG', 'HHV'] };
const BDS: PlaybookChip = { label: 'Bất động sản', sector: 'Bất động sản', symbols: ['DIG', 'CEO', 'NLG', 'KDH', 'DXG', 'PDR', 'NVL'] };
const HT: PlaybookChip = { label: 'Xây dựng, hạ tầng', sector: 'Hàng hóa công nghiệp', symbols: ['CII', 'VCG', 'LCG', 'HHV'] };
const PB: PlaybookChip = { label: 'Phân bón, hóa chất', sector: 'Nguyên vật liệu', symbols: ['DPM', 'DCM', 'DGC', 'CSV'] };
const DK: PlaybookChip = { label: 'Dầu khí', sector: 'Năng lượng', symbols: ['PVD', 'PVS', 'BSR', 'GAS'] };
const CB: PlaybookChip = { label: 'Cảng, vận tải biển', sector: 'Vận tải', symbols: ['HAH', 'GMD', 'VSC', 'PVT'] };
/** 8 nhóm dùng để xếp RS (đã kiểm chứng) */
export const SECTOR_GROUPS: PlaybookChip[] = [CK, NH, THEP, DTC, BDS, PB, DK, CB];
const BDS_NO: PlaybookChip = { label: 'BĐS nợ cao, đầu cơ', sector: 'Bất động sản', symbols: ['DIG', 'CEO', 'NVL', 'PDR'] };

/**
 * Pha vòng tròn ↔ pha cẩm nang: Phục hồi = Pha 1, Mở rộng = Pha 2, Cuối chu kỳ = Pha 3, Suy thoái = Pha 4.
 * "Chưa đến lượt / đã qua": nhóm của pha sau (chưa tới) hoặc pha trước (tiền đang rút) theo trình tự xoay tua.
 */
export const PLAYBOOK_SECTORS: Record<'recovery' | 'expansion' | 'late' | 'recession', { lead: PlaybookChip[]; avoid: PlaybookChip[] }> = {
  recovery: { lead: [CK, NH, THEP, DTC], avoid: [PB, DK, CB] },
  expansion: { lead: [BDS, HT], avoid: [PB, DK] },
  late: { lead: [PB, DK, CB], avoid: [BDS, CK] },
  recession: { lead: [], avoid: [BDS_NO, CK] },
};
