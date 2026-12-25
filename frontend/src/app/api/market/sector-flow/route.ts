import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import sectorFlowHistory from '@/features/market/data/sector_flow_history.json';
import { applyFlowFlags } from '@/features/market/utils/sectorFlowStats';

function loadSectorFlowHistory(): SessionSectorFlow[] {
  try {
    const possiblePaths = [
      path.resolve(process.cwd(), 'src/features/market/data/sector_flow_history.json'),
      path.resolve(process.cwd(), 'frontend/src/features/market/data/sector_flow_history.json'),
    ];
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, 'utf-8'));
      }
    }
  } catch {
    // Fallback to static import
  }
  return JSON.parse(JSON.stringify(sectorFlowHistory));
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface SectorItemData {
  total: number;
  buy: number;
  sell: number;
  ratioPct: number;
  isClimax: boolean;
  isTrough: boolean;
}

export interface SessionSectorFlow {
  date: string;
  displayDate: string;
  /** Giá trị khớp lệnh thật của HOSE + HNX, tỷ đồng */
  totalMarket: number;
  /** Tổng giá trị khớp lệnh của các mã trụ đang theo dõi, tỷ đồng; mẫu số của ratioPct */
  pillarTotal?: number;
  bds: SectorItemData;
  nh: SectorItemData;
  ck: SectorItemData;
  thep: SectorItemData;
  thuc_pham?: SectorItemData;
  cong_nghiep?: SectorItemData;
  ban_le?: SectorItemData;
  dau_khi?: SectorItemData;
  cntt?: SectorItemData;
  hoa_chat?: SectorItemData;
  vin: SectorItemData;
  isLive?: boolean;
}

const SECTORS_LIST = {
  bds: new Set(['VHM', 'NVL', 'PDR', 'DIG', 'DXG', 'CEO', 'KDH', 'NLG', 'TCH', 'KBC', 'IDC', 'SZC', 'BCM', 'HDG', 'NTL']),
  nh: new Set(['VCB', 'BID', 'CTG', 'TCB', 'MBB', 'ACB', 'VPB', 'HDB', 'STB', 'LPB', 'SHB', 'TPB', 'VIB', 'MSB', 'OCB', 'SSB', 'EIB', 'NAB', 'ABB', 'BAB', 'BVB']),
  ck: new Set(['SSI', 'VND', 'VCI', 'HCM', 'SHS', 'MBS', 'FTS', 'BSI', 'CTS', 'VIX', 'AGR', 'ORS', 'TVS', 'PHS']),
  thep: new Set(['HPG', 'HSG', 'NKG', 'VGS', 'TLH', 'SMC', 'TVN']),
  thuc_pham: new Set(['VNM', 'MSN', 'SAB', 'DBC', 'HAG', 'BAF', 'VHC', 'ANV', 'PAN']),
  cong_nghiep: new Set(['VCG', 'HHV', 'CII', 'CTD', 'FCN', 'LCG', 'GEX', 'GMD', 'HAH']),
  ban_le: new Set(['MWG', 'FRT', 'DGW', 'PET', 'PNJ']),
  dau_khi: new Set(['GAS', 'PLX', 'BSR', 'PVD', 'PVS', 'PVT']),
  cntt: new Set(['FPT', 'CMG', 'ELC', 'CTR']),
  hoa_chat: new Set(['DGC', 'DCM', 'DPM', 'GVR', 'CSV', 'LAS', 'BFC']),
  vin: new Set(['VIC', 'VHM', 'VRE']),
};

/**
 * Giá trị khớp lệnh phiên gần nhất của một sàn (đồng) kèm ngày của phiên đó, từ biểu đồ Vietcap
 * (accumulatedValue tính bằng triệu đồng).
 */
