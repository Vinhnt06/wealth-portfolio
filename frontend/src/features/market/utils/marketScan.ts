/**
 * Quét toàn thị trường cho bộ lọc Minervini và giữ bản quét luôn mới (chỉ dùng phía server).
 *
 * Lịch GitHub Actions thường trễ nhiều giờ, nên app tự quét lại khi có người mở bộ lọc mà bản đang có
 * cũ hơn mốc phiên gần nhất (11:35 hoặc 15:10 giờ VN, thứ 2–6) hoặc được tạo theo bộ luật cũ.
 * Bản quét tự tạo chỉ nằm trong bộ nhớ và /tmp của máy chủ; file trong repo do cron GitHub ghi.
 * Quét thiếu dữ liệu (nguồn lỗi) thì bỏ, giữ bản cũ — không bao giờ thay bản tốt bằng bản cụt.
 */
import fs from 'fs';
import path from 'path';
import sectorFullMapping from '../data/sectorFullMapping.json';
import financialsData from '../data/financialsDatabase.json';
import universeRules from '../data/screenerUniverseRules.json';
import { analyzeRawStockCandles, assignCrossSectionalRsAndEvaluate, isLastBarInProgress } from './minerviniEvaluator';
import { getMarketSymbols } from './marketSymbols';
import { fetchVietcapListedSharesM } from './vietcapListedShares';
import type { SectorReturnRow } from './sectorStrength';
import type { MinerviniScreenerItem } from '../types/minervini.types';

export interface ScanPayload {
  success: boolean;
  scannedAt: number;
  scannedAtText: string;
  session: string;
  sessionLabel: string;
  /** Phiên bản luật rổ (screenerUniverseRules.json) dùng khi quét */
  rulesVersion?: number;
  /** Ngày nến mới nhất trong bản quét (YYYY-MM-DD, giờ VN) */
  dataDate?: string;
  totalScanned: number;
  stage2Count: number;
  nearStage2Count: number;
  leadersCount: number;
  source: string;
  vnindexRet3M?: number | null;
  sectorUniverse?: SectorReturnRow[];
  data: MinerviniScreenerItem[];
}

const TMP_FILE = '/tmp/lastMinerviniScan.json';
const MEMORY_KEY = '__YOURFIN_MINERVINI_SCAN__';
const MAX_FAILED_RATIO = 0.05;
const MIN_SHARES_RATIO = 0.8;
const MIN_RESULTS = 50;
/** Tỷ lệ tối thiểu mã có đủ nến và còn giao dịch (bình thường khoảng 85%); thấp hơn là nguồn trả thiếu */
const MIN_USABLE_RATIO = 0.7;
const RETRY_AFTER_FAIL_MS = 5 * 60_000;
const RETRY_NO_TODAY_BAR_MS = 30 * 60_000;
const VN_OFFSET_MS = 7 * 3600_000;
/** Mốc cần có bản quét mới (phút trong ngày, giờ VN), xếp từ muộn đến sớm */
const CHECKPOINTS_MIN = [15 * 60 + 10, 11 * 60 + 35];

const vnDay = (ms: number) => new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 10);

export function getScanFilePath() {
  const possiblePaths = [
    path.resolve(process.cwd(), 'src/features/market/data/lastMinerviniScan.json'),
    path.resolve(process.cwd(), 'frontend/src/features/market/data/lastMinerviniScan.json'),
  ];
  return possiblePaths.find((p) => fs.existsSync(p)) ?? possiblePaths[0];
}

/** Cache theo thời điểm sửa file: không parse lại mỗi request, và cùng một bản trả về cùng một object */
const fileCache = new Map<string, { mtimeMs: number; scan: ScanPayload | null }>();

function readScanFile(file: string): ScanPayload | null {
  try {
    const { mtimeMs } = fs.statSync(file);
    const hit = fileCache.get(file);
    if (hit?.mtimeMs === mtimeMs) return hit.scan;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const scan: ScanPayload | null = Array.isArray(parsed.data) && parsed.data.length > 0 ? parsed : null;
    fileCache.set(file, { mtimeMs, scan });
    return scan;
  } catch {
    return null;
  }
}

export function getMemoryScan(): ScanPayload | null {
  const mem = (globalThis as Record<string, unknown>)[MEMORY_KEY] as ScanPayload | undefined;
  return mem && Array.isArray(mem.data) && mem.data.length > 0 ? mem : null;
}

