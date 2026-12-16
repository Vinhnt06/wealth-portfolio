'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Compass,
  TrendUp,
  Flame,
  ChartLineUp,
  Info,
  Scales,
  Sparkle,
  ArrowsClockwise,
  Bank,
  Globe,
  CurrencyCircleDollar,
  Waveform,
  ShieldCheck,
  CaretDown,
  CaretUp,
} from '@phosphor-icons/react';
import { MinerviniScreenerItem } from '../types/minervini.types';
import { CapitalContextPanel } from './CapitalContextPanel';
import { RotationCyclePanel } from './RotationCyclePanel';
import { omoChange } from '../utils/omo';
import { PLAYBOOK_SECTORS, RS_TOP_N, type PlaybookChip, type RegimeFactor, type RotationResult } from '../utils/rotationCycle';
import { BuyTimingPanel } from './BuyTimingPanel';
import { SixFactorsPanel } from './SixFactorsPanel';
import { CycleShiftPanel } from './CycleShiftPanel';
import { scorePhases, type CycleInputs, type CyclePhaseKey, type ShiftContext } from '../utils/cyclePhase';
import macroDatabase from '../data/macroDatabase.json';

export type RiskAppetite = 'aggressive' | 'balanced' | 'conservative';

export interface YieldCurvePoint {
  term: string;
  label: string;
  rate: number;
}

export interface YieldCurveData {
  points: YieldCurvePoint[];
  spread: number;
  slopeType: 'steep' | 'moderate' | 'flat' | 'inverted' | 'unknown';
  slopeLabel: string;
  slopeDesc: string;
  slopeColor: string;
  slopeBadge: string;
}

export interface MacroGdpRecord {
  period?: string;
  growthRate?: number;
  target?: number;
  [key: string]: unknown;
}

export interface MacroCpiRecord {
  period?: string;
  yoy?: number;
  target?: number;
  [key: string]: unknown;
}

export interface MacroRateRecord {
  bank?: string;
  term?: string;
  rate?: string;
  type?: string;
  [key: string]: unknown;
}

export interface MacroExchangeRecord {
  pair?: string;
  symbol?: string;
  sell?: number;
  buy?: number;
  changePercent?: number;
  [key: string]: unknown;
}

export type { CyclePhaseKey };

export interface AssetPriorityItem {
  asset: string;
  rank: number;
  weight: string;
  weightPct: number; // Tỷ trọng phần trăm đại diện cho biểu đồ (0-100)
  status: 'overweight' | 'neutral' | 'underweight';
  desc: string;
}

export interface CyclePhaseConfig {
  key: CyclePhaseKey;
  title: string;
  subTitle: string;
  color: string;
  glowColor: string;
  bgLight: string;
  borderLight: string;
  needleAngle: number; // góc kim chỉ (độ)
  macroStatus: string;
  growthStatus: string;
  inflationStatus: string;
  interestRateStatus: string;
  exchangeRateStatus: string; // Tình trạng tỷ giá USD/VND
  primarySectors: string[]; // Các nhóm ngành hưởng lợi trọng tâm (Dẫn sóng)
  unfavorableSectors: string[]; // Các nhóm ngành bất lợi / nên tránh (Tụ hậu)
  unfavorableReason: string; // Lý do chịu áp lực / thoái trào
  description: string;
  keyDrivers: string[];
  minerviniStrategy: string;
  fidelityAssetAlloc: string;
  topPriorityAsset: string; // Tài sản ưu tiên hàng đầu nên nắm giữ
  priorityAssets: AssetPriorityItem[]; // Thứ tự ưu tiên & tỷ trọng phân bổ
}

export const CYCLE_PHASES: Record<CyclePhaseKey, CyclePhaseConfig> = {
  recovery: {
    key: 'recovery',
    title: 'PHỤC HỒI SỚM',
    subTitle: 'Early-Cycle Recovery',
    color: '#06b6d4', // Cyan
    glowColor: 'rgba(6, 182, 212, 0.4)',
    bgLight: 'bg-cyan-500/10',
    borderLight: 'border-cyan-500/30',
    needleAngle: 45,
    macroStatus: 'Lãi suất chạm đáy, nới lỏng tiền tệ, tín dụng bắt đầu tăng tốc',
    growthStatus: 'Phục hồi từ đáy (Đang tăng tốc)',
    inflationStatus: 'Thấp hoặc đang hạ nhiệt',
    interestRateStatus: 'Thấp / Nới lỏng định lượng',
    exchangeRateStatus: 'Tỷ giá ổn định / Áp lực can thiệp thấp',
    primarySectors: PLAYBOOK_SECTORS.recovery.lead.map((c) => c.label),
    unfavorableSectors: PLAYBOOK_SECTORS.recovery.avoid.map((c) => c.label),
    unfavorableReason: 'Các ngành phòng thủ có cổ tức cố định bị rút ròng mạnh khi dòng tiền thông minh chuyển dịch sang nhóm beta cao và tăng trưởng nhạy cảm lãi suất rẻ.',
    description: 'Chính sách tiền tệ mở rộng kích hoạt dòng tiền rẻ, định giá P/E & P/B hồi phục mạnh mẽ từ đáy sâu. Nhóm Tài chính (Bank/Chứng khoán) và Tiêu dùng nhạy cảm lãi suất dẫn dắt nhịp sóng đầu tiên.',
    keyDrivers: ['Hạ lãi suất điều hành & kích cầu tín dụng', 'Thị trường chứng khoán phục hồi thanh khoản', 'Niềm tin tiêu dùng & đơn hàng phục hồi'],
    minerviniStrategy: 'Tìm kiếm cổ phiếu tạo đáy kép (Double Bottom) hoặc thoát nền tích luỹ đầu tiên với điểm mua Pocket Pivot và khối lượng đột biến.',
    fidelityAssetAlloc: 'Cổ phiếu (Equities) vượt trội hoàn toàn so với Tiền mặt & Trái phiếu.',
    topPriorityAsset: 'Cổ Phiếu (Equities) — Nhóm Tài Chính, Bất Động Sản & Bán Lẻ Tiêu Dùng',
    priorityAssets: [
      { asset: 'Cổ phiếu (Equities)', rank: 1, weight: '65% - 75%', weightPct: 70, status: 'overweight', desc: 'Vượt trội tuyệt đối khi định giá rẻ và lãi suất chạm đáy kích hoạt dòng tiền rẻ bùng nổ' },
      { asset: 'Bất động sản / REITs', rank: 2, weight: '15% - 20%', weightPct: 18, status: 'overweight', desc: 'Hưởng lợi tức thì từ chính sách hạ lãi suất vay và thanh khoản thị trường phục hồi' },
      { asset: 'Trái phiếu (Bonds)', rank: 3, weight: '10% - 15%', weightPct: 12, status: 'neutral', desc: 'Lợi suất giảm (giá trái phiếu tăng) nhưng hiệu suất sinh lời kém hấp dẫn hơn cổ phiếu' },
      { asset: 'Tiền mặt & Hàng hóa', rank: 4, weight: '5% - 10%', weightPct: 7, status: 'underweight', desc: 'Hạ tiền mặt tối thiểu; chi phí cơ hội rất cao khi giữ tiền mặt trong pha phục hồi' },
    ],
  },
  expansion: {
    key: 'expansion',
    title: 'TĂNG TRƯỞNG MỞ RỘNG',
    subTitle: 'Mid-Cycle Boom (Pha Dẫn Dắt)',
    color: '#10b981', // Emerald
    glowColor: 'rgba(16, 185, 129, 0.45)',
    bgLight: 'bg-emerald-500/10',
    borderLight: 'border-emerald-500/30',
    needleAngle: 135,
    macroStatus: 'GDP tăng tốc cao, thặng dư xuất khẩu, giải ngân FDI & đầu tư công bùng nổ',
    growthStatus: 'Tăng trưởng mạnh mẽ (Trên xu hướng dài hạn)',
    inflationStatus: 'Ổn định / Tăng nhẹ trong tầm kiểm soát',
    interestRateStatus: 'Trung tính / Duy trì hỗ trợ tăng trưởng',
    exchangeRateStatus: 'Thặng dư FDI & Xuất siêu cao / Tỷ giá vững vàng',
    primarySectors: PLAYBOOK_SECTORS.expansion.lead.map((c) => c.label),
    unfavorableSectors: PLAYBOOK_SECTORS.expansion.avoid.map((c) => c.label),
    unfavorableReason: 'Tụ hậu sâu so với tốc độ bứt phá của thị trường; dòng tiền đầu cơ và dòng vốn tổ chức tập trung toàn lực vào nhóm sản xuất và công nghệ bứt phá.',
    description: 'Pha mạnh nhất và kéo dài nhất của chu kỳ kinh tế theo mô hình Merrill Lynch & Fidelity. Lợi nhuận EPS và doanh thu doanh nghiệp bứt phá ngoạn mục. Dòng tiền cuộn sóng vào các ngành công nghệ, sản xuất, xuất khẩu và logistic.',
    keyDrivers: ['GDP tăng trưởng 7-8% vượt kế hoạch', 'Xuất siêu kỷ lục, chuỗi cung ứng mở rộng', 'Đầu tư công và dòng vốn FDI giải ngân tăng tốc'],
    minerviniStrategy: 'Ưu tiên Siêu Cổ Phiếu Giai Đoạn 2 (Stage 2 Uptrend) có RS Rating >= 80, bứt phá mô hình VCP (Thu hẹp độ biến động) và Pivot Point.',
    fidelityAssetAlloc: 'Tập trung cổ phiếu tăng trưởng (Growth Stocks), tỷ trọng cổ phiếu tối đa.',
    topPriorityAsset: 'Cổ Phiếu Tăng Trưởng (Growth Equities) — Công Nghệ, Bán Dẫn & Sản Xuất Công Nghiệp',
    priorityAssets: [
      { asset: 'Cổ phiếu Tăng trưởng', rank: 1, weight: '70% - 85%', weightPct: 75, status: 'overweight', desc: 'Tập trung tối đa vào siêu cổ phiếu Stage 2 có tốc độ tăng trưởng EPS và doanh thu bứt phá' },
      { asset: 'Hàng hóa / Nguyên liệu', rank: 2, weight: '10% - 15%', weightPct: 15, status: 'overweight', desc: 'Nhu cầu sản xuất và tiêu thụ toàn cầu bùng nổ kéo theo đà tăng giá nguyên vật liệu' },
      { asset: 'Tiền mặt (Cash)', rank: 3, weight: '5% - 10%', weightPct: 8, status: 'underweight', desc: 'Duy trì tiền mặt mức tối thiểu để sẵn sàng gia tăng tỷ trọng tại các điểm Pivot mới' },
      { asset: 'Trái phiếu (Bonds)', rank: 4, weight: '0% - 5%', weightPct: 2, status: 'underweight', desc: 'Hiệu suất sinh lời kém nhất chu kỳ; chịu áp lực khi nền kinh tế tăng trưởng nóng' },
    ],
  },
  late: {
    key: 'late',
    title: 'CUỐI CHU KỲ / ĐẠT ĐỈNH',
    subTitle: 'Late-Cycle Peak & Overheat',
    color: '#f59e0b', // Amber
    glowColor: 'rgba(245, 158, 11, 0.4)',
    bgLight: 'bg-amber-500/10',
    borderLight: 'border-amber-500/30',
    needleAngle: 225,
    macroStatus: 'Lạm phát tăng nhanh, công suất chạm trần, áp lực thắt chặt tiền tệ gia tăng',
    growthStatus: 'Bắt đầu chậm lại (Tăng trưởng hạ nhiệt)',
    inflationStatus: 'Tăng cao / Chạm trần mục tiêu',
    interestRateStatus: 'Bắt đầu nâng lãi suất / Thắt chặt',
    exchangeRateStatus: 'Áp lực tỷ giá gia tăng do chênh lệch lãi suất',
    primarySectors: PLAYBOOK_SECTORS.late.lead.map((c) => c.label),
    unfavorableSectors: PLAYBOOK_SECTORS.late.avoid.map((c) => c.label),
    unfavorableReason: 'Lạm phát leo thang và lãi suất điều hành bị thắt chặt làm chi phí vốn tăng vọt, biên lợi nhuận bị ép nghẹt và sức mua của người tiêu dùng suy kiệt.',
    description: 'Nền kinh tế có dấu hiệu quá nhiệt, chi phí nguyên liệu và nhân công tăng đẩy lạm phát lên cao. Lợi nhuận doanh nghiệp bắt đầu bị bào mòn bởi chi phí vốn. Dòng tiền xoay tua tìm đến hàng hóa cơ bản, năng lượng và dầu khí.',
    keyDrivers: ['Giá dầu thô & hàng hóa neo cao', 'Lạm phát tiệm cận ngưỡng cảnh báo', 'Chính sách tiền tệ chuyển sang kiểm soát rủi ro'],
    minerviniStrategy: 'Thắt chặt chặn lãi (Trailing stop), chốt lời từng phần khi xuất hiện Climax Top (đỉnh cao trào khối lượng lớn mà giá không tăng thêm), không mua mới nến mở rộng.',
    fidelityAssetAlloc: 'Hàng hóa (Commodities) & Nhóm Năng lượng; hạ tỷ trọng cổ phiếu nói chung.',
    topPriorityAsset: 'Hàng Hóa (Commodities / Dầu Khí) & Tiền Mặt Phòng Thủ (Cash / USD)',
    priorityAssets: [
      { asset: 'Hàng hóa & Năng lượng', rank: 1, weight: '35% - 45%', weightPct: 40, status: 'overweight', desc: 'Hưởng lợi đỉnh cao từ lạm phát, khủng hoảng nguồn cung dầu thô và nguyên liệu cơ bản' },
      { asset: 'Tiền mặt & Tiết kiệm', rank: 2, weight: '30% - 40%', weightPct: 35, status: 'overweight', desc: 'Tăng mạnh tiền mặt hưởng lãi suất cao và chuẩn bị thanh khoản gom tài sản chiết khấu' },
      { asset: 'Vàng & Kim loại quý', rank: 3, weight: '15% - 20%', weightPct: 15, status: 'overweight', desc: 'Hàng rào phòng hộ hữu hiệu trước áp lực lạm phát và nguy cơ đảo chiều thị trường' },
      { asset: 'Cổ phiếu (Equities)', rank: 4, weight: '10% - 15%', weightPct: 10, status: 'underweight', desc: 'Hạ tỷ trọng mạnh mẽ; chỉ giữ nhóm năng lượng/vật liệu và chốt lời theo Climax Top' },
    ],
  },
  recession: {
    key: 'recession',
    title: 'SUY THOÁI / PHÒNG THỦ',
    subTitle: 'Contraction & Downturn',
    color: '#f43f5e', // Rose
    glowColor: 'rgba(244, 63, 94, 0.4)',
    bgLight: 'bg-rose-500/10',
    borderLight: 'border-rose-500/30',
    needleAngle: 315,
    macroStatus: 'Kinh tế suy giảm, tín dụng thắt nghẹt, lợi nhuận DN toàn thị trường sụt giảm',
    growthStatus: 'Thu hẹp / Suy thoái (Dưới xu hướng)',
    inflationStatus: 'Hạ nhiệt nhanh / Nguy cơ thiểu phát',
    interestRateStatus: 'Bắt đầu chu kỳ nới lỏng cứu trợ',
    exchangeRateStatus: 'Biến động mạnh / Can thiệp dự trữ ngoại hối',
    primarySectors: PLAYBOOK_SECTORS.recession.lead.map((c) => c.label),
    unfavorableSectors: PLAYBOOK_SECTORS.recession.avoid.map((c) => c.label),
    unfavorableReason: 'Áp lực nợ xấu và khủng hoảng thanh khoản diện rộng; định giá P/E bị nén hạ (de-rating), doanh thu và lợi nhuận sụt giảm theo đà suy giảm của nền kinh tế.',
    description: 'Doanh nghiệp gặp khó khăn dòng tiền, người tiêu dùng thắt chặt hầu bao. Nhà đầu tư tìm kiếm sự an toàn tại các doanh nghiệp có dòng tiền đều đặn, cổ tức tiền mặt cao, không phụ thuộc chu kỳ kinh tế.',
    keyDrivers: ['Doanh thu bán lẻ & xuất khẩu sụt giảm', 'Tỷ lệ nợ xấu ngân hàng gia tăng', 'Dòng tiền rút về tài sản phòng thủ'],
    minerviniStrategy: 'Quy tắc vàng số 1: Giữ 70-100% tiền mặt, tuyệt đối kiên nhẫn đứng ngoài thị trường giá xuống (Bear Market), kiên quyết cắt lỗ 7-8% không nhân nhượng.',
    fidelityAssetAlloc: 'Trái phiếu (Bonds) & Tiền mặt (Cash); chỉ giữ cổ phiếu phòng thủ thiết yếu.',
    topPriorityAsset: 'Tiền Mặt (Cash is King) & Trái Phiếu Chính Phủ / Cổ Phiếu Cổ Tức Bền Vững',
    priorityAssets: [
      { asset: 'Tiền mặt (Cash / USD)', rank: 1, weight: '60% - 75%', weightPct: 65, status: 'overweight', desc: 'Bảo toàn vốn tuyệt đối; "Tiền mặt là vua" trong thị trường gấu (Bear market khốc liệt)' },
      { asset: 'Trái phiếu chính phủ', rank: 2, weight: '20% - 25%', weightPct: 20, status: 'overweight', desc: 'Hưởng lợi lớn khi ngân hàng trung ương cắt giảm lãi suất khẩn cấp để kích cầu' },
      { asset: 'Vàng trú ẩn an toàn', rank: 3, weight: '10% - 15%', weightPct: 10, status: 'neutral', desc: 'Kênh phòng thủ bảo toàn sức mua trước rủi ro nợ xấu gia tăng và biến động vĩ mô' },
      { asset: 'Cổ phiếu phòng thủ', rank: 4, weight: '0% - 10%', weightPct: 5, status: 'underweight', desc: 'Chỉ nắm giữ nhóm tiện ích/dược phẩm thiết yếu có cổ tức tiền mặt vững chắc và beta thấp' },
    ],
  },
};

