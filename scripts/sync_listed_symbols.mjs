#!/usr/bin/env node
/**
 * Tự thêm mã mới niêm yết (IPO, chuyển sàn) vào dữ liệu tĩnh của app, không cần chạy tay.
 *
 *   node scripts/sync_listed_symbols.mjs            ghi file nếu có mã mới
 *   node scripts/sync_listed_symbols.mjs --dry-run  chỉ in kết quả
 *
 * Danh sách mã đang niêm yết lấy từ Vietcap (cùng nguồn với bản quét Minervini). Mã nào chưa có thì:
 *   - thêm vào stockDatabase.json: ô tìm kiếm mã và nhật ký giao dịch đọc file này
 *   - thêm ngành vào sectorFullMapping.json: bảng dòng tiền theo nhóm, nhóm đạt chuẩn Minervini đọc file này
 *
 * Ngành lấy theo phân ngành ICB của VNDIRECT, quy về 20 ngành của app bằng cách so với các mã đã có ngành
 * (chỉ nhận khi nhóm ICB đó đủ mã và gần như đồng thuận). Nhóm ICB lẫn lộn thì để "Khác" và in ra để biết,
 * không đoán. Ngành đã có trong file không bao giờ bị ghi đè.
 *
 * Nguồn lỗi hoặc trả thiếu thì không đụng vào file nào.
 */
import fs from 'node:fs';
import path from 'node:path';

const DATA = 'frontend/src/features/market/data';
const DB_FILE = path.join(DATA, 'stockDatabase.json');
const MAP_FILE = path.join(DATA, 'sectorFullMapping.json');
const DRY = process.argv.includes('--dry-run');

const MIN_LISTED = 1000;
/** Nhóm ICB cấp 4: cần ít nhất ngần này mã đã có ngành, và tỷ lệ đồng thuận tối thiểu */
const L4_MIN_MEMBERS = 3;
const L4_MIN_AGREE = 0.8;
/** Không đủ ở cấp 4 thì xét cấp 3, đòi chặt hơn */
const L3_MIN_MEMBERS = 8;
const L3_MIN_AGREE = 0.95;
const UNKNOWN_SECTOR = 'Khác';

const HEADERS = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' };

async function getJson(url, headers = HEADERS) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/** Cùng bộ lọc với bản quét Minervini và utils/marketSymbols.ts; mã HNX tính là HOSE từ 28/12/2026 */
async function fetchListed() {
  const rows = await getJson('https://trading.vietcap.com.vn/api/price/symbols/getAll', {
    ...HEADERS,
    Origin: 'https://trading.vietcap.com.vn',
    Referer: 'https://trading.vietcap.com.vn/',
  });
  const list = rows
    .filter((r) => r.type === 'STOCK' && ['HSX', 'HNX', 'UPCOM'].includes(r.board) && /^[A-Z0-9]{3}$/.test(r.symbol || ''))
    .map((r) => ({
      symbol: r.symbol,
      name: String(r.organName || r.organShortName || r.symbol).trim(),
      exchange: r.board === 'UPCOM' ? 'UPCOM' : 'HOSE',
    }));
  if (list.length < MIN_LISTED) throw new Error(`Vietcap chỉ trả ${list.length} mã, bỏ qua để không ghi dữ liệu thiếu`);
  return list;
}

/** Mã → nhóm ICB cấp 4 và cấp 3 (VNDIRECT); lỗi thì trả rỗng, mã mới vẫn được thêm với ngành "Khác" */
async function fetchIndustryOf() {
  try {
    const rows = (await getJson('https://api-finfo.vndirect.com.vn/v4/industry_classification?size=500')).data || [];
    const byCode = new Map(rows.map((r) => [r.industryCode, r]));
    const level3Of = (code) => {
      let r = byCode.get(code);
      while (r && r.industryLevel !== '3') r = r.higherLevelCode && r.higherLevelCode !== r.industryCode ? byCode.get(r.higherLevelCode) : null;
      return r?.industryCode ?? null;
    };
    const out = new Map();
    for (const r of rows) {
      if (r.industryLevel !== '4') continue;
      for (const s of String(r.codeList || '').split(',')) {
        const sym = s.trim();
        if (sym) out.set(sym, { l4: r.industryCode, l3: level3Of(r.industryCode), name: String(r.vietnameseName || '').trim() });
      }
    }
    return out;
  } catch (e) {
    console.warn(`⚠️  Không lấy được phân ngành từ VNDIRECT (${e.message}), mã mới tạm để "${UNKNOWN_SECTOR}"`);
    return new Map();
  }
}