async function fetchIndexValue(vciSymbol: string): Promise<{ date: string; vnd: number }> {
  const none = { date: '', vnd: 0 };
  try {
    const res = await fetch('https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: 'https://trading.vietcap.com.vn/', 'User-Agent': 'Mozilla/5.0' },
      body: JSON.stringify({ timeFrame: 'ONE_DAY', symbols: [vciSymbol], to: Math.floor(Date.now() / 1000) + 86400, countBack: 2 }),
      signal: AbortSignal.timeout(3500),
      cache: 'no-store',
    });
    if (!res.ok) return none;
    const data = await res.json();
    const item = Array.isArray(data) ? data[0] : null;
    const last = item?.accumulatedValue?.length ? Number(item.accumulatedValue[item.accumulatedValue.length - 1]) : 0;
    const sec = Number(item?.t?.[item.t.length - 1] || 0);
    if (!(last > 0) || !sec) return none;
    return { date: new Date((sec + 7 * 3600) * 1000).toISOString().slice(0, 10), vnd: last * 1_000_000 };
  } catch {
    return none;
  }
}

async function fetchLiveFromVietcap(): Promise<SessionSectorFlow | null> {
  try {
    const symbols = Array.from(new Set(Object.values(SECTORS_LIST).flatMap((s) => Array.from(s))));

    const [res, hose, hnx] = await Promise.all([
      fetch('https://trading.vietcap.com.vn/api/price/symbols/getList', {
        method: 'POST',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
          'Content-Type': 'application/json',
          Origin: 'https://trading.vietcap.com.vn',
          Referer: 'https://trading.vietcap.com.vn/',
        },
        body: JSON.stringify({ symbols }),
        signal: AbortSignal.timeout(4000),
        cache: 'no-store',
      }),
      fetchIndexValue('VNINDEX'),
      fetchIndexValue('HNXIndex'),
    ]);

    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) return null;
    // Không có tổng thị trường thật thì không dựng phiên tạm, để khỏi hiện số ước lượng
    if (hose.vnd <= 0) return null;
    // HNX dừng giao dịch cổ phiếu sau 23/12/2026: chỉ cộng khi cùng phiên với HOSE, không cộng số của phiên cũ
    const totalVnd = hose.vnd + (hnx.date === hose.date ? hnx.vnd : 0);

    let pillarVal = 0;
    const stats: Record<string, number> = {};
    for (const k of Object.keys(SECTORS_LIST)) stats[k] = 0;

    for (const item of list) {
      const sym = item.listingInfo?.symbol;
      if (!sym) continue;
      const valVND = Number(item.matchPrice?.accumulatedValue || 0) * 1_000_000;
      const symUpper = String(sym).toUpperCase();
      let counted = false;
      for (const [secKey, set] of Object.entries(SECTORS_LIST)) {
        if (set.has(symUpper)) {
          stats[secKey] += valVND;
          // Vin là tập con của BĐS nên không cộng hai lần vào tổng các mã trụ
          if (secKey !== 'vin') counted = true;
        }
      }
      if (counted) pillarVal += valVND;
    }
    if (pillarVal <= 0) return null;

    // Ngày của phiên thật, không phải ngày hôm nay: cuối tuần và ngày lễ bảng giá vẫn trả số của phiên trước
    const dateStr = hose.date;
    const toB = (v: number) => Number((v / 1e9).toFixed(2));
    const build = (key: string): SectorItemData => ({
      total: toB(stats[key]),
      buy: 0,
      sell: 0,
      ratioPct: Number(((stats[key] / pillarVal) * 100).toFixed(2)),
      isClimax: false,
      isTrough: false,
    });

    return {
      date: dateStr,
      displayDate: dateStr.slice(2),
      totalMarket: toB(totalVnd),
      pillarTotal: toB(pillarVal),
      bds: build('bds'),
      nh: build('nh'),
      ck: build('ck'),
      thep: build('thep'),
      thuc_pham: build('thuc_pham'),
      cong_nghiep: build('cong_nghiep'),
      ban_le: build('ban_le'),
      dau_khi: build('dau_khi'),
      cntt: build('cntt'),
      hoa_chat: build('hoa_chat'),
      vin: build('vin'),
      isLive: true,
    };
  } catch {
    return null;
  }
}

