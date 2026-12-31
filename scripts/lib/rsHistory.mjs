/**
 * Phân phối RS thô của rổ đủ chuẩn theo từng ngày, để chế độ tua lại chấm RS Rating đúng tại ngày đang xem.
 * Mỗi ngày chỉ lưu ngưỡng RS thô (×1000) ứng với các mốc RS trong RS_NODES, đủ để nội suy ra RS 1–99.
 * Cùng công thức và cùng rổ với scripts/cron_scan_minervini.js.
 */
import fs from 'node:fs';

/** Mốc RS được lưu; 70 là ngưỡng của tiêu chí 8 nên phải có mặt chính xác */
export const RS_NODES = [1, 5, 10, 20, 30, 40, 50, 60, 65, 70, 75, 80, 85, 90, 95, 99];
/** Dưới mức này thì phân vị không có ý nghĩa */
export const MIN_NAMES = 50;

/** RS thô tại phiên i (cùng cách lùi khi thiếu lịch sử với bản quét) */
export function rawRsAt(c, i) {
  const roc = (n) => {
    const past = c[Math.max(0, i - n)];
    return past > 0 ? (c[i] - past) / past : 0;
  };
  const len = i + 1;
  const q1 = roc(63);
  const q2 = len > 126 ? roc(126) : q1;
  const q3 = len > 189 ? roc(189) : q2;
  const q4 = len > 220 ? roc(Math.min(252, len - 1)) : q3;
  return 0.4 * q1 + 0.2 * q2 + 0.2 * q3 + 0.2 * q4;
}

/** Ngưỡng RS thô (×1000) tại từng mốc RS_NODES; null nếu quá ít mã */
export function thresholds(scores) {
  if (scores.length < MIN_NAMES) return null;
  const desc = [...scores].sort((a, b) => b - a);
  return RS_NODES.map((rs) => {
    // RS = 99 − (hạng − 1)/(tổng − 1) × 98, giải ngược ra hạng
    const pos = ((99 - rs) / 98) * (desc.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(desc.length - 1, lo + 1);
    return Math.round((desc[lo] + (desc[hi] - desc[lo]) * (pos - lo)) * 1000);
  });
}

/** Ghi đè hoặc thêm một ngày vào file lịch sử, giữ thứ tự ngày. Trả về false nếu không đủ mã. */
export function upsertDay(file, day, scores) {
  const row = thresholds(scores);
  if (!row || !fs.existsSync(file)) return false;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.days[day] = row;
  writeRsHistory(file, data.days);
  return true;
}

export function writeRsHistory(file, days) {
  const lines = Object.keys(days).sort().map((d) => `"${d}":${JSON.stringify(days[d])}`);
  // Mỗi ngày một dòng để git chỉ thấy đúng dòng mới
  fs.writeFileSync(file, `{"nodes":${JSON.stringify(RS_NODES)},"days":{\n${lines.join(',\n')}\n}}\n`, 'utf8');
}