function polarToCartesian(centerX: number, centerY: number, radius: number, angleInDegrees: number) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: Math.round((centerX + radius * Math.cos(angleInRadians)) * 10) / 10,
    y: Math.round((centerY + radius * Math.sin(angleInRadians)) * 10) / 10,
  };
}

function describeDonutSegment(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startAngle: number,
  endAngle: number
) {
  const startOuter = polarToCartesian(cx, cy, rOuter, startAngle);
  const endOuter = polarToCartesian(cx, cy, rOuter, endAngle);
  const startInner = polarToCartesian(cx, cy, rInner, endAngle);
  const endInner = polarToCartesian(cx, cy, rInner, startAngle);

  const largeArcFlag = endAngle - startAngle <= 180 ? 0 : 1;

  return `M ${startOuter.x} ${startOuter.y} A ${rOuter} ${rOuter} 0 ${largeArcFlag} 1 ${endOuter.x} ${endOuter.y} L ${startInner.x} ${startInner.y} A ${rInner} ${rInner} 0 ${largeArcFlag} 0 ${endInner.x} ${endInner.y} Z`;
}

interface QuadrantConfig {
  key: CyclePhaseKey;
  startAngle: number;
  endAngle: number;
  labelAngle: number;
  shortTitle: string;
  sub: string;
}

const QUADRANTS: QuadrantConfig[] = [
  { key: 'recovery', startAngle: 2, endAngle: 88, labelAngle: 45, shortTitle: 'PHỤC HỒI SỚM', sub: 'Early-Cycle' },
  { key: 'expansion', startAngle: 92, endAngle: 178, labelAngle: 135, shortTitle: 'TĂNG TRƯỞNG', sub: 'Mid-Cycle' },
  { key: 'late', startAngle: 182, endAngle: 268, labelAngle: 225, shortTitle: 'CUỐI CHU KỲ', sub: 'Late-Cycle' },
  { key: 'recession', startAngle: 272, endAngle: 358, labelAngle: 315, shortTitle: 'SUY THOÁI', sub: 'Contraction' },
];

interface EconomicCycleWheelProps {
  items?: MinerviniScreenerItem[];
  onSelectSector?: (sector: string) => void;
}

