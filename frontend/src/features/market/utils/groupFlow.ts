/**
 * Dòng tiền theo NHÓM (ngành × cỡ vốn hóa) trong phiên — module thuần, dùng cho Radar nổ vol.
 *
 * Mỗi mã thuộc: một ngành (theo bảng quét Minervini) và một cỡ vốn hóa (lớn / vừa / nhỏ, ngưỡng cố định
 * để so sánh được giữa các ngành). Gộp các mã cùng nhóm lại, đo:
 *  - tăng/giảm bình quân theo trọng số GTGD (mã nào có nhiều tiền thì ảnh hưởng nhiều, tránh một mã vốn hóa
 *    khổng lồ như VIC làm lệch cả ngành);
 *  - tiền vào ròng ước tính = GTGD các mã tăng − GTGD các mã giảm;
 *  - GTGD so với mức thường lệ 20 phiên (đã quy đổi cả phiên khi phiên chưa kết thúc);
 *  - mức hút tiền: tỷ trọng thanh khoản của nhóm hôm nay so với tỷ trọng thường lệ của nhóm. Dùng mức này
 *    (không dùng GTGD tuyệt đối) để phân loại, vì cả thị trường đông hay vắng thì nhóm nào hút nhiều hơn
 *    mọi khi mới là nhóm được dòng tiền chọn.
 * Phân loại trạng thái là mô tả phiên hôm nay theo quy tắc cố định, không phải dự báo.
 * Giao diện chỉ hiện kết luận; ngưỡng nằm ở đây.
 */

import { projectDayVolume } from './sessionVolume';

export type CapTier = 'LARGE' | 'MID' | 'SMALL';

/** Vốn hóa, tỷ đồng */
export const CAP_LARGE_T = 100_000;
export const CAP_MID_T = 20_000;

export const CAP_TIER_LABEL: Record<CapTier, string> = { LARGE: 'vốn hóa lớn', MID: 'vốn hóa vừa', SMALL: 'vốn hóa nhỏ' };
export const CAP_TIER_RANGE: Record<CapTier, string> = { LARGE: '≥ 100.000 tỷ', MID: '20.000–100.000 tỷ', SMALL: '< 20.000 tỷ' };

export const capTierOf = (capT: number): CapTier => (capT >= CAP_LARGE_T ? 'LARGE' : capT >= CAP_MID_T ? 'MID' : 'SMALL');

/** Nhóm ít hơn số mã này thì không đủ đại diện */
const MIN_MEMBERS = 3;
/** Khối lượng cả phiên thường khớp chưa tới mức này (khoảng 9:50) thì còn quá sớm để kết luận */
const EARLY_SHARE = 0.14;
const SURGE_RVOL = 1.3;

export type GroupStatus = 'STRONG_IN' | 'IN' | 'WEAK_UP' | 'MIXED' | 'WEAK_DOWN' | 'OUT' | 'STRONG_OUT' | 'WAIT';

export const GROUP_STATUS_TEXT: Record<GroupStatus, string> = {
  STRONG_IN: 'Tiền vào mạnh',
  IN: 'Tiền đang vào',
  WEAK_UP: 'Tăng, thanh khoản yếu',
  MIXED: 'Phân hóa',
  WEAK_DOWN: 'Giảm, thanh khoản yếu',
  OUT: 'Tiền đang ra',
  STRONG_OUT: 'Bán mạnh',
  WAIT: 'Chờ thêm dữ liệu',
};

export interface GroupStockInput {
  symbol: string;
  sector: string;
  /** Tỷ đồng */
  mktCapT: number;
  /** Đồng */
  price: number;
  changePct: number;
  liveVol: number;
  avgVol20: number;
  /** GTGD trung bình 20 phiên, tỷ đồng */
  avgVal20B: number;
  perf1W: number | null;
  perf1M: number | null;
}

