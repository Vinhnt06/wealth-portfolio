/**
 * Dựng lại toàn bộ frontend/src/features/market/data/rsHistory.json (chạy tay khi đổi luật rổ hoặc công thức RS).
 * Hằng ngày scripts/cron_scan_minervini.js tự thêm dòng của phiên mới.
 *
 * Mỗi ngày chỉ xét mã đủ thanh khoản và vốn hoá TẠI NGÀY ĐÓ, không nhìn trước.
 * Hạn chế: danh sách mã và số CP là của hiện nay, nên thiếu các mã đã huỷ niêm yết.
 *
 *   node scripts/build_rs_history.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rawRsAt, thresholds, writeRsHistory } from './lib/rsHistory.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'frontend/src/features/market/data');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));
const RULES = readJson('screenerUniverseRules.json');
const SHARES = readJson('outstandingSharesM.json').shares;
const START_DAY = '2015-01-01';
const FROM = Math.floor(Date.parse('2013-06-01T00:00:00Z') / 1000);
const MIN_BARS = 50;

const symbols = [...new Set(readJson('stockDatabase.json').map((s) => String(s.symbol || '').toUpperCase()))].filter((s) => /^[A-Z0-9]{3}$/.test(s));
const now = Math.floor(Date.now() / 1000);
const byDay = new Map();
let loaded = 0;
let failed = 0;

async function load(sym) {
  const url = `https://services.entrade.com.vn/chart-api/v2/ohlcs/stock?from=${FROM}&to=${now}&symbol=${sym}&resolution=1D`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r.json();
    } catch {
      // thử lại
    }
    await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
  }
  failed++;
  return null;
}

function collect(sym, d) {
  if (!Array.isArray(d?.c) || d.c.length < MIN_BARS) return;
  loaded++;
  const sharesM = SHARES[sym] || 15;
  let sum20 = 0;
  for (let i = 0; i < d.c.length; i++) {
    sum20 += d.v[i] || 0;
    if (i >= 20) sum20 -= d.v[i - 20] || 0;
    if (i < MIN_BARS - 1 || !(d.c[i] > 0)) continue;
    if (sum20 / 20 < RULES.minAvgVol20 || sharesM * d.c[i] < RULES.minMktCapB) continue;
    const day = new Date((d.t[i] + 7 * 3600) * 1000).toISOString().slice(0, 10);
    if (day < START_DAY) continue;
    const vol10 = d.v.slice(i - 9, i + 1).map((v) => v || 0).sort((a, b) => a - b);
    if (vol10[0] <= 0 || vol10[5] < RULES.minMedianVol10) continue;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(rawRsAt(d.c, i));
  }
}

let next = 0;
await Promise.all(
  Array.from({ length: 16 }, async () => {
    while (next < symbols.length) {
      const sym = symbols[next++];
      collect(sym, await load(sym));
      if (next % 200 === 0) console.log(`${next}/${symbols.length} mã`);
    }
  })
);
if (failed > symbols.length * 0.05) throw new Error(`Nguồn lỗi ${failed}/${symbols.length} mã, không ghi file`);

const days = {};
for (const [day, scores] of byDay) {
  const row = thresholds(scores);
  if (row) days[day] = row;
}
const keys = Object.keys(days).sort();
writeRsHistory(path.join(dataDir, 'rsHistory.json'), days);
console.log(`Xong: ${loaded} mã có nến, ${failed} lỗi, ${keys.length} ngày (${keys[0]} → ${keys.at(-1)}), rổ ngày cuối ${byDay.get(keys.at(-1)).length} mã`);
