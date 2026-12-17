/**
 * Cổ phiếu ĐẠT CHUẨN xu hướng (Minervini 8/8) đang tập trung ở NHÓM nào — module thuần, dùng cho Bộ lọc Minervini.
 *
 * Gộp mã theo ngành, theo ngành × cỡ vốn hóa, hoặc theo cỡ vốn hóa (cùng ngưỡng với bảng Dòng tiền theo nhóm
 * trong Radar nổ vol), rồi đếm:
 *  - số mã đạt 8/8 và số mã gần đạt 7/8;
 *  - tỷ lệ đạt chuẩn trong nhóm (đạt / số mã đủ thanh khoản của nhóm): nhóm có nhiều mã đạt mà tỷ lệ cao mới
 *    là nhóm dẫn đầu xu hướng, nhóm đông mã nhưng chỉ 1–2 mã đạt thì chưa;
 *  - RS trung bình của các mã đạt chuẩn.
 * Đây là mô tả hiện trạng bộ lọc, không phải dự báo. Giao diện chỉ hiện kết luận; ngưỡng nằm ở đây.
 */
import { CAP_TIER_LABEL, capTierOf, type CapTier } from './groupFlow';

/** Nhóm ít hơn số mã này thì không đủ đại diện */
export const MIN_GROUP_MEMBERS = 3;
/** Nhóm "dẫn đầu xu hướng": đạt chuẩn từ số mã này và chiếm từ tỷ lệ này trong nhóm */
export const LEADING_MIN_PASSED = 3;
export const LEADING_MIN_PCT = 25;

export interface PassInput {
  symbol: string;
  sector: string;
  /** Vốn hóa, tỷ đồng */
  mktCapT: number;
  rsRating: number;
  criteriaPassed: number;
  changePct: number;
}

export interface PassMember {
  symbol: string;
  rsRating: number;
  changePct: number;
  mktCapT: number;
  tier: CapTier;
}

export type PassGroupKind = 'sector' | 'sectorTier' | 'tier';

export interface PassedGroup {
  key: string;
  kind: PassGroupKind;
  label: string;
  sector: string | null;
  tier: CapTier | null;
  /** Số mã đủ thanh khoản trong nhóm */
  total: number;
  passed: number;
  near: number;
  /** Tỷ lệ mã đạt chuẩn trong nhóm, % (làm tròn) */
  passedPct: number;
  /** RS trung bình của các mã đạt chuẩn (0 nếu chưa có mã nào) */
  avgRs: number;
  /** Phần trăm trong tổng số mã đạt chuẩn của cả thị trường */
  shareOfPassedPct: number;
  leading: boolean;
  /** Mã đạt 8/8, RS cao đến thấp */
  members: PassMember[];
  /** Mã gần đạt 7/8, RS cao đến thấp */
  nearMembers: PassMember[];
  /** Chỉ có ở nhóm theo ngành: số mã đạt chuẩn theo cỡ vốn hóa */
  tierSplit: Record<CapTier, number> | null;
}

export interface PassedByGroup {
  groups: PassedGroup[];
  universe: number;
  totalPassed: number;
  totalNear: number;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

interface Acc {
  key: string;
  kind: PassGroupKind;
  label: string;
  sector: string | null;
  tier: CapTier | null;
  total: number;
  passed: PassMember[];
  near: PassMember[];
}

export function buildPassedByGroup(items: PassInput[]): PassedByGroup {
  const accs = new Map<string, Acc>();
  const rows = items.filter((it) => it.sector && it.mktCapT > 0 && Number.isFinite(it.criteriaPassed));

  const touch = (key: string, kind: PassGroupKind, label: string, sector: string | null, tier: CapTier | null): Acc => {
    let a = accs.get(key);
    if (!a) {
      a = { key, kind, label, sector, tier, total: 0, passed: [], near: [] };
      accs.set(key, a);
    }
    return a;
  };

  let totalPassed = 0;
  let totalNear = 0;
  for (const it of rows) {
    const tier = capTierOf(it.mktCapT);
    const member: PassMember = {
      symbol: it.symbol,
      rsRating: it.rsRating || 0,
      changePct: Number.isFinite(it.changePct) ? it.changePct : 0,
      mktCapT: it.mktCapT,
      tier,
    };
    const targets = [
      touch(`sector:${it.sector}`, 'sector', it.sector, it.sector, null),
      touch(`st:${it.sector}:${tier}`, 'sectorTier', `${it.sector} · ${CAP_TIER_LABEL[tier]}`, it.sector, tier),
      touch(`tier:${tier}`, 'tier', `Toàn thị trường · ${CAP_TIER_LABEL[tier]}`, null, tier),
    ];
    for (const a of targets) {
      a.total += 1;
      if (it.criteriaPassed === 8) a.passed.push(member);
      else if (it.criteriaPassed === 7) a.near.push(member);
    }
    if (it.criteriaPassed === 8) totalPassed += 1;
    else if (it.criteriaPassed === 7) totalNear += 1;
  }

  const byRs = (a: PassMember, b: PassMember) => b.rsRating - a.rsRating || b.mktCapT - a.mktCapT;
  const groups: PassedGroup[] = [];
  for (const a of accs.values()) {
    // Ba nhóm theo cỡ vốn hóa luôn hiện (để so sánh lớn/vừa/nhỏ), các nhóm còn lại cần đủ số mã
    if (a.kind !== 'tier' && a.total < MIN_GROUP_MEMBERS) continue;
    const members = [...a.passed].sort(byRs);
    const nearMembers = [...a.near].sort(byRs);
    const passed = members.length;
    const passedPct = a.total > 0 ? Math.round((passed / a.total) * 100) : 0;
    const tierSplit =
      a.kind === 'sector'
        ? members.reduce<Record<CapTier, number>>((acc, m) => ({ ...acc, [m.tier]: acc[m.tier] + 1 }), { LARGE: 0, MID: 0, SMALL: 0 })
        : null;
    groups.push({
      key: a.key,
      kind: a.kind,
      label: a.label,
      sector: a.sector,
      tier: a.tier,
      total: a.total,
      passed,
      near: nearMembers.length,
      passedPct,
      avgRs: passed > 0 ? Math.round(members.reduce((s, m) => s + m.rsRating, 0) / passed) : 0,
      shareOfPassedPct: totalPassed > 0 ? r1((passed / totalPassed) * 100) : 0,
      leading: passed >= LEADING_MIN_PASSED && passedPct >= LEADING_MIN_PCT,
      members,
      nearMembers,
      tierSplit,
    });
  }

  groups.sort((a, b) => b.passed - a.passed || b.passedPct - a.passedPct || b.avgRs - a.avgRs || b.near - a.near);
  return { groups, universe: rows.length, totalPassed, totalNear };
}