/** Bản quét mới nhất trong ba nơi: bộ nhớ, /tmp, file đi kèm bản triển khai. Bản đúng luật hiện hành được ưu tiên. */
export function loadLatestScan(): ScanPayload | null {
  const candidates = [getMemoryScan(), readScanFile(TMP_FILE), readScanFile(getScanFilePath())].filter(
    (p): p is ScanPayload => p !== null
  );
  const current = (p: ScanPayload) => (p.rulesVersion === universeRules.version ? 1 : 0);
  candidates.sort((a, b) => current(b) - current(a) || (b.scannedAt || 0) - (a.scannedAt || 0));
  return candidates[0] ?? null;
}

export function publishScan(payload: ScanPayload) {
  (globalThis as Record<string, unknown>)[MEMORY_KEY] = payload;
  try {
    fs.writeFileSync(TMP_FILE, JSON.stringify(payload), 'utf8');
  } catch {
    // vẫn còn bản trong bộ nhớ
  }
}

/** Mốc phiên gần nhất đã qua (mili giây). Ngày lễ vẫn tính, chỉ tốn thêm một lần quét. */
export function latestCheckpoint(nowMs: number): number {
  const todayStart = Date.parse(`${vnDay(nowMs)}T00:00:00+07:00`);
  for (let back = 0; back < 8; back++) {
    const dayStart = todayStart - back * 86_400_000;
    const weekday = new Date(dayStart + VN_OFFSET_MS).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (const minutes of CHECKPOINTS_MIN) {
      const t = dayStart + minutes * 60_000;
      if (t <= nowMs) return t;
    }
  }
  return 0;
}

export function isScanStale(scan: ScanPayload | null, nowMs = Date.now()): boolean {
  if (!scan) return true;
  if (scan.rulesVersion !== universeRules.version) return true;
  const checkpoint = latestCheckpoint(nowMs);
  if ((scan.scannedAt || 0) < checkpoint) return true;
  // Sau đóng cửa mà lúc quét nguồn chưa có nến hôm nay → thử lại sau
  const today = vnDay(nowMs);
  const afterClose = checkpoint === Date.parse(`${today}T15:10:00+07:00`);
  return afterClose && Boolean(scan.dataDate && scan.dataDate < today) && nowMs - scan.scannedAt > RETRY_NO_TODAY_BAR_MS;
}