export interface GroupMember {
  symbol: string;
  changePct: number;
  /** GTGD đã khớp hôm nay, tỷ đồng */
  valueB: number;
  /** Độ nổ vol quy đổi cả phiên so với TB20 */
  rVol: number;
  capT: number;
  tier: CapTier;
}

export interface GroupFlow {
  key: string;
  kind: 'sectorTier' | 'sector' | 'tier';
  label: string;
  sector: string | null;
  tier: CapTier | null;
  members: GroupMember[];
  n: number;
  up: number;
  down: number;
  /** Tăng/giảm bình quân theo trọng số GTGD, % */
  changePct: number;
  valueB: number;
  /** Tiền vào ròng ước tính, tỷ đồng (âm = tiền ra) */
  netFlowB: number;
  /** Tiền vào ròng / GTGD, % */
  netFlowPct: number;
  /** GTGD quy đổi cả phiên so với thường lệ (1 = bằng TB20) */
  flowRatio: number;
  shareNowPct: number;
  shareNormalPct: number;
  /** Nhóm hút tiền gấp mấy lần so với phần thường lệ (1 = như mọi khi) */
  relShare: number;
  /** Số mã vừa tăng vừa nổ vol */
  surgeUp: number;
  /** Trung vị tăng giảm 1 tuần / 1 tháng của các mã trong nhóm, % */
  perf1W: number | null;
  perf1M: number | null;
  leaders: GroupMember[];
  status: GroupStatus;
}

const median = (v: number[]) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r1 = (v: number) => Math.round(v * 10) / 10;

interface Row extends GroupMember {
  sector: string;
  normalB: number;
  perf1W: number | null;
  perf1M: number | null;
}

function classify(g: { changePct: number; up: number; n: number; netFlowPct: number; relShare: number }, early: boolean): GroupStatus {
  if (early) return 'WAIT';
  const breadth = (g.up / g.n) * 100;
  if (g.changePct >= 1 && breadth >= 60 && g.relShare >= 1.2 && g.netFlowPct >= 20) return 'STRONG_IN';
  if (g.changePct > 0 && breadth >= 50 && g.relShare >= 1 && g.netFlowPct > 0) return 'IN';
  if (g.changePct <= -1 && breadth <= 40 && g.relShare >= 1.2 && g.netFlowPct <= -20) return 'STRONG_OUT';
  if (g.changePct < 0 && breadth < 50 && g.relShare >= 1 && g.netFlowPct < 0) return 'OUT';
  if (g.changePct >= 0.3) return 'WEAK_UP';
  if (g.changePct <= -0.3) return 'WEAK_DOWN';
  return 'MIXED';
}

/**
 * @param share phần khối lượng cả phiên thường đã khớp tới lúc này, 0–1 (1 khi đã đóng cửa), xem sessionVolume.ts.
 * @param inSession đang trong giờ giao dịch
 */
