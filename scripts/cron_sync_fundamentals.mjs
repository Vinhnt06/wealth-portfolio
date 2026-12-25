#!/usr/bin/env node
/**
 * Đồng bộ số liệu báo cáo tài chính rút gọn của mọi mã đang niêm yết vào
 * frontend/src/features/market/data/fundamentalsUniverse.json (mặt bằng ngành và xếp hạng của tab Phân tích cơ bản).
 *
 *   node scripts/cron_sync_fundamentals.mjs            ghi file nếu có báo cáo mới
 *   node scripts/cron_sync_fundamentals.mjs --dry-run  chỉ in thống kê
 *
 * Khoảng 40 yêu cầu tới VNDIRECT, giãn nhịp, mất chừng một phút.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const OUT = 'frontend/src/features/market/data/fundamentalsUniverse.json';
const GAP_MS = 400;
/** Ít hơn mức này là nguồn trả thiếu: giữ file cũ */
const MIN_COMPANIES = 1200;

const ts = createRequire(import.meta.url)(path.resolve('frontend/node_modules/typescript'));
async function loadModule(entry, names) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yf-fa-'));
  try {
    for (const n of names) {
      const src = fs.readFileSync(`frontend/src/features/market/fundamentals/${n}.ts`, 'utf8');
      const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
      fs.writeFileSync(path.join(tmp, `${n}.mjs`), js.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'"));
    }
    return await import(pathToFileURL(path.join(tmp, `${entry}.mjs`)).href);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { fetchMarket, vndirect } = await loadModule('source', ['source', 'statements', 'industries']);

let calls = 0;
let rowsRead = 0;
async function get(url) {
  for (let attempt = 1; ; attempt++) {
    await sleep(GAP_MS);
    try {
      calls++;
      const rows = await vndirect(url, 45_000);
      rowsRead += rows.length;
      return rows;
    } catch (e) {
      if (attempt >= 4) throw e;
      console.warn(`Thử lại lần ${attempt}: ${e.message}`);
      await sleep(3000 * attempt);
    }
  }
}

const started = Date.now();
const { companies, industries } = await fetchMarket(get);
const latest = {};
for (const c of companies) latest[c.p] = (latest[c.p] ?? 0) + 1;
console.log(`${companies.length} doanh nghiệp, ${calls} yêu cầu, ${rowsRead} dòng, ${Math.round((Date.now() - started) / 1000)} giây`);
console.log('Kỳ gần nhất:', Object.entries(latest).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}: ${v}`).join(', '));

if (companies.length < MIN_COMPANIES) {
  console.error(`Chỉ có ${companies.length} doanh nghiệp, dưới mức ${MIN_COMPANIES}: giữ nguyên file cũ.`);
  process.exit(1);
}
if (process.argv.includes('--dry-run')) process.exit(0);

// Mỗi doanh nghiệp một dòng để lịch sử git chỉ hiện các mã có báo cáo mới
const body = companies.map((c) => JSON.stringify(c)).join(',\n');
const tree = JSON.stringify(industries);
const previous = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
if (previous.includes(`"industries":${tree},"companies":[\n${body}\n]`)) {
  console.log('Không có báo cáo mới.');
} else {
  const updated = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  fs.writeFileSync(OUT, `{"updated":"${updated}","industries":${tree},"companies":[\n${body}\n]}\n`);
  console.log(`Đã ghi ${OUT} (${Math.round(fs.statSync(OUT).size / 1024)} KB)`);
}