/** Bỏ phiếu: mỗi nhóm ICB → ngành của app đa số các mã đã có ngành trong nhóm đó */
function buildVotes(sectorOf, industryOf, key) {
  const votes = new Map();
  for (const [sym, sec] of Object.entries(sectorOf)) {
    const ind = industryOf.get(sym);
    const k = ind?.[key];
    if (!k || !sec || sec === UNKNOWN_SECTOR) continue;
    const m = votes.get(k) ?? new Map();
    m.set(sec, (m.get(sec) ?? 0) + 1);
    votes.set(k, m);
  }
  return votes;
}

function pick(votes, k, minMembers, minAgree) {
  const m = votes.get(k);
  if (!m) return null;
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  const [sector, n] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
  return total >= minMembers && n / total >= minAgree ? sector : null;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n', 'utf8');

const [listed, industryOf] = await Promise.all([fetchListed(), fetchIndustryOf()]);
const db = readJson(DB_FILE);
const sectorOf = readJson(MAP_FILE);
const dbOf = new Map(db.map((s) => [s.symbol.toUpperCase(), s]));
/** 20 ngành chuẩn của app = các giá trị đang có trong bản đồ ngành; nhãn khác trong stockDatabase (vd "Thương mại & Dịch vụ") chỉ là nhãn tạm */
const validSectors = new Set(Object.values(sectorOf).filter((s) => s !== UNKNOWN_SECTOR));

const votes4 = buildVotes(sectorOf, industryOf, 'l4');
const votes3 = buildVotes(sectorOf, industryOf, 'l3');
function sectorFor(sym) {
  const ind = industryOf.get(sym);
  if (!ind) return null;
  return pick(votes4, ind.l4, L4_MIN_MEMBERS, L4_MIN_AGREE) ?? pick(votes3, ind.l3, L3_MIN_MEMBERS, L3_MIN_AGREE);
}

const addedDb = [];
const addedSector = [];
const relabeled = [];
const unresolved = [];
for (const s of listed) {
  const entry = dbOf.get(s.symbol);
  if (!sectorOf[s.symbol]) {
    // Ngành hợp lệ đã có trong stockDatabase thì giữ; không thì suy theo ICB
    const sec = entry && validSectors.has(entry.sector) ? entry.sector : sectorFor(s.symbol);
    if (sec) {
      sectorOf[s.symbol] = sec;
      addedSector.push(`${s.symbol}=${sec}`);
    } else {
      unresolved.push(`${s.symbol}${industryOf.get(s.symbol) ? ` (${industryOf.get(s.symbol).name})` : ''}`);
    }
  }
  if (!entry) {
    const row = { symbol: s.symbol, name: s.name, exchange: s.exchange, sector: sectorOf[s.symbol] || UNKNOWN_SECTOR };
    db.push(row);
    dbOf.set(s.symbol, row);
    addedDb.push(s.symbol);
  } else if (sectorOf[s.symbol] && !validSectors.has(entry.sector)) {
    // Thay nhãn tạm bằng ngành thật để ô tìm kiếm và bản quét thống nhất
    entry.sector = sectorOf[s.symbol];
    relabeled.push(s.symbol);
  }
}

console.log(`Đang niêm yết: ${listed.length} mã | mã mới vào stockDatabase: ${addedDb.length} | thêm ngành: ${addedSector.length} | thay nhãn tạm: ${relabeled.length}`);
if (addedDb.length) console.log('  Mã mới:', addedDb.join(' '));
if (addedSector.length) console.log('  Ngành mới:', addedSector.join(', '));
if (unresolved.length) console.log(`  Chưa xác định được ngành (${unresolved.length} mã, giữ nhãn cũ):`, unresolved.join(', '));

if (!addedDb.length && !addedSector.length && !relabeled.length) {
  console.log('✅ Không có mã mới, không ghi gì.');
} else if (DRY) {
  console.log('(dry-run: chưa ghi file)');
} else {
  if (addedDb.length || relabeled.length) writeJson(DB_FILE, db);
  if (addedSector.length) writeJson(MAP_FILE, sectorOf);
  console.log('💾 Đã cập nhật dữ liệu mã niêm yết.');
}
