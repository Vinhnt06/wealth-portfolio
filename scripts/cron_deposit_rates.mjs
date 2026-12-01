/**
 * Ghi mốc lãi suất huy động từng ngân hàng vào frontend/src/features/market/data/depositRates.json và
 * ghi lại các thay đổi so với lần trước. Chạy trong workflow cron-macro. Cần Node 22.18 trở lên (đọc thẳng .ts).
 * Chỉ ghi tệp khi có thay đổi, để không tạo commit vô ích.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applySnapshot, fetchDepositTable, summarizeChanges } from '../frontend/src/features/market/utils/depositChanges.ts';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../frontend/src/features/market/data/depositRates.json');

const table = await fetchDepositTable();
if (!table) {
  console.log('Không lấy được bảng lãi suất CafeF đáng tin (lỗi hoặc lệch Vietcombank). Giữ nguyên mốc cũ.');
  process.exit(0);
}

const now = new Date().toISOString();
const history = fs.existsSync(file)
  ? JSON.parse(fs.readFileSync(file, 'utf8'))
  : { source: 'CafeF (đối chiếu Vietcombank), lãi tại quầy', startedAt: now, recordedAt: now, current: {}, events: [] };

const result = applySnapshot(history, table, now);
if (!result.dirty) {
  console.log(`Lãi suất không đổi (${Object.keys(table).length} ngân hàng).`);
  process.exit(0);
}
fs.writeFileSync(file, `${JSON.stringify(result.history, null, 2)}\n`);
console.log(result.changes.length ? `${summarizeChanges(result.changes)}: ${result.changes.length} mức thay đổi.` : `Đã ghi mốc ${Object.keys(table).length} ngân hàng.`);
for (const c of result.changes) console.log(`  ${c.bank} ${c.term}: ${c.from}% → ${c.to}%`);
