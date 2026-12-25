/**
 * Nhóm so sánh của từng doanh nghiệp. Dựa trên phân ngành ICB 4 cấp của nguồn dữ liệu, thêm ba nhóm
 * mà ICB xếp lẫn vào ngành khác nhưng ở Việt Nam luôn được so với nhau.
 */
import type { CompactCompany } from './types';

/** Mã ngành → tên và mã ngành cha */
export type IndustryTree = Record<string, { n: string; p: string | null }>;

export const EXTRA_GROUPS: Record<string, { n: string; p: string; symbols: string }> = {
  KCN: { n: 'Khu công nghiệp', p: '8630', symbols: 'BCM KBC IDC SIP SZC SZB SZL SZG NTC LHG TIP D2D VGC ITA MH3 HPI SNZ BAX IDV TID VRG TIX CCI PXL' },
  HK: { n: 'Hàng không', p: '2770', symbols: 'HVN VJC ACV SCS NCT SGN SAS NCS MAS NAS AST CIA ARM' },
  CSTN: { n: 'Cao su tự nhiên', p: '1350', symbols: 'GVR PHR DPR TRC DRI HRC TNC RTB SBR BRR DRG' },
};

/** Tên gọn hơn cho các nhóm có tên dài hoặc khó hiểu */
const SHORT_NAME: Record<string, string> = {
  '8633': 'Phát triển bất động sản',
  '8630': 'Bất động sản',
  '8637': 'Dịch vụ bất động sản',
  '2350': 'Xây dựng và vật liệu',
  '2357': 'Xây dựng',
  '2799': 'Môi trường và xử lý chất thải',
  '3763': 'Dệt may, trang sức',
  '3573': 'Nông sản và thủy sản',
  '3533': 'Bia',
  '3530': 'Đồ uống',
  '1775': 'Khai khoáng',
  '5379': 'Bán lẻ chuyên dụng',
  '7570': 'Điện, nước và khí đốt',
  '7500': 'Điện, nước và khí đốt',
  '7573': 'Khí đốt',
  '9530': 'Phần mềm và dịch vụ máy tính',
  '9570': 'Phần cứng và thiết bị công nghệ',
  '0573': 'Dịch vụ và thiết bị dầu khí',
  '0500': 'Dầu khí',
  '5557': 'Xuất bản',
  '3720': 'Hàng gia dụng',
  '8700': 'Dịch vụ tài chính khác',
  '8770': 'Dịch vụ tài chính khác',
};
export const WHOLE_MARKET = 'Toàn thị trường';
/** Ít hơn mức này thì mức giữa dễ lệch vì một, hai mã: so với ngành rộng hơn */
const ENOUGH = 10;
const BARELY = 5;

const KIND_GROUP = { NH: 'Ngân hàng', CK: 'Chứng khoán', BH: 'Bảo hiểm' } as const;

export interface Grouping {
  sectorOf: (c: CompactCompany) => string;
  members: Map<string, CompactCompany[]>;
}

/** Mỗi doanh nghiệp thuộc nhóm hẹp nhất còn đủ mã để so sánh; nhóm rộng vẫn gồm cả mã của các nhóm hẹp bên trong */
export function groupCompanies(list: CompactCompany[], tree: IndustryTree): Grouping {
  const byCode = new Map<string, CompactCompany[]>();
  const add = (key: string, c: CompactCompany) => {
    const own = byCode.get(key);
    if (own) own.push(c);
    else byCode.set(key, [c]);
  };
  const chain = (code: string | undefined): string[] => {
    const out: string[] = [];
    for (let at = code; at && tree[at] && out.length < 5; at = tree[at].p ?? undefined) out.push(at);
    // Cấp rộng nhất gộp cả bất động sản với tài chính nên không dùng để so sánh
    return out.filter((x) => !/^\d000$/.test(x));
  };
  // Ngân hàng, chứng khoán, bảo hiểm có mẫu báo cáo riêng nên chỉ so với nhau
  for (const c of list) for (const code of c.k === 'CT' ? chain(c.i) : [c.k]) add(code, c);

  const nameOf = (code: string) => SHORT_NAME[code] ?? KIND_GROUP[code as keyof typeof KIND_GROUP] ?? tree[code]?.n.replace(/ & /g, ' và ') ?? code;
  const pick = (c: CompactCompany): string | null => {
    if (c.k !== 'CT') return c.k;
    const codes = chain(c.i);
    const size = (code: string) => byCode.get(code)?.length ?? 0;
    return codes.find((x) => size(x) >= ENOUGH) ?? codes.reverse().find((x) => size(x) >= BARELY) ?? null;
  };
  const members = new Map<string, CompactCompany[]>([[WHOLE_MARKET, list]]);
  for (const c of list) {
    const code = pick(c);
    if (code) members.set(nameOf(code), byCode.get(code) as CompactCompany[]);
  }
  return {
    members,
    sectorOf: (c) => {
      const code = pick(c);
      const name = code ? nameOf(code) : WHOLE_MARKET;
      return members.has(name) ? name : WHOLE_MARKET;
    },
  };
}