export const EconomicCycleWheel: React.FC<EconomicCycleWheelProps> = ({ onSelectSector }) => {
  const [hoveredPhase, setHoveredPhase] = useState<CyclePhaseKey | null>(null);
  const [pinnedPhase, setPinnedPhase] = useState<CyclePhaseKey | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [isClient, setIsClient] = useState<boolean>(false);

  // Dynamic Portfolio Controls
  const [showPillarsBreakdown, setShowPillarsBreakdown] = useState<boolean>(false);
  const [showDeepDive, setShowDeepDive] = useState<boolean>(false);

  // Global Sentiment & US 10Y Yield
  // Vĩ mô Việt Nam lấy TỰ ĐỘNG (/api/macro/vn): GDP, CPI, lãi suất điều hành, liên ngân hàng, TPCP 5/10 năm,
  // huy động 12T. Khi nguồn lỗi mới dùng số trong macroDatabase.json.
  type VnInd = { value: number; change: number | null; updatedAt: string | null; source: string };
  // Hướng điều kiện vốn (nới / thắt / đi ngang) theo lợi suất TPCP 10 năm — dùng cho trụ lãi suất
  const [capitalDir, setCapitalDir] = useState<'UP' | 'DOWN' | 'UNCLEAR' | null>(null);
  const [bondPast, setBondPast] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/macro/context')
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        setCapitalDir(j?.data?.capital?.direction ?? null);
        setBondPast(j?.data?.capital?.yield10Y?.past ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const [vnLive, setVnLive] = useState<{
    gdpYoY: VnInd | null;
    cpiYoY: VnInd | null;
    policyRate: VnInd | null;
    interbankRate: VnInd | null;
    bond5Y: VnInd | null;
    bond10Y: VnInd | null;
    deposit12M: (VnInd & { banks: number }) | null;
    interbank1W: { value: number; bond10Y: number | null; period: string; source: string } | null;
    daily: {
      sessionDate: string | null;
      bulletinDate: string;
      rates: { on: number; w1: number | null; w2: number | null; m1: number | null } | null;
      omo: { netVnd: number; outstanding: number | null; rate: number | null } | null;
      source: string;
    } | null;
  } | null>(null);

  // Lãi suất Fed (NY Fed EFFR + khung mục tiêu FOMC + kỳ vọng từ hợp đồng tương lai) — /api/macro/fed
  const [fed, setFed] = useState<{
    effr: number;
    effrDate: string;
    targetLow: number;
    targetHigh: number;
    change6m: number | null;
    moves: { date: string; from: number; to: number }[];
    futuresImplied: number | null;
  } | null>(null);

  const [globalMacro, setGlobalMacro] = useState<{
    us10Y: number;
    dxy: number;
    vix: number;
    brent: number;
    usCoreCpi: number | null;
    usCpi: number | null;
  }>({
    us10Y: Number.NaN,
    dxy: Number.NaN,
    vix: Number.NaN,
    brent: Number.NaN,
    usCoreCpi: null,
    usCpi: null,
  });

  // % thay đổi USD/VND trong 1 tháng (dương = VND mất giá) — đo áp lực tỷ giá, thay cho biến động 1 phiên
  const [usdVnd1MPct, setUsdVnd1MPct] = useState<number | null>(null);

  // Real Macroeconomic Data State (GDP, CPI, Interest Rates, Exchange Rates)
  const [macroData, setMacroData] = useState<{
    gdp: MacroGdpRecord[];
    cpi: MacroCpiRecord[];
    interestRate: MacroRateRecord[];
    exchangeRate: MacroExchangeRecord[];
    updatedAt: string;
  }>({
    gdp: macroDatabase.gdp as MacroGdpRecord[],
    cpi: macroDatabase.cpi as MacroCpiRecord[],
    interestRate: macroDatabase.interestRate as MacroRateRecord[],
    exchangeRate: [] as MacroExchangeRecord[],
    updatedAt: String((macroDatabase.gdp?.[0] as MacroGdpRecord | undefined)?.period || 'GSO & SBV'),
  });

  const fetchMacroData = useCallback(async () => {
    try {
      const [resInd, resRates, resGlobal, resFx1M, resFed, resVn] = await Promise.all([
        fetch('/api/macro/indicators', { cache: 'no-store' }),
        fetch('/api/macro/exchange-rate', { cache: 'no-store' }),
        fetch('/api/macro/us-global', { cache: 'no-store' }),
        fetch('/api/macro/history?symbol=usdvnd&range=1mo', { cache: 'no-store' }),
        fetch('/api/macro/fed', { cache: 'no-store' }),
        fetch('/api/macro/vn', { cache: 'no-store' }),
      ]);
      if (resVn.ok) {
        const vnJson = await resVn.json();
        if (vnJson.success && vnJson.data) setVnLive(vnJson.data);
      }
      if (resFed.ok) {
        const fedJson = await resFed.json();
        if (fedJson.success && fedJson.data && Number.isFinite(fedJson.data.effr)) setFed(fedJson.data);
      }
      if (resFx1M.ok) {
        const fxJson = await resFx1M.json();
        const pct = Number(fxJson?.stats?.changePercent);
        if (fxJson.success && Number.isFinite(pct)) setUsdVnd1MPct(pct);
      }
      if (resInd.ok) {
        const indJson = await resInd.json();
        if (indJson.success && indJson.data) {
          setMacroData((prev) => ({
            ...prev,
            gdp: indJson.data.gdp || prev.gdp,
            cpi: indJson.data.cpi || prev.cpi,
            interestRate: indJson.data.interestRate || prev.interestRate,
            updatedAt: indJson.data.updatedAt || prev.updatedAt,
          }));
        }
      }
      if (resRates.ok) {
        const rateJson = await resRates.json();
        if (rateJson.success && Array.isArray(rateJson.data) && rateJson.data.length > 0) {
          setMacroData((prev) => ({
            ...prev,
            exchangeRate: rateJson.data,
          }));
        }
      }
      if (resGlobal.ok) {
        const gJson = await resGlobal.json();
        if (gJson.success && Array.isArray(gJson.indices)) {
          const list = gJson.indices as Array<{ symbol?: string; price?: number }>;
          const tnx = list.find((i) => i.symbol === '^TNX');
          const dxyItem = list.find((i) => i.symbol === 'DX-Y.NYB');
          const vixItem = list.find((i) => i.symbol === '^VIX');
          const brentItem = list.find((i) => i.symbol === 'BZ=F');
          const usCore = Number(gJson.usInflation?.coreCpiYoY);
          const usCpiVal = Number(gJson.usInflation?.cpiYoY);
          const toNum = (v: unknown) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : Number.NaN;
          };
          setGlobalMacro({
            us10Y: toNum(tnx?.price),
            dxy: toNum(dxyItem?.price),
            vix: toNum(vixItem?.price),
            brent: toNum(brentItem?.price),
            usCoreCpi: Number.isFinite(usCore) ? usCore : null,
            usCpi: Number.isFinite(usCpiVal) ? usCpiVal : null,
          });
        }
      }
    } catch (err) {
      console.warn('Error fetching macro live data for cycle wheel:', err);
    }
  }, []);

  const handleManualRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchMacroData();
      setLastUpdated(new Date());
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchMacroData]);

  useEffect(() => {
    setIsClient(true);
    setLastUpdated(new Date());
    fetchMacroData();
    const macroInterval = setInterval(fetchMacroData, 5 * 60_000);
    return () => clearInterval(macroInterval);
  }, [fetchMacroData]);


  // Dòng tiền xoay tua: pha theo nhóm dẫn dắt + RS 6 tháng của từng nhóm cẩm nang (utils/rotationCycle.ts)
  const [rotation, setRotation] = useState<{ rotation: RotationResult; factors: RegimeFactor[] } | null>(null);
  const [rotationFailed, setRotationFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    // v=2: số OMO tính lại; tránh dùng bản cũ còn trong bộ nhớ đệm của trình duyệt
    fetch('/api/macro/rotation?v=2')
      .then((r) => r.json())
      .then((j) => alive && (j.success && j.rotation?.sectors ? setRotation({ rotation: j.rotation, factors: j.factors ?? [] }) : setRotationFailed(true)))
      .catch(() => alive && setRotationFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  /** RS 6 tháng (hơn/kém VN-Index, điểm %) của một nhóm; null khi chưa có số */
  const chipRs = useCallback((c: PlaybookChip) => rotation?.rotation.chipRs[c.label] ?? null, [rotation]);


  // 2. Quantitative Macro Fundamentals Extraction (Real Data)
  const nf = (v: number) => (Number.isFinite(v) ? v : '—');
  const fmtUpd = (v?: { updatedAt: string | null } | null) => (v?.updatedAt ? new Date(v.updatedAt).toLocaleDateString('vi-VN') : '—');

  const latestGdp = macroData.gdp?.[0] || macroDatabase.gdp[0];
  const gdpLive = vnLive?.gdpYoY ?? null;
  // Không có số giả: nguồn sống → số thật đã lưu (có nguồn, ngày) → NaN (hiển thị "—", trụ cột trung tính)
  const gdpGrowth = gdpLive ? gdpLive.value : latestGdp?.growthRate ?? Number.NaN;
  const gdpTarget = latestGdp?.target ?? Number.NaN;
  const gdpPeriodText = String(latestGdp?.period || (gdpLive ? fmtUpd(gdpLive) : '—'));

  const latestCpi = macroData.cpi?.[0] || macroDatabase.cpi[0];
  const cpiLive = vnLive?.cpiYoY ?? null;
  const cpiYoy = cpiLive ? cpiLive.value : latestCpi?.yoy ?? Number.NaN;
  const cpiTarget = latestCpi?.target ?? Number.NaN;

  // Xu hướng (đồng hồ đầu tư): tăng trưởng & lạm phát đang TĂNG TỐC hay GIẢM TỐC — không chỉ nhìn mức
  // Số liệu sống: `change` = so với kỳ công bố trước (GDP: quý trước, CPI: tháng trước)
  const prevGdp = macroData.gdp?.[1];
  const gdpTrend = gdpLive
    ? gdpLive.change
    : typeof prevGdp?.growthRate === 'number'
    ? Number((gdpGrowth - prevGdp.growthRate).toFixed(2))
    : null;
  const pastCpi = macroData.cpi && macroData.cpi.length > 1 ? macroData.cpi[Math.min(2, macroData.cpi.length - 1)] : undefined;
  const cpiTrend = cpiLive
    ? cpiLive.change
    : typeof pastCpi?.yoy === 'number'
    ? Number((cpiYoy - pastCpi.yoy).toFixed(2))
    : null;
  const cpiTrendMonths = cpiLive ? 1 : macroData.cpi && macroData.cpi.length > 1 ? Math.min(2, macroData.cpi.length - 1) : 0;
  // Ngưỡng chết để tránh nhiễu: GDP đổi ≥ 0,3 điểm/quý, CPI đổi ≥ 0,2 điểm (làm tròn 2 số lẻ trước khi so)
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const growthDir: -1 | 0 | 1 = gdpTrend === null ? 0 : r2(gdpTrend) >= 0.3 ? 1 : r2(gdpTrend) <= -0.3 ? -1 : 0;
  const inflDir: -1 | 0 | 1 = cpiTrend === null ? 0 : r2(cpiTrend) >= 0.2 ? 1 : r2(cpiTrend) <= -0.2 ? -1 : 0;

  // Độ mới của số liệu: GDP/CPI do GSO công bố khoảng ngày 6 tháng sau kỳ
  const staleNotes = useMemo(() => {
    const vn = new Date(Date.now() + 7 * 3600_000);
    const y = vn.getUTCFullYear();
    const m = vn.getUTCMonth() + 1;
    const d = vn.getUTCDate();
    const notes: string[] = [];
    if (!vnLive) notes.push('chưa lấy được số liệu Việt Nam tự động, đang dùng số thật đã lưu');
    const cpiM = vnLive?.cpiYoY ? null : /T(\d{1,2})\/(\d{4})/.exec(String(latestCpi?.period || ''));
    if (cpiM) {
      const months = (y - Number(cpiM[2])) * 12 + (m - Number(cpiM[1]));
      if (months > 2 || (months === 2 && d >= 10)) notes.push(`CPI mới nhất là ${latestCpi?.period} (đã có số tháng sau)`);
    }
    const gdpM = vnLive?.gdpYoY ? null : /Q([1-4])\/(\d{4})/.exec(String(latestGdp?.period || ''));
    if (gdpM) {
      const months = (y - Number(gdpM[2])) * 12 + (m - Number(gdpM[1]) * 3);
      if (months > 4 || (months === 4 && d >= 10)) notes.push(`GDP mới nhất là ${latestGdp?.period} (đã có quý sau)`);
    }
    const ageOf = (text: string | null | undefined) => {
      const c = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(text || ''));
      return c ? { label: c[0], days: (Date.UTC(y, m - 1, d) - Date.UTC(Number(c[3]), Number(c[2]) - 1, Number(c[1]))) / 86_400_000 } : null;
    };
    if (!vnLive?.interbankRate || !vnLive?.policyRate) {
      const crawled = ageOf((macroDatabase as { interestRateLastCrawled?: string }).interestRateLastCrawled);
      if (crawled && crawled.days > 7) notes.push(`lãi suất lưu sẵn từ ${crawled.label}`);
    }
    const dep = ageOf(vnLive?.deposit12M?.updatedAt);
    if (dep && dep.days > 14) notes.push(`lãi suất huy động cập nhật ${dep.label}`);
    return notes;
  }, [latestCpi?.period, latestGdp?.period, vnLive]);

  const refRateItem = macroData.interestRate?.find(
    (r: MacroRateRecord) => r.term === 'Chính sách' || (typeof r.bank === 'string' && r.bank.includes('Tái cấp vốn'))
  );
  const refRate = vnLive?.policyRate?.value ?? parseFloat(refRateItem?.rate?.replace('%', '') || 'NaN');

  const onRateItem = macroData.interestRate?.find(
    (r: MacroRateRecord) => r.term === 'ON' || (typeof r.bank === 'string' && r.bank.includes('Qua đêm'))
  );
  const onRate = vnLive?.interbankRate?.value ?? parseFloat(onRateItem?.rate?.replace('%', '') || 'NaN');
  // Lãi NGẮN HẠN cho đường cong & chênh VND−USD, ưu tiên:
  // (1) QUA ĐÊM bình quân phiên gần nhất từ bản tin ngày VIRA live (≤ 7 ngày)
  // (2) Bản ghi VIRA gần nhất đã lưu trong macroDatabase.nhnnHistory (≤ 7 ngày — dùng cho cuối tuần/ngoài giờ)
  // (3) Liên NH 1 tuần bình quân tháng (VIRA, ≤ 2 tháng)
  // (4) Không có → trung tính. Không dùng TradingView VNINBR (không phải qua đêm).
  const daily = vnLive?.daily ?? null;
  const dailyFresh = (() => {
    const c = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(daily?.sessionDate ?? '');
    if (!c || !daily?.rates) return false;
    return (Date.now() - Date.UTC(Number(c[3]), Number(c[2]) - 1, Number(c[1]))) / 86_400_000 <= 7;
  })();
  type SavedNhnnRow = {
    date: string;
    on: number | null;
    w1: number | null;
    w2: number | null;
    m1: number | null;
    omoNet: number | null;
    omoOutstanding?: number | null;
    omoRate: number | null;
  };
  const savedNhnnList = ((macroDatabase as { nhnnHistory?: SavedNhnnRow[] }).nhnnHistory ?? []).filter(
    (r) => typeof r.date === 'string'
  );
  const lastSavedNhnn = savedNhnnList.length > 0 ? savedNhnnList[savedNhnnList.length - 1] : null;
  const savedNhnnFresh = (() => {
    if (!lastSavedNhnn?.date) return false;
    const ms = Date.parse(`${lastSavedNhnn.date}T00:00:00Z`);
    return Number.isFinite(ms) && (Date.now() - ms) / 86_400_000 <= 7;
  })();
  const savedNhnnDateText = lastSavedNhnn?.date
    ? `${lastSavedNhnn.date.slice(8, 10)}/${lastSavedNhnn.date.slice(5, 7)}/${lastSavedNhnn.date.slice(0, 4)}`
    : '—';

  const short1W = vnLive?.interbank1W ?? null;
  const short1WFresh = (() => {
    const c = /^(\d{2})\/(\d{4})$/.exec(short1W?.period ?? '');
    if (!c) return false;
    const now = new Date();
    return (now.getFullYear() - Number(c[2])) * 12 + (now.getMonth() + 1 - Number(c[1])) <= 2;
  })();

  const hasLiveDailyOn = dailyFresh && Boolean(daily?.rates && Number.isFinite(daily.rates.on));
  const hasSavedDailyOn = !hasLiveDailyOn && savedNhnnFresh && typeof lastSavedNhnn?.on === 'number';
  const overnightRate = hasLiveDailyOn
    ? (daily!.rates!.on as number)
    : hasSavedDailyOn
    ? (lastSavedNhnn!.on as number)
    : short1W && short1WFresh
    ? short1W.value
    : NaN;
  const shortTermLabel = hasLiveDailyOn || hasSavedDailyOn ? 'qua đêm' : '1 tuần';
  const shortTermDate = hasLiveDailyOn
    ? daily?.sessionDate ?? '—'
    : hasSavedDailyOn
    ? savedNhnnDateText
    : short1W
    ? `T${short1W.period}`
    : '—';
  const shortTermSource = hasLiveDailyOn
    ? 'VIRA (trực tiếp)'
    : hasSavedDailyOn
    ? 'VIRA (bản tin gần nhất)'
    : 'VIRA (BQ tháng)';
  // OMO: phiên mới nhất + thay đổi dư nợ 2 tuần (lịch sử từ bản tin ngày VIRA do cron ghi trong macroDatabase.json)
  const omoText = (() => {
    const hist = savedNhnnList.filter((r) => r.omoNet !== null);
    const c = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(daily?.sessionDate ?? '');
    const live = c && daily?.omo ? { date: `${c[3]}-${c[2]}-${c[1]}`, omoNet: daily.omo.netVnd, omoOutstanding: daily.omo.outstanding } : null;
    const rows = live ? [...hist.filter((r) => r.date !== live.date), live] : hist;
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const latest = rows[rows.length - 1];
    if (!latest) return '—';
    const fmt = (v: number) => `${v >= 0 ? 'Bơm' : 'Hút'} ròng ${Math.abs(Math.round(v)).toLocaleString('vi-VN')} tỷ`;
    const two = omoChange(rows, 14);
    const rate = daily?.omo?.rate ?? lastSavedNhnn?.omoRate ?? null;
    return `${fmt(latest.omoNet as number)}${rate != null ? ` · lãi ${nf(rate)}%` : ''}${two ? ` · 2 tuần: ${fmt(two.net).toLowerCase()}` : ''}`;
  })();
  const bond5Y = vnLive?.bond5Y?.value ?? null;
  const bond10Y = vnLive?.bond10Y?.value ?? null;

  const depositRateItem = macroData.interestRate?.find(
    (r: MacroRateRecord) => r.type === 'deposit' || (typeof r.bank === 'string' && r.bank.includes('Huy động'))
  );
  const depositRate = vnLive?.deposit12M?.value ?? parseFloat(depositRateItem?.rate?.replace('%', '') || 'NaN');

  // Thiếu số liệu nào thì nói rõ (không thay bằng số giả)
  const missingInputs = [
    ['GDP', gdpGrowth],
    ['CPI', cpiYoy],
    ['lãi suất điều hành', refRate],
    ['liên ngân hàng', overnightRate],
    ['huy động 12T', depositRate],
  ]
    .filter(([, v]) => !Number.isFinite(v as number))
    .map(([k]) => k as string);

  const usdItem = macroData.exchangeRate?.find(
    (e: MacroExchangeRecord) =>
      (typeof e.pair === 'string' && e.pair.includes('USD')) ||
      (typeof e.symbol === 'string' && e.symbol.includes('USDVND'))
  );
  const usdSell = Number(usdItem?.rate ?? usdItem?.sell ?? 0);
  // Áp lực tỷ giá: USD/VND tăng > 1%/tháng là căng (VND mất giá nhanh); không có dữ liệu thì coi là trung tính
  const fxStressed = usdVnd1MPct !== null && usdVnd1MPct > 1.0;

  // 3. Đường cong lợi suất TRONG NƯỚC: TPCP VN 10 năm − liên ngân hàng (khi có số TPCP; nếu không thì huy động 12T − liên NH).
  //    Không trộn lợi suất Mỹ. Ngắn hạn vọt lên trên dài hạn = thanh khoản hệ thống căng (tín hiệu thắt chặt kinh điển ở VN).
  const longRate = bond10Y ?? depositRate;
  const longLabel = bond10Y !== null ? 'TPCP 10 năm' : '12 tháng';
  const yieldCurveData: YieldCurveData = useMemo(() => {
    const spread = Number((longRate - overnightRate).toFixed(2));
    if (!Number.isFinite(spread)) {
      return {
        points: [
          { term: 'HĐ12T', label: 'Huy động 12T', rate: depositRate },
          ...(bond5Y !== null ? [{ term: '5Y', label: 'TPCP 5 năm', rate: Number(bond5Y.toFixed(2)) }] : []),
          ...(bond10Y !== null ? [{ term: '10Y', label: 'TPCP 10 năm', rate: Number(bond10Y.toFixed(2)) }] : []),
        ],
        spread: NaN,
        slopeType: 'unknown' as const,
        slopeLabel: 'Tạm trung tính (chưa có lãi ngắn hạn)',
        slopeDesc: 'Chưa có lãi liên ngân hàng ngắn hạn đáng tin (VIRA) nên trụ đường cong không nghiêng về pha nào.',
        slopeColor: 'text-zinc-400',
        slopeBadge: 'bg-zinc-800 text-zinc-300 border-zinc-700',
      };
    }
    let slopeType: 'steep' | 'moderate' | 'flat' | 'inverted' | 'unknown' = 'steep';
    let slopeLabel = 'Dốc lên tích cực (Normal Steep)';
    let slopeDesc = 'Chi phí vốn ngắn hạn rẻ, biên lãi ngân hàng mở rộng, kích thích tăng trưởng mở rộng';
    let slopeColor = 'text-emerald-400';
    let slopeBadge = 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';

    if (spread >= 0.75) {
      slopeType = 'steep';
      slopeLabel = 'Dốc lên tích cực (Normal Steep)';
      slopeDesc = `${longLabel} (${longRate}%) cao hơn liên ngân hàng (${nf(overnightRate)}%) ${spread}% — thanh khoản hệ thống dồi dào, vốn ngắn hạn rẻ`;
      slopeColor = 'text-emerald-400';
      slopeBadge = 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    } else if (spread >= 0.2) {
      slopeType = 'moderate';
      slopeLabel = 'Dốc vừa phải (Moderate)';
      slopeDesc = `Liên ngân hàng (${nf(overnightRate)}%) thấp hơn ${longLabel} (${longRate}%) ${spread}% — thanh khoản bình thường`;
      slopeColor = 'text-cyan-400';
      slopeBadge = 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30';
    } else if (spread >= -0.1) {
      slopeType = 'flat';
      slopeLabel = 'Đường cong phẳng (Flattening)';
      slopeDesc = `Liên ngân hàng (${nf(overnightRate)}%) đã ngang ${longLabel} (${longRate}%) — chi phí vốn ngắn hạn tăng, cảnh báo thắt chặt`;
      slopeColor = 'text-amber-400';
      slopeBadge = 'bg-amber-500/15 text-amber-400 border-amber-500/30';
    } else {
      slopeType = 'inverted';
      slopeLabel = 'Đường cong đảo ngược (Inverted)';
      slopeDesc = `Liên ngân hàng (${nf(overnightRate)}%) cao hơn ${longLabel} (${longRate}%) — thanh khoản hệ thống căng, tín hiệu thắt chặt mạnh`;
      slopeColor = 'text-rose-400';
      slopeBadge = 'bg-rose-500/15 text-rose-400 border-rose-500/30';
    }

    const shortTermCode = hasLiveDailyOn || hasSavedDailyOn ? 'ON' : '1W';
    return {
      points: [
        { term: shortTermCode, label: `Liên NH ${shortTermLabel}`, rate: overnightRate },
        { term: 'HĐ12T', label: 'Huy động 12T', rate: depositRate },
        ...(bond5Y !== null ? [{ term: '5Y', label: 'TPCP 5 năm', rate: Number(bond5Y.toFixed(2)) }] : []),
        ...(bond10Y !== null ? [{ term: '10Y', label: 'TPCP 10 năm', rate: Number(bond10Y.toFixed(2)) }] : []),
      ],
      spread,
      slopeType,
      slopeLabel,
      slopeDesc,
      slopeColor,
      slopeBadge,
    };
  }, [overnightRate, shortTermLabel, hasLiveDailyOn, hasSavedDailyOn, depositRate, bond5Y, bond10Y, longRate, longLabel]);

  // 4. Quantitative 5-Pillar Macroeconomic Engine (GDP 25%, CPI 20%, Rates 20%, FX 15%, Yield Curve 20%)
  // Biến số thế giới: Fed, chênh lệch lãi suất VND−USD liên ngân hàng, sức mạnh USD (DXY).
  // Fed thắt chặt / USD mạnh / lãi suất VND thấp hơn USD → áp lực tỷ giá, NHNN khó nới lỏng → bất lợi cho chu kỳ đi lên.
  const fedFuturesGap = fed && fed.futuresImplied !== null ? Number((fed.futuresImplied - fed.effr).toFixed(2)) : null;
  const fedStance: 'tightening' | 'easing' | 'hold' | 'unknown' = !fed
    ? 'unknown'
    : (fed.change6m ?? 0) > 0 || (fedFuturesGap !== null && fedFuturesGap > 0.15)
    ? 'tightening'
    : (fed.change6m ?? 0) < 0 || (fedFuturesGap !== null && fedFuturesGap < -0.15)
    ? 'easing'
    : 'hold';
  const vndUsdGap = fed && Number.isFinite(overnightRate) ? Number((overnightRate - fed.effr).toFixed(2)) : null; // VND liên NH 1 tuần − USD (EFFR)

  // 4. Chấm 6 trụ cột & điểm từng pha: utils/cyclePhase.ts (dùng chung với phần "Khi nào chuyển pha")
  const effr = fed ? fed.effr : null;
  const cycleInputs: CycleInputs = useMemo(
    () => ({
      gdp: gdpGrowth,
      gdpTrend,
      gdpTarget,
      cpi: cpiYoy,
      cpiTrend,
      cpiTarget,
      capital: capitalDir,
      usdVnd1MPct,
      longRate,
      shortRate: overnightRate,
      fedStance,
      effr,
      dxy: globalMacro.dxy,
    }),
    [gdpGrowth, gdpTrend, gdpTarget, cpiYoy, cpiTrend, cpiTarget, capitalDir, usdVnd1MPct, longRate, overnightRate, fedStance, effr, globalMacro.dxy]
  );
  const shiftContext: ShiftContext = useMemo(() => ({ bondPast, longIsBond: bond10Y !== null }), [bondPast, bond10Y]);
  const macroPillarScores = useMemo(() => scorePhases(cycleInputs), [cycleInputs]);

  // 5. Điểm pha: CHỈ từ số liệu vĩ mô. Sức mạnh nhóm ngành (theo cẩm nang xoay tua) chỉ để đối chiếu, không cộng vào điểm.
  const phaseScores = useMemo(() => {
    const scores: Record<
      CyclePhaseKey,
      {
        totalRs: number;
        totalStage2: number;
        count: number;
        avgRs: number;
        stage2Ratio: number;
        momentumScore: number;
        macroGdpScore: number;
        macroCpiScore: number;
        macroRateScore: number;
        macroFxScore: number;
        macroYieldScore: number;
        macroCompositeScore: number;
        score: number;
      }
    > = {
      recovery: { totalRs: 0, totalStage2: 0, count: 0, avgRs: 0, stage2Ratio: 0, momentumScore: 0, macroGdpScore: 0, macroCpiScore: 0, macroRateScore: 0, macroFxScore: 0, macroYieldScore: 0, macroCompositeScore: 0, score: 0 },
      expansion: { totalRs: 0, totalStage2: 0, count: 0, avgRs: 0, stage2Ratio: 0, momentumScore: 0, macroGdpScore: 0, macroCpiScore: 0, macroRateScore: 0, macroFxScore: 0, macroYieldScore: 0, macroCompositeScore: 0, score: 0 },
      late: { totalRs: 0, totalStage2: 0, count: 0, avgRs: 0, stage2Ratio: 0, momentumScore: 0, macroGdpScore: 0, macroCpiScore: 0, macroRateScore: 0, macroFxScore: 0, macroYieldScore: 0, macroCompositeScore: 0, score: 0 },
      recession: { totalRs: 0, totalStage2: 0, count: 0, avgRs: 0, stage2Ratio: 0, momentumScore: 0, macroGdpScore: 0, macroCpiScore: 0, macroRateScore: 0, macroFxScore: 0, macroYieldScore: 0, macroCompositeScore: 0, score: 0 },
    };

    (Object.keys(CYCLE_PHASES) as CyclePhaseKey[]).forEach((pKey) => {
      // RS 6 tháng trung bình của các nhóm dẫn dắt theo cẩm nang (Pha 4 không có nhóm dẫn)
      const vals = PLAYBOOK_SECTORS[pKey].lead.map(chipRs).filter((v): v is number => v !== null);
      scores[pKey].count = vals.length;
      scores[pKey].totalRs = vals.reduce((a, b) => a + b, 0);

      const avgRs = scores[pKey].count > 0 ? Math.round((scores[pKey].totalRs / scores[pKey].count) * 10) / 10 : 0;
      const stage2Ratio = scores[pKey].count > 0 ? Math.round((scores[pKey].totalStage2 / scores[pKey].count) * 100) : 0;
      scores[pKey].avgRs = avgRs;
      scores[pKey].stage2Ratio = stage2Ratio;
      
      // Momentum Score: 60% RS Rating + 40% Stage 2 Breadth Ratio
      const momentum = Math.round((avgRs * 0.6 + stage2Ratio * 0.4) * 10) / 10;
      scores[pKey].momentumScore = momentum;

      // Macro Pillars Integration
      const mPillars = macroPillarScores[pKey];
      scores[pKey].macroGdpScore = mPillars.gdp;
      scores[pKey].macroCpiScore = mPillars.cpi;
      scores[pKey].macroRateScore = mPillars.rate;
      scores[pKey].macroFxScore = mPillars.fx;
      scores[pKey].macroYieldScore = mPillars.yield;
      scores[pKey].macroCompositeScore = mPillars.composite;

      // Pha chu kỳ CHỈ do số liệu vĩ mô quyết định (số liệu tháng/quý, đổi chậm) → vòng tròn không nhảy pha theo
      // biến động giá hằng ngày. Xung lực ngành chỉ để đối chiếu "thị trường có xác nhận không".
      scores[pKey].score = mPillars.composite;
    });

    return scores;
  }, [chipRs, macroPillarScores]);

  // Pha có điểm cao nhất. Không neo cứng vào pha nào; nếu pha thứ hai sát nút (≤ 3 điểm) thì báo "giao thoa"
  // để người dùng biết kết luận chưa rõ ràng, thay vì giả vờ chắc chắn.
  const { detectedActivePhaseKey, nearPhaseKey } = useMemo(() => {
    const ranked = (Object.keys(phaseScores) as CyclePhaseKey[]).sort((a, b) => phaseScores[b].score - phaseScores[a].score);
    const top = ranked[0];
    const second = ranked[1];
    const near = phaseScores[top].score - phaseScores[second].score <= 3 ? second : null;
    return { detectedActivePhaseKey: top, nearPhaseKey: near as CyclePhaseKey | null };
  }, [phaseScores]);

  const activePhaseKey = hoveredPhase || pinnedPhase || detectedActivePhaseKey;
  const activeCfg = CYCLE_PHASES[activePhaseKey];
  const detectedCfg = CYCLE_PHASES[detectedActivePhaseKey];

  const [showCycleGuide, setShowCycleGuide] = useState<boolean>(false);
  const [needleDisplayAngle, setNeedleDisplayAngle] = useState<number>(() => {
    return CYCLE_PHASES[detectedActivePhaseKey]?.needleAngle ?? 45;
  });

  // Shortest circular angle transition: guarantees needle progresses forward clockwise (+90°)
  // instead of spinning 270° counter-clockwise across the boundary (e.g. from 315° to 45°)
  useEffect(() => {
    const targetBase = CYCLE_PHASES[detectedActivePhaseKey]?.needleAngle ?? 45;
    setNeedleDisplayAngle((prev) => {
      const normalizedPrev = ((prev % 360) + 360) % 360;
      const delta = ((targetBase - normalizedPrev + 540) % 360) - 180;
      return prev + delta;
    });
  }, [detectedActivePhaseKey]);

  // 5 chỉ báo xác nhận lãi suất đảo chiều (VPBankS transmission chain, 100% real feeds)
  const rateReversal = useMemo(() => {
    const brentVal = Number.isFinite(globalMacro.brent) ? globalMacro.brent : null;
    const brentPass = brentVal !== null && brentVal < 90;

    const us10YVal = Number.isFinite(globalMacro.us10Y) ? globalMacro.us10Y : null;
    const usInflVal = globalMacro.usCoreCpi ?? globalMacro.usCpi;
    const usInflLabel = globalMacro.usCoreCpi !== null ? 'Core CPI Mỹ' : 'CPI Mỹ';
    const usInflPass = usInflVal !== null && usInflVal < 2.8;
    const us10YPass = us10YVal !== null && us10YVal < 4.5;
    const usPassCount = (usInflPass ? 1 : 0) + (us10YPass ? 1 : 0);

    const vnCpiVal = Number.isFinite(cpiYoy) ? cpiYoy : null;
    const vnCpiPass = vnCpiVal !== null && vnCpiVal < 4.5;

    const ib1M = (dailyFresh ? daily?.rates?.m1 : null) ?? (savedNhnnFresh ? lastSavedNhnn?.m1 ?? null : null);
    const ib1W =
      (dailyFresh ? daily?.rates?.w1 : null) ??
      (savedNhnnFresh ? lastSavedNhnn?.w1 ?? null : null) ??
      (short1WFresh ? short1W?.value ?? null : null);
    const ibRate = ib1M ?? ib1W ?? (Number.isFinite(onRate) ? onRate : null);
    const ibLabel = ib1M !== null ? 'Liên NH 1M (VIRA)' : ib1W !== null ? 'Liên NH 1W (VIRA)' : 'Liên NH (VNINBR)';
    const ibPass = ibRate !== null && ibRate < 6.0;

    const dep12MVal = Number.isFinite(depositRate) ? depositRate : null;
    const depBanks = vnLive?.deposit12M?.banks ?? null;
    const depReady = vnCpiPass && ibPass;

    const totalPassed =
      (brentPass ? 1 : 0) +
      (usInflPass && us10YPass ? 1 : 0) +
      (vnCpiPass ? 1 : 0) +
      (ibPass ? 1 : 0) +
      (depReady && dep12MVal !== null && dep12MVal <= 5.5 ? 1 : 0);

    const signals = [
      {
        name: '1. Giá dầu Brent',
        current: brentVal !== null ? `${brentVal.toFixed(2)} USD/thùng` : '—',
        threshold: '< 90 USD/thùng (duy trì 2 tháng liên tiếp)',
        status: brentVal === null ? 'WAIT' : brentPass ? 'PASS' : 'FAIL',
        statusText: brentVal === null ? 'Chờ dữ liệu' : brentPass ? 'Đạt ngưỡng' : 'Chưa đạt',
      },
      {
        name: `2. ${usInflLabel} & UST 10 năm`,
        current: `${usInflVal !== null ? `${usInflVal.toFixed(2)}%` : '—'} · UST 10Y: ${us10YVal !== null ? `${us10YVal.toFixed(2)}%` : '—'}`,
        threshold: 'Lạm phát lõi < 2,8% & UST 10 năm < 4,5%',
        status: usPassCount === 2 ? 'PASS' : usPassCount === 1 ? 'PARTIAL' : 'FAIL',
        statusText: usPassCount === 2 ? 'Đạt cả 2' : usPassCount === 1 ? 'Đạt 1/2' : 'Chưa đạt',
      },
      {
        name: '3. CPI Việt Nam (YoY)',
        current: vnCpiVal !== null ? `${vnCpiVal.toFixed(2)}%` : '—',
        threshold: 'CPI < 4,5% (lạm phát cơ bản < 4,0% 3 tháng liên tiếp)',
        status: vnCpiVal === null ? 'WAIT' : vnCpiPass ? 'PASS' : 'FAIL',
        statusText: vnCpiVal === null ? 'Chờ dữ liệu' : vnCpiPass ? 'Đạt ngưỡng' : 'Chưa đạt',
      },
      {
        name: `4. ${ibLabel}`,
        current: ibRate !== null ? `${ibRate.toFixed(2)}%` : '—',
        threshold: '< 6,0% ổn định qua mốc cuối quý (ngưỡng tham chiếu 3M–6M)',
        status: ibRate === null ? 'WAIT' : ibPass ? 'PASS' : 'FAIL',
        statusText: ibRate === null ? 'Chờ dữ liệu' : ibPass ? 'Đạt ngưỡng' : 'Chưa đạt',
      },
      {
        name: '5. Huy động 12 tháng (Trung vị NH)',
        current: dep12MVal !== null ? `${dep12MVal.toFixed(2)}%${depBanks ? ` (${depBanks} NH)` : ''}` : '—',
        threshold: 'Giảm thêm khi CPI và Liên ngân hàng đã đạt ngưỡng',
        status: dep12MVal === null ? 'WAIT' : depReady ? 'PASS' : 'FAIL',
        statusText: dep12MVal === null ? 'Chờ dữ liệu' : depReady ? 'Đủ điều kiện giảm' : 'Chờ CPI & Liên NH',
      },
    ] as const;

    return { totalPassed, signals };
  }, [globalMacro, cpiYoy, dailyFresh, daily, savedNhnnFresh, lastSavedNhnn, short1WFresh, short1W, onRate, depositRate, vnLive]);

  return (
    <div className="space-y-4">
      {/* ── 0. Quyết định chính (thu gọn 1 thanh) + Tỷ trọng Lợi nhuận × Vốn ── */}
      <div className="space-y-2">
        <BuyTimingPanel />
        <SixFactorsPanel />
        <CapitalContextPanel />
      </div>

      {/* ── Chu kỳ theo dòng tiền xoay tua giữa các nhóm ngành (cẩm nang 2020–2026) ── */}
      <RotationCyclePanel
        data={rotation}
        failed={rotationFailed}
        wheelPhase={detectedActivePhaseKey}
        wheelPhaseName={CYCLE_PHASES[detectedActivePhaseKey].title.toLowerCase()}
      />

      {/* ── 1. Vòng Tròn Vĩ Mô & Ngưỡng Chuyển Pha (Gọn trong 1 màn hình) ── */}
      <div className="p-4 sm:p-5 rounded-2xl bg-zinc-950/95 border border-zinc-800/80 relative overflow-hidden space-y-4">
        {/* Slim Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-zinc-800/80">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-zinc-100 tracking-tight">
                Vòng Tròn Vĩ Mô &amp; Ngưỡng Chuyển Pha
              </h2>
              <span
                className="px-2 py-0.5 rounded text-[11px] font-mono font-bold border"
                style={{
                  color: detectedCfg.color,
                  borderColor: `${detectedCfg.color}50`,
                  backgroundColor: `${detectedCfg.color}15`,
                }}
              >
                {detectedCfg.title} · {phaseScores[detectedActivePhaseKey].score}đ
              </span>
              {nearPhaseKey && (
                <span className="font-mono text-amber-300 text-[10px] bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                  Giao thoa với {CYCLE_PHASES[nearPhaseKey].title}
                </span>
              )}
              {pinnedPhase && (
                <button
                  onClick={() => setPinnedPhase(null)}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 cursor-pointer"
                >
                  Bỏ ghim ✕
                </button>
              )}
            </div>

            {/* Single-line real macro numbers strip (unified VIRA overnight rate) */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono text-zinc-400 tabular-nums">
              <span>GDP +{nf(gdpGrowth)}% ({gdpPeriodText})</span>
              <span className="text-zinc-700">•</span>
              <span>CPI {nf(cpiYoy)}%</span>
              <span className="text-zinc-700">•</span>
              <span>TPCP 10N {bond10Y !== null ? `${bond10Y.toFixed(2)}%` : '—'}</span>
              <span className="text-zinc-700">•</span>
              <span>Liên NH {shortTermLabel} {nf(overnightRate)}%</span>
              <span className="text-zinc-700">•</span>
              <span>USD {usdSell > 0 ? `${usdSell.toLocaleString('vi-VN')}đ` : '—'}</span>
              <span className="text-zinc-700">•</span>
              <span>Fed {fed ? `${fed.effr}%` : '—'}</span>
            </div>

            {(staleNotes.length > 0 || missingInputs.length > 0) && (
              <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono">
                {staleNotes.length > 0 && <span className="text-amber-300/90">⚠ Số liệu cũ: {staleNotes.join(' · ')}</span>}
                {missingInputs.length > 0 && <span className="text-rose-300/90">⚠ Thiếu: {missingInputs.join(', ')}</span>}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowCycleGuide(!showCycleGuide)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-mono transition-colors cursor-pointer ${
                showCycleGuide
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
              }`}
            >
              <Info className="w-3.5 h-3.5 text-emerald-400" />
              <span>Cơ chế chấm điểm</span>
            </button>
            <button
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-emerald-400 hover:border-emerald-500/40 transition-colors cursor-pointer disabled:opacity-50"
              title="Làm mới dữ liệu vĩ mô"
            >
              <ArrowsClockwise className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-emerald-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* ── Macro Cycle Direction & Reversal Explanation Banner (Collapsible) ── */}
        <AnimatePresence>
          {showCycleGuide && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.25 }}
              className="relative z-10 mt-4 p-4 sm:p-5 rounded-2xl bg-zinc-900/95 border border-emerald-500/30 text-xs space-y-3 shadow-xl overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span className="font-mono font-bold text-emerald-400 uppercase tracking-wider text-xs">
                    CƠ CHẾ PHÂN TÍCH CHU KỲ VĨ MÔ & BỘ LỌC CHỐNG NHIỄU THỊ TRƯỜNG
                  </span>
                </div>
                <button
                  onClick={() => setShowCycleGuide(false)}
                  className="px-2 py-0.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 text-xs font-mono transition-colors cursor-pointer"
                >
                  Đóng ✕
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1 text-zinc-300">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-cyan-400 font-mono font-bold text-[11px]">
                    <ArrowsClockwise className="w-3.5 h-3.5" />
                    <span>1. Chu Kỳ Chuẩn (Dài Hạn) ↻</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed font-sans">
                    Theo mô hình chuẩn mực (Fidelity & Merrill Lynch Clock), chu kỳ kinh tế vĩ mô kéo dài <strong className="text-zinc-200">nhiều quý đến nhiều năm</strong>, vận hành <strong className="text-zinc-200">thuận chiều kim đồng hồ (↻)</strong>:
                  </p>
                  <p className="font-mono text-[10px] text-emerald-400 bg-zinc-900/80 px-2 py-1 rounded border border-zinc-800">
                    Phục Hồi Sớm ➔ Tăng Trưởng ➔ Cuối Chu Kỳ ➔ Suy Thoái ➔ Phục Hồi
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-emerald-400 font-mono font-bold text-[11px]">
                    <Globe className="w-3.5 h-3.5" />
                    <span>2. Mỏ Neo Vĩ Mô Thực Tế</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed font-sans">
                    Pha chu kỳ do <strong className="text-zinc-200">6 trụ cột vĩ mô</strong> quyết định: xu hướng GDP và CPI (đồng hồ đầu tư), lãi suất NHNN ({nf(refRate)}%), tỷ giá USD/VND 1 tháng, đường cong lợi suất VN (TPCP 10 năm − liên ngân hàng), và <strong className="text-zinc-200">Fed &amp; thế giới</strong> (Fed thắt chặt hay nới, chênh lệch lãi suất VND − USD, DXY).
                  </p>
                  <p className="text-[10px] text-zinc-400 leading-relaxed font-sans">
                    Không dùng biến động giá hằng ngày để chấm pha, nên vòng tròn chỉ đổi khi số liệu vĩ mô thực sự đổi; số liệu quá hạn sẽ được cảnh báo.
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-amber-400 font-mono font-bold text-[11px]">
                    <Sparkle className="w-3.5 h-3.5" />
                    <span>3. Xung Lực Ngành (RS Rating)</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed font-sans">
                    Xung lực giá ngành <strong className="text-zinc-200">không tính vào điểm pha</strong>, chỉ để đối chiếu: thị trường có đang xác nhận pha vĩ mô hay không.
                  </p>
                  <p className="text-[10px] text-zinc-400 leading-relaxed font-sans">
                    Khi hai pha chênh nhau <strong className="text-amber-300">không quá 3 điểm</strong>, vòng tròn ghi rõ &ldquo;giao thoa&rdquo; thay vì khẳng định một pha.
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── 2. Interactive Precision Cycle Wheel & Shift Hub (Balanced 2-Column Layout) ───────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column (5 Cols): Compass Wheel + 2x2 Interactive Phase Score Pills */}
          <div className="lg:col-span-5 flex flex-col gap-3.5 p-4 rounded-2xl bg-zinc-950/90 border border-zinc-800/80 lg:sticky lg:top-24">
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-800/80 gap-2">
              <div className="flex items-center gap-2">
                <Sparkle className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-mono font-bold text-zinc-200">LA BÀN 4 PHA KINH TẾ</span>
              </div>
              <span suppressHydrationWarning className="text-[10px] font-mono text-zinc-400 tabular-nums">
                {isClient && lastUpdated ? `Cập nhật ${lastUpdated.toLocaleTimeString('vi-VN')}` : '—'}
              </span>
            </div>

            {/* Circular Dial Interactive Graphic (Fit dimension, no vertical dead space) */}
            <div className="relative flex items-center justify-center py-1">
              <div className="relative w-[280px] h-[280px] sm:w-[320px] sm:h-[320px] flex items-center justify-center">
                {/* Decorative orbit ring */}
                <div className="absolute inset-0 rounded-full border border-dashed border-zinc-800/80 animate-[spin_100s_linear_infinite] pointer-events-none" />
                <div className="absolute inset-2 rounded-full border border-zinc-800/50 pointer-events-none" />

                {/* SVG Precision Donut Dial */}
                <svg viewBox="0 0 400 400" className="w-full h-full overflow-visible">
                  <defs>
                    <filter id="glowCyan" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="rgba(6,182,212,0.6)" />
                    </filter>
                    <filter id="glowEmerald" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="rgba(16,185,129,0.6)" />
                    </filter>
                    <filter id="glowAmber" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="rgba(245,158,11,0.6)" />
                    </filter>
                    <filter id="glowRose" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="rgba(244,63,94,0.6)" />
                    </filter>
                  </defs>

                  {/* 4 Precision Donut Quadrants */}
                  {QUADRANTS.map((quad) => {
                    const p = CYCLE_PHASES[quad.key];
                    const isHovered = hoveredPhase === quad.key;
                    const isActive = activePhaseKey === quad.key;
                    const dPath = describeDonutSegment(200, 200, 80, 175, quad.startAngle, quad.endAngle);

                    const filterMap: Record<CyclePhaseKey, string> = {
                      recovery: 'url(#glowCyan)',
                      expansion: 'url(#glowEmerald)',
                      late: 'url(#glowAmber)',
                      recession: 'url(#glowRose)',
                    };

                    return (
                      <g
                        key={quad.key}
                        className="cursor-pointer transition-all duration-200"
                        onMouseEnter={() => setHoveredPhase(quad.key)}
                        onMouseLeave={() => setHoveredPhase(null)}
                        onClick={() => setPinnedPhase(pinnedPhase === quad.key ? null : quad.key)}
                      >
                        <path
                          d={dPath}
                          fill={p.color}
                          fillOpacity={isActive ? (isHovered ? 0.45 : 0.32) : 0.12}
                          stroke={p.color}
                          strokeWidth={isActive ? (isHovered ? 3 : 2.5) : 1}
                          className="transition-all duration-200"
                          style={{
                            filter: isActive ? filterMap[quad.key] : undefined,
                          }}
                        />

                        {/* Quadrant short text arc preview */}
                        {(() => {
                          const labelPos = polarToCartesian(200, 200, 128, quad.labelAngle);
                          return (
                            <text
                              x={labelPos.x}
                              y={labelPos.y}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill={isActive ? p.color : '#a1a1aa'}
                              fontSize={isActive ? '11' : '10'}
                              fontWeight="bold"
                              fontFamily="monospace"
                              className="pointer-events-none select-none transition-all duration-200"
                            >
                              {quad.shortTitle}
                            </text>
                          );
                        })()}
                      </g>
                    );
                  })}

                  {/* ── 4 Clockwise Directional Transition Chevrons (Định hướng xuôi kim đồng hồ) ── */}
                  {/* 0 deg / Top Gap: Recession -> Recovery (Pointing Right) */}
                  <g transform="translate(200, 72)">
                    <path d="M -5 -4 L 0 0 L -5 4" fill="none" stroke="#06b6d4" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
                  </g>
                  {/* 90 deg / Right Gap: Recovery -> Expansion (Pointing Down) */}
                  <g transform="translate(328, 200)">
                    <path d="M -4 -5 L 0 0 L 4 -5" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
                  </g>
                  {/* 180 deg / Bottom Gap: Expansion -> Late (Pointing Left) */}
                  <g transform="translate(200, 328)">
                    <path d="M 5 -4 L 0 0 L 5 4" fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
                  </g>
                  {/* 270 deg / Left Gap: Late -> Recession (Pointing Up) */}
                  <g transform="translate(72, 200)">
                    <path d="M -4 5 L 0 0 L 4 5" fill="none" stroke="#f43f5e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
                  </g>

                  {/* Inner Circular Boss Boundary */}
                  <circle cx="200" cy="200" r="78" fill="#09090b" stroke="#27272a" strokeWidth="2.5" />

                  {/* ── FIXED COMPASS NEEDLE (Permanently points to DETECTED MACRO PHASE with Shortest-Path Forward Rotation) ── */}
                  <g
                    className="pointer-events-none transition-transform duration-1000 ease-out"
                    style={{
                      transformOrigin: '200px 200px',
                      transform: `rotate(${needleDisplayAngle}deg)`,
                    }}
                  >
                    {/* Shadow underneath */}
                    <line x1="200" y1="200" x2="200" y2="40" stroke="rgba(0,0,0,0.7)" strokeWidth="6" strokeLinecap="round" />
                    {/* Main needle shaft */}
                    <line x1="200" y1="200" x2="200" y2="44" stroke={detectedCfg.color} strokeWidth="3.5" strokeLinecap="round" />
                    {/* Arrowhead polygon pointing outward */}
                    <polygon points="193,52 207,52 200,34" fill={detectedCfg.color} />
                    {/* Pulsing focal beacon at tip */}
                    <circle cx="200" cy="38" r="4" fill={detectedCfg.color} className="animate-pulse" />
                    {/* Center brass pivot */}
                    <circle cx="200" cy="200" r="10" fill={detectedCfg.color} />
                    <circle cx="200" cy="200" r="4" fill="#09090b" />
                  </g>
                </svg>

                {/* Center Core HUD Label (Opaque dark glass, zero overlapping lines) */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-[140px] h-[140px] rounded-full bg-zinc-950/95 border-2 border-zinc-800 shadow-2xl flex flex-col items-center justify-center p-2.5 text-center backdrop-blur-xl">
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      <span className="text-[8px] font-mono text-zinc-400 font-bold uppercase tracking-wider">
                        PHA THỰC TẾ
                      </span>
                    </div>
                    <span
                      className="text-[11px] font-mono font-black uppercase leading-tight px-1"
                      style={{ color: detectedCfg.color }}
                    >
                      {detectedCfg.title}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-emerald-400 mt-1">
                      {phaseScores[detectedActivePhaseKey].score} điểm
                    </span>
                    <span className="text-[9px] font-mono text-zinc-400 mt-0.5">
                      Nhóm dẫn vs VNI 6T:{' '}
                      {phaseScores[detectedActivePhaseKey].count
                        ? `${phaseScores[detectedActivePhaseKey].avgRs > 0 ? '+' : ''}${String(phaseScores[detectedActivePhaseKey].avgRs).replace('.', ',')}%`
                        : '--'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 4 Interactive Phase Pills with Quantitative Scores */}
            <div className="grid grid-cols-2 gap-2 w-full mt-1">
              {QUADRANTS.map((quad) => {
                const p = CYCLE_PHASES[quad.key];
                const isActive = activePhaseKey === quad.key;
                const isDetected = detectedActivePhaseKey === quad.key;
                const isPinned = pinnedPhase === quad.key;
                const pData = phaseScores[quad.key];

                return (
                  <button
                    key={quad.key}
                    onMouseEnter={() => setHoveredPhase(quad.key)}
                    onMouseLeave={() => setHoveredPhase(null)}
                    onClick={() => setPinnedPhase(pinnedPhase === quad.key ? null : quad.key)}
                    className={`px-3 py-2 rounded-xl text-left font-mono transition-all border cursor-pointer ${
                      isActive
                        ? `${p.bgLight} ${p.borderLight} text-zinc-100 shadow-md`
                        : 'bg-zinc-900/60 border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/90'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold block" style={{ color: isActive ? p.color : undefined }}>
                        {p.title}
                      </span>
                      <div className="flex items-center gap-1">
                        {isPinned && (
                          <span className="text-[8px] px-1 rounded bg-zinc-800 text-zinc-300 font-bold">Ghim</span>
                        )}
                        {isDetected && (
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" title="Kim chỉ thực tế" />
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-[9px] text-zinc-500 block truncate">{quad.sub}</span>
                      <span className="text-[9px] font-mono font-bold text-zinc-200">
                        {pData.score} điểm
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[8px] text-zinc-500 font-mono mt-0.5">
                      <span>Nhóm dẫn vs VNI 6T</span>
                      <span className={`font-medium ${pData.avgRs > 0 ? 'text-emerald-400' : 'text-zinc-400'}`}>
                        {pData.count ? `${pData.avgRs > 0 ? '+' : ''}${String(pData.avgRs).replace('.', ',')}%` : 'không có'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column (7 Cols): Unified 3-Part Actionable Summary */}
          <div className="lg:col-span-7 rounded-2xl bg-zinc-950/90 border border-zinc-800/80 p-4 sm:p-5 flex flex-col justify-between gap-4">
            {/* 1. Thanh tiến trình chung */}
            <CycleShiftPanel
              inputs={cycleInputs}
              context={shiftContext}
              names={{
                recovery: CYCLE_PHASES.recovery.title,
                expansion: CYCLE_PHASES.expansion.title,
                late: CYCLE_PHASES.late.title,
                recession: CYCLE_PHASES.recession.title,
              }}
              colors={{
                recovery: CYCLE_PHASES.recovery.color,
                expansion: CYCLE_PHASES.expansion.color,
                late: CYCLE_PHASES.late.color,
                recession: CYCLE_PHASES.recession.color,
              }}
            />

            {/* 2. Hành động cần làm */}
            <div className="pt-4 border-t border-zinc-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ChartLineUp className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h3 className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide">
                    Hành Động Cần Làm
                  </h3>
                </div>
                <span
                  className="px-2 py-0.5 rounded text-[10px] font-mono font-bold border"
                  style={{
                    color: activeCfg.color,
                    borderColor: `${activeCfg.color}50`,
                    backgroundColor: `${activeCfg.color}14`,
                  }}
                >
                  {activePhaseKey !== detectedActivePhaseKey
                    ? `Đang xem thử: ${activeCfg.title}`
                    : activeCfg.title}
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-zinc-200 leading-relaxed">
                {activeCfg.minerviniStrategy}
              </p>

              <div className="flex flex-wrap gap-2">
                {activeCfg.priorityAssets.map((item) => {
                  const isOverweight = item.status === 'overweight';
                  return (
                    <div
                      key={item.asset}
                      className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono tabular-nums ${
                        isOverweight
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                          : 'bg-zinc-900/70 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      <span className="font-sans font-medium">{item.asset}</span>
                      <span
                        className={`font-bold ${
                          isOverweight ? 'text-emerald-400' : 'text-zinc-500'
                        }`}
                      >
                        {item.weight}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Nhóm đang hưởng lợi theo RS 6 tháng (dữ liệu thật) + kỳ vọng theo pha (lý thuyết, có ✓/✗) */}
            <div className="pt-4 border-t border-zinc-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TrendUp className="w-4 h-4 text-emerald-400 shrink-0" weight="bold" />
                  <h3 className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide">Nhóm ngành hưởng lợi</h3>
                </div>
                <span className="text-[10px] font-mono text-zinc-400">Số: hơn/kém VN-Index 6 tháng · bấm để lọc</span>
              </div>

              {!rotation ? (
                <p className="text-xs text-zinc-500">{rotationFailed ? 'Chưa lấy được RS các nhóm.' : 'Đang tính RS các nhóm…'}</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(
                      [
                        ['Mạnh nhất 6 tháng (đang hưởng lợi)', rotation.rotation.sectors.slice(0, RS_TOP_N), 'text-emerald-400', 'border-emerald-500/40 bg-emerald-500/10'],
                        ['Yếu nhất 6 tháng', rotation.rotation.sectors.slice(-RS_TOP_N).reverse(), 'text-rose-400', 'border-rose-500/30 bg-rose-500/5'],
                      ] as const
                    ).map(([title, list, tone, chipTone]) => (
                      <div key={title} className="p-3 rounded-xl bg-zinc-900/45 border border-zinc-800/80 space-y-2">
                        <div className={`text-[11px] font-mono font-bold ${tone}`}>
                          {title}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {list.map((g) => (
                            <button
                              key={g.label}
                              type="button"
                              title={`${g.symbols.join(', ')} · bấm để lọc ngành ${g.sector}`}
                              onClick={() => onSelectSector?.(g.sector)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs text-zinc-100 cursor-pointer ${chipTone}`}
                            >
                              <span className="font-medium">{g.label}</span>
                              <span className={`font-mono text-[10px] font-bold tabular-nums ${tone}`}>
                                {g.rs > 0 ? '+' : ''}
                                {g.rs.toFixed(1).replace('.', ',')}%
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {rotation.rotation.sectors[0].rs < 0 && (
                    <p className="text-[11px] text-amber-300">Hiện không nhóm nào hơn VN-Index trong 6 tháng: nhóm mạnh nhất chỉ là giảm ít hơn.</p>
                  )}
                  <div className="p-3 rounded-xl bg-zinc-900/30 border border-zinc-800/60 space-y-1.5">
                    <div className="text-[11px] font-mono text-zinc-400">
                      Kỳ vọng theo pha <b style={{ color: activeCfg.color }}>{activeCfg.title.toLowerCase()}</b> (lý thuyết cẩm nang) · ✓ đang hơn VN-Index
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PLAYBOOK_SECTORS[activePhaseKey].lead.length === 0 && (
                        <span className="text-xs text-zinc-400">Không nhóm nào dẫn dắt: ưu tiên tiền mặt, giảm margin.</span>
                      )}
                      {PLAYBOOK_SECTORS[activePhaseKey].lead.map((chip) => {
                        const v = chipRs(chip);
                        return (
                          <button
                            key={chip.label}
                            type="button"
                            title={`${chip.symbols.join(', ')} · bấm để lọc ngành ${chip.sector}`}
                            onClick={() => onSelectSector?.(chip.sector)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-800 bg-zinc-900/60 text-xs text-zinc-300 cursor-pointer hover:border-zinc-600"
                          >
                            <span className={v !== null && v > 0 ? 'text-emerald-400' : 'text-rose-400'}>{v !== null && v > 0 ? '✓' : '✗'}</span>
                            <span>{chip.label}</span>
                            <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                              {v === null ? '--' : `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-[10px] text-zinc-500">
                    Kiểm chứng 2017–2026: 2 nhóm RS 6 tháng cao nhất hơn 2 nhóm thấp nhất khoảng 4,9 điểm % trong quý sau đó (8/10 năm). Chỉ để chọn
                    nhóm cần xem kỹ, không phải tín hiệu mua.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ── 3. Collapsible Deep-Dive & Audit Drawer (Default Closed) ──────── */}
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/80 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDeepDive((prev) => !prev)}
            className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-zinc-900/50 transition-colors cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="font-bold text-zinc-200">
                Chi tiết &amp; Kiểm toán số liệu:
              </span>
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300 tabular-nums">
                Đảo chiều lãi suất {rateReversal.totalPassed}/5
              </span>
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300">
                Đường cong VN: {yieldCurveData.slopeLabel.split(' (')[0]}
              </span>
              <span className="text-[11px] text-zinc-400">
                · Điểm 6 trụ cột &amp; 15 nguồn dữ liệu thật
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400">
              <span>{showDeepDive ? 'Thu gọn' : 'Mở xem chi tiết'}</span>
              {showDeepDive ? <CaretUp className="w-3.5 h-3.5" /> : <CaretDown className="w-3.5 h-3.5" />}
            </span>
          </button>

          {showDeepDive && (
            <div className="border-t border-zinc-800/80 p-4 sm:p-5 space-y-5">
              {/* 5 Chỉ báo xác nhận lãi suất đảo chiều */}
              <div className="rounded-xl bg-zinc-950/90 border border-zinc-800/80 overflow-hidden">
                <div className="px-4 py-3 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-mono font-bold text-zinc-100 uppercase">
                      5 Chỉ Báo Xác Nhận Lãi Suất Đảo Chiều (Chuỗi Truyền Dẫn Vĩ Mô)
                    </h4>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Giá năng lượng → Lạm phát → Liên ngân hàng → Huy động → Cho vay (Ngưỡng tham khảo VPBankS · 100% số liệu thật)
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold tabular-nums ${
                      rateReversal.totalPassed >= 4
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        : rateReversal.totalPassed >= 2
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                    }`}
                  >
                    {rateReversal.totalPassed}/5 điều kiện đạt ngưỡng
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="bg-zinc-900/70 text-zinc-400 text-[10px] uppercase border-b border-zinc-800/80">
                      <tr>
                        <th className="py-2.5 px-4">Tín hiệu</th>
                        <th className="py-2.5 px-4">Mức hiện tại</th>
                        <th className="py-2.5 px-4">Ngưỡng xác nhận</th>
                        <th className="py-2.5 px-4 text-right">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900">
                      {rateReversal.signals.map((sig) => (
                        <tr key={sig.name} className="hover:bg-zinc-900/40 transition-colors">
                          <td className="py-2.5 px-4 font-bold text-zinc-200">{sig.name}</td>
                          <td className="py-2.5 px-4 text-zinc-100 font-semibold tabular-nums">{sig.current}</td>
                          <td className="py-2.5 px-4 text-zinc-400 font-sans text-[11px]">{sig.threshold}</td>
                          <td className="py-2.5 px-4 text-right">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${
                                sig.status === 'PASS'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                  : sig.status === 'PARTIAL'
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                  : sig.status === 'WAIT'
                                  ? 'bg-zinc-800 text-zinc-400 border-zinc-700'
                                  : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                              }`}
                            >
                              {sig.statusText}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 6 Macro Pillars + Yield Curve Visualizer + Score Matrix */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/80 space-y-3 text-xs font-mono">
                  <div className="flex items-center justify-between pb-1.5 border-b border-zinc-800/80">
                    <div className="flex items-center gap-1.5 text-emerald-400 font-bold text-[11px]">
                      <Globe className="w-3.5 h-3.5" />
                      <span>6 TRỤ CỘT &amp; ĐƯỜNG CONG LỢI SUẤT VN ({gdpPeriodText})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPillarsBreakdown(!showPillarsBreakdown)}
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-sans transition-colors cursor-pointer"
                    >
                      {showPillarsBreakdown ? 'Ẩn ma trận điểm' : 'Xem điểm 6 trụ cột'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10px]">
                    <div className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/70">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="flex items-center gap-1"><ChartLineUp className="w-3 h-3 text-emerald-400" />GDP (10%)</span>
                        <span className="text-emerald-400 font-bold">+{nf(gdpGrowth)}%</span>
                      </div>
                      <div className="text-[9px] text-zinc-400 mt-1 flex justify-between">
                        <span>Mục tiêu: {nf(gdpTarget)}%</span>
                        <span className="text-zinc-300 font-sans">
                          {gdpTrend === null ? '—' : growthDir === 1 ? `Tăng tốc (+${gdpTrend}đ)` : growthDir === -1 ? `Giảm tốc (${gdpTrend}đ)` : 'Đi ngang'}
                        </span>
                      </div>
                    </div>

                    <div className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/70">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="flex items-center gap-1"><Scales className="w-3 h-3 text-amber-400" />CPI (15%)</span>
                        <span className="text-zinc-200 font-bold">{nf(cpiYoy)}%</span>
                      </div>
                      <div className="text-[9px] text-zinc-400 mt-1 flex justify-between">
                        <span>Trần: &lt;{nf(cpiTarget)}%</span>
                        <span className="text-zinc-300 font-sans">
                          {cpiTrend === null ? '—' : `${inflDir === 1 ? 'Đang tăng' : inflDir === -1 ? 'Đang giảm' : 'Đi ngang'} (${cpiTrend >= 0 ? '+' : ''}${cpiTrend}đ/${cpiTrendMonths}T)`}
                        </span>
                      </div>
                    </div>

                    <div className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/70">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="flex items-center gap-1"><Bank className="w-3 h-3 text-cyan-400" />Vốn TPCP (25%)</span>
                        <span className="text-cyan-400 font-bold">{bond10Y !== null ? `${bond10Y.toFixed(2)}%` : `${nf(refRate)}%`}</span>
                      </div>
                      <div className="text-[9px] text-zinc-400 mt-1 flex justify-between">
                        <span>Điều hành: {nf(refRate)}%</span>
                        <span className="text-cyan-400/90 font-sans">{capitalDir === 'UP' ? 'Vốn nới lỏng' : capitalDir === 'DOWN' ? 'Vốn thắt chặt' : 'Vốn đi ngang'}</span>
                      </div>
                    </div>

                    <div className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/70">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="flex items-center gap-1"><CurrencyCircleDollar className="w-3 h-3 text-emerald-400" />Tỷ giá (12%)</span>
                        <span className="text-zinc-200 font-bold">{usdSell > 0 ? usdSell.toLocaleString('vi-VN') : '—'}</span>
                      </div>
                      <div className="text-[9px] text-zinc-400 mt-1 flex justify-between">
                        <span>1T: {usdVnd1MPct === null ? '—' : `${usdVnd1MPct >= 0 ? '+' : ''}${usdVnd1MPct}%`}</span>
                        <span className="text-zinc-300 font-sans">{usdVnd1MPct === null ? 'Chưa có' : fxStressed ? 'Áp lực' : 'Ổn định'}</span>
                      </div>
                    </div>

                    <div className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/70">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="flex items-center gap-1"><Waveform className="w-3 h-3 text-emerald-400" />Đường cong (20%)</span>
                        <span className={`font-bold ${!Number.isFinite(yieldCurveData.spread) ? 'text-zinc-400' : yieldCurveData.spread >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {Number.isFinite(yieldCurveData.spread) ? `${yieldCurveData.spread >= 0 ? '+' : ''}${yieldCurveData.spread}%` : '—'}
                        </span>
                      </div>
                      <div className="text-[9px] text-zinc-400 mt-1 flex justify-between">
                        <span>{longLabel === 'TPCP 10 năm' ? 'TPCP 10N − VIRA' : '12T − VIRA'}</span>
                        <span className="text-zinc-300 font-sans">{yieldCurveData.slopeLabel.split(' (')[0]}</span>
                      </div>
                    </div>

                    <div className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/70">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="flex items-center gap-1"><ShieldCheck className="w-3 h-3 text-cyan-400" />Fed &amp; Thế giới (18%)</span>
                        <span className="text-cyan-400 font-bold">{fed ? `Fed ${fed.effr}%` : '—'}</span>
                      </div>
                      <div className="text-[9px] text-zinc-400 mt-1 flex justify-between gap-2">
                        <span>DXY {nf(globalMacro.dxy)}</span>
                        <span className="text-zinc-300 font-sans">
                          {fedStance === 'tightening' ? 'Fed thắt chặt' : fedStance === 'easing' ? 'Fed nới lỏng' : fedStance === 'hold' ? 'Fed giữ nguyên' : 'Chưa có'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Yield Curve Mini Chart */}
                  <div className="p-2.5 rounded-lg bg-zinc-950/90 border border-zinc-800/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-zinc-300 flex items-center gap-1">
                        <Waveform className="w-3.5 h-3.5 text-emerald-400" />
                        KỲ HẠN LÃI SUẤT TRONG NƯỚC
                      </span>
                      <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ${yieldCurveData.slopeBadge}`}>
                        {yieldCurveData.slopeLabel}
                      </span>
                    </div>
                    <div className="flex items-end justify-between gap-2 h-14 px-1 pt-2">
                      {yieldCurveData.points.map((pt) => {
                        const maxR = 7.0;
                        const minR = 2.0;
                        const hPct = Math.max(20, Math.min(100, Math.round(((pt.rate - minR) / (maxR - minR)) * 100)));
                        const is10Y = pt.term === '10Y';
                        return (
                          <div key={pt.term} className="flex-1 flex flex-col items-center gap-1">
                            <span className="text-[9px] font-mono font-bold text-zinc-200">{pt.rate}%</span>
                            <div className="w-full bg-zinc-900 rounded-t h-8 flex items-end justify-center p-0.5">
                              <div
                                style={{ height: `${hPct}%` }}
                                className={`w-full rounded-t transition-all duration-700 ${is10Y ? 'bg-emerald-400' : 'bg-cyan-500/70'}`}
                              />
                            </div>
                            <span className="text-[9px] font-mono text-zinc-400 font-bold">{pt.term}</span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="text-[9px] text-zinc-400 leading-tight pt-1 border-t border-zinc-800/60 font-sans">
                      {yieldCurveData.slopeDesc}
                    </div>
                  </div>

                  {showPillarsBreakdown && (
                    <div className="p-2.5 rounded-lg bg-zinc-950 border border-zinc-800 space-y-1 text-[9px] font-mono">
                      <div className="flex justify-between pb-1 border-b border-zinc-800 text-zinc-400 font-bold">
                        <span>TRỤ CỘT ĐỊNH LƯỢNG</span>
                        <span>PHỤC HỒI | MỞ RỘNG | CUỐI | SUY THOÁI</span>
                      </div>
                      <div className="flex justify-between"><span className="text-zinc-400">1. Xu hướng GDP (10%):</span><span>{macroPillarScores.recovery.gdp} | {macroPillarScores.expansion.gdp} | {macroPillarScores.late.gdp} | {macroPillarScores.recession.gdp}</span></div>
                      <div className="flex justify-between"><span className="text-zinc-400">2. Xu hướng CPI (15%):</span><span>{macroPillarScores.recovery.cpi} | {macroPillarScores.expansion.cpi} | {macroPillarScores.late.cpi} | {macroPillarScores.recession.cpi}</span></div>
                      <div className="flex justify-between"><span className="text-zinc-400">3. Chiều vốn TPCP (25%):</span><span>{macroPillarScores.recovery.rate} | {macroPillarScores.expansion.rate} | {macroPillarScores.late.rate} | {macroPillarScores.recession.rate}</span></div>
                      <div className="flex justify-between"><span className="text-zinc-400">4. Tỷ giá USD/VND (12%):</span><span>{macroPillarScores.recovery.fx} | {macroPillarScores.expansion.fx} | {macroPillarScores.late.fx} | {macroPillarScores.recession.fx}</span></div>
                      <div className="flex justify-between"><span className="text-zinc-400">5. Đường cong VN (20%):</span><span>{macroPillarScores.recovery.yield} | {macroPillarScores.expansion.yield} | {macroPillarScores.late.yield} | {macroPillarScores.recession.yield}</span></div>
                      <div className="flex justify-between"><span className="text-zinc-400">6. Fed &amp; thế giới (18%):</span><span>{macroPillarScores.recovery.global} | {macroPillarScores.expansion.global} | {macroPillarScores.late.global} | {macroPillarScores.recession.global}</span></div>
                      <div className="flex justify-between pt-1 border-t border-zinc-800 font-bold text-emerald-400">
                        <span>ĐIỂM PHA (100% vĩ mô):</span>
                        <span>{macroPillarScores.recovery.composite} | {macroPillarScores.expansion.composite} | {macroPillarScores.late.composite} | {macroPillarScores.recession.composite}</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 15-Row Verified Raw Data Inputs Audit Table */}
                <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/80 space-y-1.5 text-[10px] font-mono">
                  <div className="text-[11px] font-bold text-emerald-400 pb-1.5 border-b border-zinc-800">
                    DỮ LIỆU ĐẦU VÀO THỰC TẾ &amp; NGUỒN KIỂM CHỨNG
                  </div>
                  {[
                    ['GDP (so cùng kỳ)', `${nf(gdpGrowth)}%${gdpTrend !== null ? ` (${gdpTrend >= 0 ? '+' : ''}${gdpTrend}đ vs quý trước)` : ''}`, gdpLive ? fmtUpd(gdpLive) : gdpPeriodText, gdpLive ? 'GSO qua TradingView' : 'Lưu sẵn'],
                    ['CPI (so cùng kỳ)', `${nf(cpiYoy)}%${cpiTrend !== null ? ` (${cpiTrend >= 0 ? '+' : ''}${cpiTrend}đ/${cpiTrendMonths}T)` : ''}`, cpiLive ? fmtUpd(cpiLive) : String(latestCpi?.period ?? '—'), cpiLive ? 'GSO qua TradingView' : 'Lưu sẵn'],
                    ['Lãi suất điều hành NHNN', `${nf(refRate)}%`, vnLive?.policyRate ? fmtUpd(vnLive.policyRate) : '—', vnLive?.policyRate ? 'NHNN qua TradingView' : 'Lưu sẵn'],
                    [`Liên NH ${shortTermLabel} (đã dùng)`, `${nf(overnightRate)}%`, shortTermDate, shortTermSource],
                    ['Liên NH kỳ hạn dài (tham khảo)', `${nf(onRate)}%`, vnLive?.interbankRate ? fmtUpd(vnLive.interbankRate) : '—', 'TradingView VNINBR'],
                    ['NHNN thị trường mở (OMO)', omoText, daily?.sessionDate ?? savedNhnnDateText, 'VIRA (thực tế)'],
                    ['Huy động 12T (trung vị)', `${nf(depositRate)}%${vnLive?.deposit12M ? ` · ${vnLive.deposit12M.banks} NH` : ''}`, vnLive?.deposit12M?.updatedAt ?? '—', vnLive?.deposit12M ? vnLive.deposit12M.source.split(',')[0] : 'Lưu sẵn'],
                    ['TPCP VN 5 / 10 năm', bond10Y !== null ? `${bond5Y?.toFixed(2) ?? '—'}% / ${bond10Y.toFixed(2)}%` : '—', vnLive?.bond10Y ? fmtUpd(vnLive.bond10Y) : '—', 'TradingView'],
                    ['USD/VND', `${usdSell > 0 ? usdSell.toLocaleString('vi-VN') : '—'}${usdVnd1MPct !== null ? ` (${usdVnd1MPct >= 0 ? '+' : ''}${usdVnd1MPct}%/1T)` : ''}`, 'Trực tiếp', 'Liên ngân hàng'],
                    ['Fed funds (EFFR)', fed ? `${fed.effr}% · khung ${fed.targetLow}–${fed.targetHigh}%` : '—', fed?.effrDate ?? '—', 'NY Fed'],
                    ['Fed đổi lãi suất 6T', fed ? (fed.moves.length ? fed.moves.map((m) => `${m.date}: ${m.from}→${m.to}%`).join(', ') : 'Giữ nguyên') : '—', fed?.effrDate ?? '—', 'FOMC'],
                    ['Kỳ vọng Fed (futures)', fed?.futuresImplied != null ? `${fed.futuresImplied}%${fedFuturesGap !== null ? ` (${fedFuturesGap >= 0 ? '+' : ''}${fedFuturesGap}đ vs EFFR)` : ''}` : '—', 'Trực tiếp', 'CME ZQ (Yahoo)'],
                    ['Chênh VND − USD', vndUsdGap === null ? '—' : `${vndUsdGap >= 0 ? '+' : ''}${vndUsdGap}%`, 'Tính', `Liên NH ${shortTermLabel} − EFFR`],
                    ['DXY / US10Y / VIX', `${nf(globalMacro.dxy)} / ${nf(globalMacro.us10Y)}% / ${nf(globalMacro.vix)}`, 'Trực tiếp', 'Yahoo Finance'],
                    ['Dầu Brent / Core CPI Mỹ', `${Number.isFinite(globalMacro.brent) ? `${globalMacro.brent.toFixed(2)} USD` : '—'} / ${globalMacro.usCoreCpi !== null ? `${globalMacro.usCoreCpi.toFixed(2)}%` : '—'}`, 'Trực tiếp', 'Yahoo / TradingView'],
                  ].map(([label, value, period, src]) => (
                    <div key={label} className="flex justify-between gap-2 py-0.5 border-b border-zinc-900/70 last:border-0">
                      <span className="text-zinc-400 shrink-0">{label}</span>
                      <span className="text-right text-zinc-200">
                        {value} <span className="text-zinc-500">· {period} · {src}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
