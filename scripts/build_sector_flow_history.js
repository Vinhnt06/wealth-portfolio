const fs = require('fs');
const path = require('path');

const SECTORS = {
  bds: ['VHM', 'NVL', 'PDR', 'DIG', 'DXG', 'CEO', 'KDH', 'NLG', 'TCH', 'KBC', 'IDC', 'SZC', 'BCM', 'HDG', 'NTL'],
  nh: ['VCB', 'BID', 'CTG', 'TCB', 'MBB', 'ACB', 'VPB', 'HDB', 'STB', 'LPB', 'SHB', 'TPB', 'VIB', 'MSB', 'OCB', 'SSB', 'EIB', 'NAB', 'ABB', 'BVB'],
  ck: ['SSI', 'VND', 'VCI', 'HCM', 'SHS', 'MBS', 'FTS', 'BSI', 'CTS', 'VIX', 'AGR', 'ORS', 'TVS', 'PHS'],
  thep: ['HPG', 'HSG', 'NKG', 'VGS', 'TLH', 'SMC', 'TVN'],
  thuc_pham: ['VNM', 'MSN', 'SAB', 'DBC', 'HAG', 'BAF', 'VHC', 'ANV', 'PAN'],
  cong_nghiep: ['VCG', 'HHV', 'CII', 'CTD', 'FCN', 'LCG', 'GEX', 'GMD', 'HAH'],
  ban_le: ['MWG', 'FRT', 'DGW', 'PET', 'PNJ'],
  dau_khi: ['GAS', 'PLX', 'BSR', 'PVD', 'PVS', 'PVT'],
  cntt: ['FPT', 'CMG', 'ELC', 'CTR'],
  hoa_chat: ['DGC', 'DCM', 'DPM', 'GVR', 'CSV', 'LAS', 'BFC'],
  vin: ['VIC', 'VHM', 'VRE'],
};

async function fetchCandles(symbol, isIndex = false, fromSec, nowSec) {
  const type = isIndex ? 'index' : 'stock';
  const url = `https://services.entrade.com.vn/chart-api/v2/ohlcs/${type}?from=${fromSec}&to=${nowSec}&symbol=${encodeURIComponent(symbol)}&resolution=1D`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) return null;
    const d = await res.json();
    if (!d || !d.t || !Array.isArray(d.t)) return null;
    return d;
  } catch (e) {
    return null;
  }
}

/**
 * Giá trị khớp lệnh thật của cả sàn theo ngày (tỷ đồng) từ chỉ số HOSE và HNX của Vietcap.
 * accumulatedValue tính bằng triệu đồng, nhưng các phiên trước 12/08/2025 Vietcap trả theo đồng
 * (lớn gấp 1.000.000 lần). Phân biệt bằng độ lớn: trên `maxMillion` thì chắc chắn là đồng.
 * UPCOM chưa lấy được nên tổng là HOSE + HNX.
 */
