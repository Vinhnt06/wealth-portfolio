/**
 * Diễn giải trạng thái mã chứng khoán DNSE trả về (API secdef, mô tả theo tài liệu DNSE OpenAPI). Thuần hàm.
 * Mã bình thường (NRM) và trạng thái niêm yết mới (NWE, NWN) không gắn cờ.
 */
export type FlagLevel = 'high' | 'medium' | 'low';

export interface SymbolFlag {
  level: FlagLevel;
  /** Nhãn ngắn hiển thị cạnh mã */
  label: string;
  /** Mô tả đầy đủ (khi rê chuột) */
  detail: string;
}

export interface SymbolStatusCodes {
  securityStatus?: string;
  symbolAdminStatusCode?: string;
  symbolTradingMethodStatusCode?: string;
  symbolTradingSanctionStatusCode?: string;
}

const FLAGS: Record<string, SymbolFlag> = {
  HALT: { level: 'high', label: 'Ngừng GD', detail: 'Ngừng giao dịch' },
  SUS: { level: 'high', label: 'Tạm ngừng', detail: 'Tạm ngừng giao dịch' },
  TFR: { level: 'high', label: 'Ngưng GD', detail: 'Ngưng giao dịch do hạn chế' },
  CR: { level: 'high', label: 'Kiểm soát + hạn chế', detail: 'Kiểm soát và hạn chế giao dịch' },
  RES: { level: 'high', label: 'Hạn chế', detail: 'Hạn chế giao dịch' },
  SLS: { level: 'high', label: 'GD đặc biệt', detail: 'Giao dịch đặc biệt sau tạm ngưng' },
  CTR: { level: 'medium', label: 'Kiểm soát', detail: 'Diện kiểm soát' },
  SNE: { level: 'medium', label: 'GD đặc biệt', detail: 'Giao dịch đặc biệt do lâu không giao dịch' },
  DTL: { level: 'medium', label: 'Chuyển sàn', detail: 'Hủy niêm yết để chuyển sàn' },
  WFR: { level: 'low', label: 'Cảnh báo', detail: 'Cảnh báo vi phạm báo cáo tài chính' },
  WID: { level: 'low', label: 'Cảnh báo', detail: 'Cảnh báo vi phạm công bố thông tin' },
  WOV: { level: 'low', label: 'Cảnh báo', detail: 'Cảnh báo vi phạm khác' },
};
const RANK: Record<FlagLevel, number> = { high: 3, medium: 2, low: 1 };

/** Cờ nặng nhất làm nhãn, mô tả gộp mọi trạng thái; null nếu mã bình thường */
export function flagFromStatus(codes: SymbolStatusCodes): SymbolFlag | null {
  const found = [codes.securityStatus, codes.symbolTradingSanctionStatusCode, codes.symbolAdminStatusCode, codes.symbolTradingMethodStatusCode]
    .map((code) => (code ? FLAGS[code] : undefined))
    .filter((f): f is SymbolFlag => Boolean(f))
    .sort((a, b) => RANK[b.level] - RANK[a.level]);
  if (found.length === 0) return null;
  return { ...found[0], detail: Array.from(new Set(found.map((f) => f.detail))).join(' · ') };
}