export function buildGroupFlow(stocks: GroupStockInput[], share: number, inSession: boolean): { groups: GroupFlow[]; universe: number } {
  const early = inSession && share < EARLY_SHARE;
  // Mã không có lệnh nào trong khi thị trường đã khớp (tạm ngừng giao dịch, chờ chuyển sàn) thì không tính vào nhóm
  const marketTraded = stocks.some((s) => s.liveVol > 0);

  const rows: Row[] = stocks
    .filter((s) => s.price > 0 && s.mktCapT > 0 && (!marketTraded || s.liveVol > 0))
    .map((s) => {
      const valueB = (s.liveVol * s.price) / 1e9;
      const normalB = s.avgVal20B > 0 ? s.avgVal20B : (s.avgVol20 * s.price) / 1e9;
      return {
        symbol: s.symbol,
        sector: s.sector || 'Khác',
        changePct: s.changePct,
        valueB: r1(valueB),
        rVol: normalB > 0 ? Math.round((projectDayVolume(valueB, normalB, share) / normalB) * 100) / 100 : 0,
        capT: s.mktCapT,
        tier: capTierOf(s.mktCapT),
        normalB,
        perf1W: s.perf1W,
        perf1M: s.perf1M,
      };
    });

  const totalNow = rows.reduce((a, r) => a + r.valueB, 0);
  const totalNormal = rows.reduce((a, r) => a + r.normalB, 0);

  const make = (kind: GroupFlow['kind'], key: string, label: string, sector: string | null, tier: CapTier | null, list: Row[]): GroupFlow | null => {
    if (list.length < (kind === 'tier' ? 1 : MIN_MEMBERS)) return null;
    const valueB = list.reduce((a, r) => a + r.valueB, 0);
    const normalB = list.reduce((a, r) => a + r.normalB, 0);
    const changePct = valueB > 0 ? list.reduce((a, r) => a + r.changePct * r.valueB, 0) / valueB : list.reduce((a, r) => a + r.changePct, 0) / list.length;
    const netFlowB = list.reduce((a, r) => a + Math.sign(r.changePct) * r.valueB, 0);
    const up = list.filter((r) => r.changePct > 0).length;
    const down = list.filter((r) => r.changePct < 0).length;
    const netFlowPct = valueB > 0 ? (netFlowB / valueB) * 100 : 0;
    const flowRatio = normalB > 0 ? projectDayVolume(valueB, normalB, share) / normalB : 0;
    const dir = netFlowB >= 0 ? 1 : -1;
    const leaders = list.filter((r) => Math.sign(r.changePct) === dir).sort((a, b) => b.valueB - a.valueB).slice(0, 3);
    const shareNow = totalNow > 0 ? valueB / totalNow : 0;
    const shareNormal = totalNormal > 0 ? normalB / totalNormal : 0;
    const relShare = shareNormal > 0 ? shareNow / shareNormal : 0;
    const base = { changePct, up, n: list.length, netFlowPct, relShare };
    const toMember = ({ symbol, changePct: c, valueB: v, rVol, capT, tier: t }: Row): GroupMember => ({ symbol, changePct: c, valueB: v, rVol, capT, tier: t });
    return {
      key, kind, label, sector, tier,
      members: [...list].sort((a, b) => b.valueB - a.valueB).map(toMember),
      n: list.length, up, down,
      changePct: Math.round(changePct * 100) / 100,
      valueB: r1(valueB),
      netFlowB: r1(netFlowB),
      netFlowPct: Math.round(netFlowPct),
      flowRatio: Math.round(flowRatio * 100) / 100,
      shareNowPct: r1(shareNow * 100),
      shareNormalPct: r1(shareNormal * 100),
      relShare: Math.round(relShare * 100) / 100,
      surgeUp: list.filter((r) => r.changePct > 0 && r.rVol >= SURGE_RVOL).length,
      perf1W: median(list.map((r) => r.perf1W).filter((v): v is number => v !== null)),
      perf1M: median(list.map((r) => r.perf1M).filter((v): v is number => v !== null)),
      leaders: leaders.map(toMember),
      status: classify(base, early),
    };
  };

  const groups: GroupFlow[] = [];
  const push = (g: GroupFlow | null) => g && groups.push(g);
  const sectors = [...new Set(rows.map((r) => r.sector))];
  const tiers: CapTier[] = ['LARGE', 'MID', 'SMALL'];

  for (const sector of sectors) {
    const inSector = rows.filter((r) => r.sector === sector);
    push(make('sector', `sector:${sector}`, sector, sector, null, inSector));
    for (const tier of tiers) push(make('sectorTier', `st:${sector}:${tier}`, `${sector} · ${CAP_TIER_LABEL[tier]}`, sector, tier, inSector.filter((r) => r.tier === tier)));
  }
  for (const tier of tiers) push(make('tier', `tier:${tier}`, `Toàn thị trường · ${CAP_TIER_LABEL[tier]}`, null, tier, rows.filter((r) => r.tier === tier)));

  return { groups, universe: rows.length };
}
