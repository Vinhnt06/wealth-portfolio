/** Lọc "Tin chính": chỉ giữ tin về vĩ mô, thị trường và doanh nghiệp niêm yết, xét theo tiêu đề. */
import symbols from '../market/data/sectorFullMapping.json';

const KEY_TERMS = [
  // Vĩ mô
  'lãi suất', 'tỷ giá', 'đồng usd', 'giá usd', 'fed', 'lạm phát', 'cpi', 'gdp', 'tín dụng', 'ngân hàng nhà nước', 'trái phiếu',
  'thuế quan', 'thuế nhập khẩu', 'giá dầu', 'đầu tư công', 'fdi', 'nâng hạng',
  // Thị trường
  'chứng khoán', 'vn-index', 'cổ phiếu', 'khối ngoại', 'vốn ngoại', 'dòng vốn', 'thanh khoản', 'giải chấp', 'margin',
  'nhịp đập thị trường', 'vietstock daily', 'hose', 'hnx', 'upcom', 'niêm yết', 'lên sàn', 'ipo', 'etf',
  // Doanh nghiệp và ngành
  'lợi nhuận', 'lãi trước thuế', 'lãi sau thuế', 'báo lãi', 'ước lãi', 'thua lỗ', 'doanh thu', 'cổ tức',
  'thâu tóm', 'sáp nhập', 'khởi tố', 'ngành ngân hàng', 'ngành thép', 'giá thép', 'bất động sản', 'khu công nghiệp',
];

// Ranh giới từ theo chữ cái Unicode, để "fed" không khớp trong từ khác
const KEY = new RegExp(`(?<![\\p{L}\\p{N}])(?:${KEY_TERMS.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
/** Chữ viết hoa trùng mã cổ phiếu nhưng thường mang nghĩa khác */
const NOT_TICKERS = new Set(['USD', 'CEO', 'GDP', 'CPI', 'FED', 'FDI', 'HCM', 'THE', 'VND', 'EVN']);
const listed = symbols as Record<string, string>;

export const isKeyNews = (title: string) => {
  const t = title.normalize('NFC');
  if (KEY.test(t)) return true;
  // Tiêu đề nhắc thẳng một mã đang niêm yết, ví dụ "DXG tính rót thêm vốn"
  return (t.match(/(?<![\p{L}\p{N}.-])[A-Z][A-Z0-9]{2}(?![\p{L}\p{N}-])/gu) ?? []).some((w) => !NOT_TICKERS.has(w) && Object.hasOwn(listed, w));
};
