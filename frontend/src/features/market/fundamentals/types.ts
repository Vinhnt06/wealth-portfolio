/** Kiểu dữ liệu dùng chung cho mục Phân tích cơ bản. Mọi số tiền tính bằng TỶ ĐỒNG, trừ khi ghi khác. */

/** CT: doanh nghiệp thường · NH: ngân hàng · CK: chứng khoán · BH: bảo hiểm */
export type CompanyKind = 'CT' | 'NH' | 'CK' | 'BH';

export type Num = number | null;

/** Một kỳ báo cáo (quý: q = 1–4, năm: q = 0, cộng 4 quý: q = -1). Chi phí mang dấu âm. */
export interface FinancialPeriod {
  y: number;
  q: number;
  /** Ngày kết thúc kỳ, YYYY-MM-DD */
  e: string;
  /** Doanh thu thuần; ngân hàng = tổng thu nhập hoạt động; bảo hiểm = doanh thu thuần hoạt động bảo hiểm */
  rev: Num;
  gross: Num;
  sell: Num;
  admin: Num;
  finInc: Num;
  finCost: Num;
  interest: Num;
  pbt: Num;
  /** LNST của cổ đông công ty mẹ */
  np: Num;
  cash: Num;
  stInv: Num;
  recv: Num;
  inv: Num;
  ca: Num;
  ta: Num;
  liab: Num;
  cl: Num;
  ltl: Num;
  stDebt: Num;
  ltDebt: Num;
  /** Vốn chủ của cổ đông công ty mẹ (đã trừ lợi ích cổ đông thiểu số) */
  eq: Num;
  minority: Num;
  retained: Num;
  /** Vốn góp theo mệnh giá */
  charter: Num;
  cfo: Num;
  capex: Num;
  da: Num;
  divPaid: Num;
  /** Riêng ngân hàng */
  nii: Num;
  provision: Num;
  opex: Num;
  loans: Num;
  deposits: Num;
}

export interface BankRatios {
  nim: Num;
  npl: Num;
  /** Dự phòng / nợ xấu, % */
  llr: Num;
  /** Chi phí hoạt động / tổng thu nhập */
  cir: Num;
  /** Cho vay / tiền gửi khách hàng */
  ldr: Num;
  /** Tiền gửi khách hàng / tổng tài sản */
  dep: Num;
}

/** Hồ sơ đầy đủ của một mã, dựng từ báo cáo gốc */
export interface CompanyRecord {
  symbol: string;
  name: string;
  kind: CompanyKind;
  /** Triệu cổ phiếu đang lưu hành */
  shares: Num;
  years: FinancialPeriod[];
  quarters: FinancialPeriod[];
  bank: BankRatios | null;
  /** Tỷ lệ nước ngoài, Nhà nước đang nắm giữ, % */
  foreignPct: Num;
  statePct: Num;
}

/**
 * Bản rút gọn đủ để chấm điểm và so sánh toàn thị trường.
 * Các mảng 5 phần tử: 4 năm gần nhất rồi đến 4 quý gần nhất (TTM) — số dư lấy tại cuối kỳ.
 */
export interface CompactCompany {
  s: string;
  /** Tên ngắn và sàn, chỉ có trong danh sách toàn thị trường */
  n?: string;
  ex?: string;
  /** Mã ngành hẹp nhất, xem industries.ts */
  i?: string;
  k: CompanyKind;
  /** Kỳ gần nhất: "2026Q3" hoặc "2025" (chỉ có báo cáo năm) */
  p: string;
  /** Nhãn của 4 năm trong mảng 5 kỳ, null nếu thiếu báo cáo năm đó */
  ys: Num[];
  /** Triệu cổ phiếu */
  sh: Num;
  rev: Num[];
  np: Num[];
  gp: Num[];
  eq: Num[];
  ta: Num[];
  li: Num[];
  cur: Num[];
  cfo: Num[];
  capex: Num[];
  /** Doanh thu, LNST của 4 quý liền trước TTM */
  rev0: Num;
  np0: Num;
  /** LNST quý gần nhất và cùng kỳ năm trước */
  nq: Num;
  nq0: Num;
  rq: Num;
  rq0: Num;
  /** Quý cuối, doanh thu và LNST của 8 quý gần nhất (cũ → mới); chỉ có trong danh sách toàn thị trường */
  qe?: string;
  qr?: Num[];
  qn?: Num[];
  qk: Num;
  cr: Num;
  /** Nợ vay, tiền + đầu tư ngắn hạn, lợi ích cổ đông thiểu số */
  debt: Num;
  cash: Num;
  mi: Num;
  ebit: Num;
  ebitda: Num;
  int: Num;
  div: Num;
  b: BankRatios | null;
}