async function fetchLiveSectorFlow(): Promise<SessionSectorFlow | null> {
  const fromVietcap = await fetchLiveFromVietcap();
  if (fromVietcap) return fromVietcap;
  return fetchLiveFromSsi();
}

async function fetchLiveFromSsi(): Promise<SessionSectorFlow | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    const [hoseRes, hnxRes, upcomRes] = await Promise.all([
      fetch('https://iboard-query.ssi.com.vn/stock/exchange/hose', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      }),
      fetch('https://iboard-query.ssi.com.vn/stock/exchange/hnx', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      }),
      fetch('https://iboard-query.ssi.com.vn/stock/exchange/upcom', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      }),
    ]);
    clearTimeout(timeout);

    if (!hoseRes.ok && !hnxRes.ok && !upcomRes.ok) return null;

    const hose = hoseRes.ok ? await hoseRes.json() : { data: [] };
    const hnx = hnxRes.ok ? await hnxRes.json() : { data: [] };
    const upcom = upcomRes.ok ? await upcomRes.json() : { data: [] };

    let totalMarketVal = 0;
    let pillarVal = 0;
    const stats: Record<string, { total: number; buy: number; sell: number }> = {};
    for (const k of Object.keys(SECTORS_LIST)) {
      stats[k] = { total: 0, buy: 0, sell: 0 };
    }

    let tradeDateRaw = '';
    const listedStocks = [...(hose.data || []), ...(hnx.data || [])];
    const upcomStocks = new Set<unknown>(upcom.data || []);
    const allStocks = [...listedStocks, ...upcomStocks];
    if (allStocks.length === 0) return null;

    for (const s of allStocks) {
      if (!tradeDateRaw && s.tradingDate) {
        tradeDateRaw = String(s.tradingDate);
      }
      const val = Number(s.nmTotalTradedValue || 0);
      // Tổng thị trường là HOSE + HNX, cùng phạm vi với nguồn Vietcap và lịch sử
      if (!upcomStocks.has(s)) totalMarketVal += val;

      const sym = s.stockSymbol;
      let counted = false;
      for (const [secKey, set] of Object.entries(SECTORS_LIST)) {
        if (set.has(sym)) {
          stats[secKey].total += val;
          if (secKey !== 'vin') counted = true;
        }
      }
      if (counted) pillarVal += val;
    }

    if (totalMarketVal <= 0) return null;

    // Format tradeDate (YYYYMMDD -> YYYY-MM-DD)
    let dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    if (tradeDateRaw && tradeDateRaw.length === 8) {
      dateStr = `${tradeDateRaw.slice(0, 4)}-${tradeDateRaw.slice(4, 6)}-${tradeDateRaw.slice(6, 8)}`;
    }
    const displayDate = dateStr.slice(2);

    const toB = (v: number) => Number((v / 1e9).toFixed(2));
    const toPct = (secVal: number) => Number(((secVal / (pillarVal || 1)) * 100).toFixed(2));

    const buildSectorItem = (key: string): SectorItemData => ({
      total: toB(stats[key].total),
      buy: 0,
      sell: 0,
      ratioPct: toPct(stats[key].total),
      isClimax: false,
      isTrough: false,
    });

    return {
      date: dateStr,
      displayDate,
      totalMarket: toB(totalMarketVal),
      pillarTotal: toB(pillarVal),
      bds: buildSectorItem('bds'),
      nh: buildSectorItem('nh'),
      ck: buildSectorItem('ck'),
      thep: buildSectorItem('thep'),
      thuc_pham: buildSectorItem('thuc_pham'),
      cong_nghiep: buildSectorItem('cong_nghiep'),
      ban_le: buildSectorItem('ban_le'),
      dau_khi: buildSectorItem('dau_khi'),
      cntt: buildSectorItem('cntt'),
      hoa_chat: buildSectorItem('hoa_chat'),
      vin: buildSectorItem('vin'),
      isLive: true,
    };
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const limitParam = searchParams.get('limit');
    const limit = limitParam !== null ? parseInt(limitParam, 10) : 30;
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const history: SessionSectorFlow[] = loadSectorFlowHistory();

    const todayDateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const vnHour = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' })).getHours();
    
    // Only attempt live SSI fetch if market is open (9:00 - 15:00) OR if history doesn't have today's session yet
    const shouldFetchLive = (vnHour >= 9 && vnHour < 15) || (history[0]?.date !== todayDateStr && vnHour >= 9);

    if (shouldFetchLive) {
      const liveSession = await fetchLiveSectorFlow();
      // Phiên đã có trong lịch sử thì chỉ thay khi còn đang giao dịch (lịch sử là số chốt)
      const closed = liveSession && history.some((h) => h.date === liveSession.date) && !(liveSession.date === todayDateStr && vnHour < 15);
      if (liveSession && !closed) {
        const existingIdx = history.findIndex((h) => h.date === liveSession.date);
        if (existingIdx !== -1) {
          history[existingIdx] = { ...liveSession, isLive: true };
        } else {
          history.unshift(liveSession);
        }
      }
    }

    // Cờ đỉnh / trũng theo phân vị lịch sử của từng ngành. Phiên đang chạy chưa đủ ngày nên không gắn cờ
    const thresholds = applyFlowFlags(history.filter((h) => !h.isLive));

    let filtered = history;
    if (startDate || endDate) {
      filtered = history.filter((item) => {
        if (startDate && item.date < startDate) return false;
        if (endDate && item.date > endDate) return false;
        return true;
      });
    }

    const sliced = !startDate && !endDate && limit > 0 ? filtered.slice(0, limit) : filtered;

    // Calculate current market warnings/climax
    const latest = sliced[0];
    const warnings: string[] = [];
    if (latest) {
      if (latest.nh?.isClimax) warnings.push(`Ngân hàng đạt đỉnh dòng tiền (${latest.nh.ratioPct}%) - Cảnh giác rung lắc`);
      if (latest.ck?.isClimax) warnings.push(`Chứng khoán đạt đỉnh dòng tiền (${latest.ck.ratioPct}%) - Quá nhiệt ngắn hạn`);
      if (latest.bds?.isClimax) warnings.push(`Bất động sản hút tiền mạnh (${latest.bds.ratioPct}%)`);
      if (latest.thep?.isClimax) warnings.push(`Thép quá nhiệt (${latest.thep.ratioPct}%)`);
      if (latest.vin?.isClimax) warnings.push(`Họ Vin kéo xả mạnh (${latest.vin.ratioPct}%)`);

      if (latest.nh?.isTrough) warnings.push(`Ngân hàng cạn kiệt thanh khoản (${latest.nh.ratioPct}%) - Vùng trũng tích lũy`);
      if (latest.ck?.isTrough) warnings.push(`Chứng khoán cạn kiệt thanh khoản (${latest.ck.ratioPct}%) - Vùng gom`);
      if (latest.thep?.isTrough) warnings.push(`Thép cạn kiệt thanh khoản (${latest.thep.ratioPct}%) - Vùng gom`);
    }

    return NextResponse.json({
      success: true,
      count: sliced.length,
      totalAvailable: history.length,
      latestDate: latest?.date,
      warnings,
      data: sliced,
      thresholds,
      thresholdNote: 'Đỉnh: từ phân vị 90 trở lên, trũng: từ phân vị 10 trở xuống, so với lịch sử 2 năm của chính ngành.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to fetch sector money flow';
    return NextResponse.json(
      {
        success: false,
        error: message,
        data: [],
      },
      { status: 500 }
    );
  }
}
