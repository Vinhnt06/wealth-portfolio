/** Dữ liệu API /api/market/fundamentals trả cho giao diện */
import type { PeerStats } from './facts';
import type { Grade, GroupId, SizeRanks } from './scoring';
import type { CompactCompany, CompanyRecord, Num } from './types';

export interface PeerRow {
  s: string;
  n: string;
  ex: string;
  mcap: Num;
  pe: Num;
  pb: Num;
  roe: Num;
  nm: Num;
  de: Num;
  revG: Num;
  npG: Num;
  total: number;
  grade: Grade;
  upside: Num;
}
export interface FundamentalsPayload {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  /** Giá đóng cửa gần nhất, đồng */
  closePrice: Num;
  compact: CompactCompany;
  /** null khi nguồn không trả báo cáo chi tiết: giao diện vẫn chấm điểm được từ bản rút gọn */
  record: CompanyRecord | null;
  high52: Num;
  low52: Num;
  volume20: Num;
  /** Nguồn đang chậm nên thiếu tỷ số hoặc lịch sử */
  partial: boolean;
  history: { d: string; pe: Num; pb: Num }[];
  peers: PeerStats;
  /** Mức giữa của ngành: điểm từng nhóm và điểm tổng */
  sectorScore: { groups: Partial<Record<GroupId, Num>>; total: Num };
  ranks: SizeRanks;
  /** Thứ hạng theo điểm tại giá đóng cửa */
  marketRank: { pos: number; total: number };
  sectorRank: { pos: number; total: number };
  /** Các mã cùng ngành, vốn hoá lớn → nhỏ */
  peerRows: PeerRow[];
  riskFree: number;
  /** Ngày cập nhật danh sách toàn thị trường */
  universeDate: string;
}