async function runMarketScan(): Promise<ScanPayload> {
  const listed = await getMarketSymbols();
  const symbols = listed.map((s) => s.symbol);
  const listedSharesM = await fetchVietcapListedSharesM(symbols);
  if (listedSharesM.size < symbols.length * MIN_SHARES_RATIO) {
    throw new Error(`Chỉ lấy được số cổ phiếu niêm yết của ${listedSharesM.size}/${symbols.length} mã`);
  }

  const sectorByFile = sectorFullMapping as Record<string, string>;
  const finMap = (financialsData as { data?: Record<string, { pe?: number; earningsGrowthYoY?: number }> }).data || {};
  const nowSec = Math.floor(Date.now() / 1000);
  // 730 ngày (~500 phiên) để đủ MA200, độ dốc MA200 (222 phiên) và đỉnh/đáy 52 tuần (252 phiên)
  const fromSec = nowSec - 730 * 24 * 3600;
  const activeCutoffSec = nowSec - 45 * 24 * 3600;
  const candleUrl = (kind: 'stock' | 'index', symbol: string) =>
    `https://services.entrade.com.vn/chart-api/v2/ohlcs/${kind}?from=${fromSec}&to=${nowSec}&symbol=${encodeURIComponent(symbol)}&resolution=1D`;
  const request = { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, cache: 'no-store' as const };

  const rawItems: MinerviniScreenerItem[] = [];
  // Lợi suất 3 tháng của mọi mã đủ thanh khoản tối thiểu → sức mạnh ngành (thuận/ngược gió)
  const sectorRows: SectorReturnRow[] = [];
  let failed = 0;
  let usable = 0;
  let lastBarSec = 0;
  const batchSize = 60;
  for (let i = 0; i < listed.length; i += batchSize) {
    await Promise.all(
      listed.slice(i, i + batchSize).map(async (info) => {
        const sym = info.symbol;
        try {
          const res = await fetch(candleUrl('stock', sym), { ...request, signal: AbortSignal.timeout(6000) });
          if (!res.ok) {
            failed++;
            return;
          }
          const d = await res.json();
          if (!d.c || d.c.length < 50) return;
          const last: number = d.t?.[d.c.length - 1] || 0;
          if (last && last < activeCutoffSec) return;
          lastBarSec = Math.max(lastBarSec, last);

          const sector = sectorByFile[sym] || info.sector || 'Khác';
          const item = analyzeRawStockCandles({
            symbol: sym,
            name: info.name,
            sector,
            exchange: info.exchange,
            closes: d.c,
            highs: d.h,
            lows: d.l,
            volumes: d.v,
            pe: finMap[sym]?.pe ?? null,
            epsGrowthYoY: finMap[sym]?.earningsGrowthYoY ?? null,
            listedSharesM: listedSharesM.get(sym) ?? null,
            lastBarInProgress: isLastBarInProgress(last),
          });
          if (!item) return;
          usable++;
          if (d.c.length > 63 && (item.avgVal20B ?? 0) >= universeRules.sectorMinAvgValue20B && sector !== 'Khác') {
            sectorRows.push({ symbol: sym, sector, ret3M: Math.round((d.c[d.c.length - 1] / d.c[d.c.length - 64] - 1) * 10000) / 100 });
          }
          if (item.isVnLiquidStandard) rawItems.push(item);
        } catch {
          failed++;
        }
      })
    );
  }
  if (failed > symbols.length * MAX_FAILED_RATIO) throw new Error(`Không tải được giá của ${failed}/${symbols.length} mã`);
  if (usable < symbols.length * MIN_USABLE_RATIO) throw new Error(`Chỉ ${usable}/${symbols.length} mã có đủ dữ liệu giá`);

  // Chuẩn hoá RS Rating theo phân vị (1–99) trong rổ và chấm 8 tiêu chí
  const results = assignCrossSectionalRsAndEvaluate(rawItems);
  if (results.length < MIN_RESULTS) throw new Error(`Bản quét chỉ có ${results.length} mã`);

  // VN-Index 3 tháng (63 phiên) để so sức mạnh ngành
  let vnindexRet3M: number | null = null;
  try {
    const r = await fetch(candleUrl('index', 'VNINDEX'), { ...request, signal: AbortSignal.timeout(6000) });
    const j = await r.json();
    if (Array.isArray(j.c) && j.c.length > 64) {
      const n = j.c.length;
      vnindexRet3M = Math.round((j.c[n - 1] / j.c[n - 64] - 1) * 10000) / 100;
    }
  } catch {
    // để null: ngành vẫn xếp hạng với nhau, chỉ thiếu mức so với VN-Index
  }

  const now = Date.now();
  const isMorning = new Date(now + VN_OFFSET_MS).getUTCHours() < 13;
  return {
    success: true,
    scannedAt: now,
    scannedAtText: new Date(now).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
    session: isMorning ? 'MORNING' : 'AFTERNOON',
    sessionLabel: isMorning ? 'Phiên Sáng (11:30)' : 'Phiên Chiều (15:00)',
    rulesVersion: universeRules.version,
    dataDate: lastBarSec ? vnDay(lastBarSec * 1000) : undefined,
    totalScanned: results.length,
    stage2Count: results.filter((s) => s.isStage2).length,
    nearStage2Count: results.filter((s) => s.score === 7).length,
    leadersCount: results.filter((s) => s.rsRating >= 90).length,
    source: '100% REAL DNSE ENTRADE API (730D IBD PERCENTILE)',
    vnindexRet3M,
    sectorUniverse: sectorRows,
    data: results,
  };
}

let inFlight: Promise<ScanPayload | null> | null = null;
let lastFailAt = 0;

/** Quét và công bố bản mới; nhiều yêu cầu cùng lúc dùng chung một lần quét. Lỗi → null. */
export function refreshScan(): Promise<ScanPayload | null> {
  if (!inFlight) {
    inFlight = runMarketScan()
      .then((payload) => {
        publishScan(payload);
        return payload;
      })
      .catch((err) => {
        lastFailAt = Date.now();
        console.error('[minervini scan]', err instanceof Error ? err.message : err);
        return null;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

export const isScanRunning = () => inFlight !== null;
export const canAutoRefresh = () => Date.now() - lastFailAt > RETRY_AFTER_FAIL_MS;