async function fetchExchangeValues(vciSymbol, count, maxMillion) {
  // Vietcap lúc trả lời lúc không khi gọi từ máy chủ GitHub, nên thử lại vài lần
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch('https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Referer: 'https://trading.vietcap.com.vn/', 'User-Agent': 'Mozilla/5.0' },
        body: JSON.stringify({ timeFrame: 'ONE_DAY', symbols: [vciSymbol], to: Math.floor(Date.now() / 1000) + 86400, countBack: count }),
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const data = await res.json();
        const item = Array.isArray(data) ? data[0] : null;
        if (item && Array.isArray(item.t) && Array.isArray(item.accumulatedValue)) {
          const out = new Map();
          item.t.forEach((ts, i) => {
            const raw = Number(item.accumulatedValue[i]);
            // triệu đồng → tỷ: /1e3; đồng → tỷ: /1e9
            const value = raw > maxMillion ? raw / 1e9 : raw / 1e3;
            if (value > 0) out.set(new Date(Number(ts) * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), value);
          });
          if (out.size > 0) return out;
        }
      }
      console.log(`${vciSymbol}: lần ${attempt} chưa có dữ liệu (HTTP ${res.status})`);
    } catch (e) {
      console.log(`${vciSymbol}: lần ${attempt} lỗi ${e && e.message ? e.message : e}`);
    }
    await new Promise(r => setTimeout(r, attempt * 3000));
  }
  return null;
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  console.log('Fetching historical daily sessions from Entrade...');
  const nowSec = Math.floor(Date.now() / 1000);
  const fromSec = nowSec - 730 * 86400; // last 2 years (~500 trading sessions)

  // 1. Fetch VNINDEX
  const vnData = await fetchCandles('VNINDEX', true, fromSec, nowSec);
  if (!vnData || !vnData.t) {
    console.error('Failed to fetch VNINDEX');
    process.exit(1);
  }

  const sessionTimestamps = vnData.t;
  const sessionsCount = sessionTimestamps.length;
  console.log(`Found ${sessionsCount} trading sessions.`);

  // Tổng giá trị khớp lệnh thật của thị trường (mẫu số hiển thị), không ước lượng
  const [hoseValues, hnxValues] = await Promise.all([
    fetchExchangeValues('VNINDEX', sessionsCount + 20, 2e8),
    fetchExchangeValues('HNXIndex', sessionsCount + 20, 1e7),
  ]);
  if (!hoseValues || hoseValues.size === 0) {
    // Giữ nguyên file lịch sử cũ và thoát êm để các bước sau của workflow (quét Minervini, ghi tín hiệu) vẫn chạy.
    // Không ghi số ước lượng thay thế; lần chạy sau sẽ dựng lại toàn bộ.
    console.log('::warning::Không lấy được giá trị khớp lệnh VN-Index từ Vietcap sau nhiều lần thử, giữ nguyên lịch sử dòng tiền ngành cũ.');
    process.exit(0);
  }

  // 2. Fetch all sector tickers
  const allSymbols = new Set();
  for (const list of Object.values(SECTORS)) {
    list.forEach(s => allSymbols.add(s));
  }

  const symbolList = Array.from(allSymbols);
  console.log(`Fetching candles for ${symbolList.length} sector tickers...`);

  const candleMap = {};
  const dateIndexMap = {};
  const toVnDateStr = ts => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

  for (let i = 0; i < symbolList.length; i += 12) {
    const batch = symbolList.slice(i, i + 12);
    const results = await Promise.all(batch.map(sym => fetchCandles(sym, false, fromSec, nowSec)));
    batch.forEach((sym, idx) => {
      if (results[idx] && Array.isArray(results[idx].t)) {
        candleMap[sym] = results[idx];
        const map = new Map();
        results[idx].t.forEach((ts, barIdx) => {
          map.set(toVnDateStr(ts), barIdx);
        });
        dateIndexMap[sym] = map;
      }
    });
    await sleep(150);
  }

  // Retry any symbols that failed in the initial batch
  const missingSymbols = symbolList.filter(sym => !candleMap[sym]);
  if (missingSymbols.length > 0) {
    console.log(`Retrying ${missingSymbols.length} missing symbols...`);
    for (const sym of missingSymbols) {
      const res = await fetchCandles(sym, false, fromSec, nowSec);
      if (res && Array.isArray(res.t)) {
        candleMap[sym] = res;
        const map = new Map();
        res.t.forEach((ts, barIdx) => {
          map.set(toVnDateStr(ts), barIdx);
        });
        dateIndexMap[sym] = map;
      }
      await sleep(100);
    }
  }

  // 3. Aggregate each session
  const history = [];

  for (let sIdx = 0; sIdx < sessionsCount; sIdx++) {
    const timestamp = sessionTimestamps[sIdx];
    const dateStr = toVnDateStr(timestamp); // YYYY-MM-DD
    const displayDate = dateStr.slice(2); // YY-MM-DD

    // Sector values for this session
    const sectorStats = {};
    for (const secKey of Object.keys(SECTORS)) {
      sectorStats[secKey] = { total: 0, buy: 0, sell: 0 };
    }

    for (const [secKey, syms] of Object.entries(SECTORS)) {
      for (const sym of syms) {
        const cData = candleMap[sym];
        const idxMap = dateIndexMap[sym];
        if (!cData || !idxMap) continue;
        const matchIdx = idxMap.get(dateStr);
        if (matchIdx !== undefined) {
          const closeP = cData.c[matchIdx];
          const openP = cData.o[matchIdx] || closeP || 1;
          const vol = cData.v[matchIdx] || 0;
          const valBillion = (closeP * vol) / 1e6; // in Billion VND

          sectorStats[secKey].total += valBillion;

        }
      }
    }

    // Tổng các mã theo dõi (không cộng Vin vì là tập con của BĐS) và tổng thị trường thật
    let pillarTotal = 0;
    for (const [secKey, stats] of Object.entries(sectorStats)) {
      if (secKey !== 'vin') pillarTotal += stats.total;
    }
    const hose = hoseValues.get(dateStr);
    if (!hose) continue; // phiên không có số liệu thị trường thật thì bỏ, không bịa
    const totalMarket = hose + (hnxValues?.get(dateStr) ?? 0);

    const round2 = v => Number(v.toFixed(2));

    const sessionObj = {
      date: dateStr,
      displayDate,
      totalMarket: round2(totalMarket),
      pillarTotal: round2(pillarTotal),
    };

    for (const [secKey, stats] of Object.entries(sectorStats)) {
      const ratio = round2((stats.total / (pillarTotal || 1)) * 100);
      sessionObj[secKey] = {
        total: round2(stats.total),
        buy: 0,
        sell: 0,
        ratioPct: ratio,
        // Cờ đỉnh / trũng tính lúc đọc, theo phân vị lịch sử của chính ngành (xem sectorFlowStats)
        isClimax: false,
        isTrough: false,
      };
    }

    history.push(sessionObj);
  }

  // Sort descending by date (most recent session first)
  history.sort((a, b) => b.date.localeCompare(a.date));

  const outDir = path.join(__dirname, '../frontend/src/features/market/data');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'sector_flow_history.json');
  fs.writeFileSync(outFile, JSON.stringify(history, null, 2), 'utf-8');
  console.log(`Successfully generated ${history.length} sessions at ${outFile}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
