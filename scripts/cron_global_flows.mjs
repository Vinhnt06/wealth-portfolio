/**
 * Cron: chụp dòng tiền ròng ETF niêm yết tại Mỹ theo loại tài sản/ngành mỗi ngày,
 * nối vào frontend/src/features/market/data/globalFlowsHistory.json (giữ 400 ngày gần nhất).
 * Logic phân nhóm dùng chung với app: frontend/src/features/market/utils/globalFlows.ts.
 * Chạy (Node 24 trở lên): node scripts/cron_global_flows.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendSnapshot, fetchGlobalFlows, snapshotOf } from '../frontend/src/features/market/utils/globalFlows.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(here, '../frontend/src/features/market/data/globalFlowsHistory.json');

const result = await fetchGlobalFlows();
const snap = snapshotOf(result);
const history = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).history ?? [] : [];
const next = appendSnapshot(history, snap);
// Mỗi ngày một dòng để diff gọn
const body = next.map((h) => '    ' + JSON.stringify(h)).join(',\n');
fs.writeFileSync(file, `{\n  "source": "TradingView scanner, fund_flows của ETF niêm yết tại Mỹ (triệu USD, đã bỏ quỹ mới/chuyển đổi)",\n  "history": [\n${body}\n  ]\n}\n`);
console.log(`Đã ghi ${snap.date}: ${result.funds} quỹ, ${next.length} ngày trong lịch sử`);
