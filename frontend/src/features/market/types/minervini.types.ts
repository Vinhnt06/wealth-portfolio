import type { StageSub, StageEvidence } from '../utils/stageEngine';
import type { CycleContext } from '../utils/wyckoffContext';
import type { Decision } from '../utils/decisionEngine';
import type { DecisionEvidence } from '../utils/decisionEvidence';
import type { FundamentalsResult } from '../utils/fundamentalsEngine';
import type { SectorTone } from '../utils/sectorStrength';

export interface MinerviniCriterion {
  id: number;
  label: string;
  description: string;
  passed: boolean;
  value: string;
  comparisonValue?: string;
}

export interface WyckoffCriterion {
  id: number;
  label: string;
  passed: boolean;
  value: string;
}

export interface WyckoffDiagnosis {
  phase: 'Phase A' | 'Phase B' | 'Phase C' | 'Phase D' | 'Phase E';
  phaseIndex: number; // 0..4
  phaseName: string;
  passedCount: number;
  totalCount: number;
  actionAdvice: string;
  isBuyPhase?: boolean;
  /** Có tín hiệu Wyckoff nhưng bị chặn vì chưa đạt Trend Template 8/8 */
  buyBlocked?: boolean;
  buyBlockedReason?: string;
  buyPointCode?: 'NONE' | 'BUY_1_SPRING' | 'BUY_2_LPS' | 'BUY_3_BREAKOUT_BU' | 'HOLD_MARKUP';
  buyPointLabel?: string;
  buyPointDetail?: string;
  buyZonePrice?: string;
  stopLossPrice?: string;
  completedPhases?: string[]; // Danh sách các Phase đã hoàn thành tuần tự
  nextMilestone?: string;     // Mục tiêu / Cột mốc tiếp theo để chuyển sang Phase sau
  phaseProgressPct?: number;  // % tiến trình hoàn thành chu kỳ tích lũy (0 - 100%)
  baseWindow?: number;
  atr14Pct?: number;
  t2SosHeld?: boolean;
  criteria: WyckoffCriterion[];
}

export interface MinerviniStrategySignal {
  id: string;
  name: string;
  school: string;
  status: 'MUA' | 'BÁN' | 'ĐANG GIỮ';
  sessionsAgo: number;
  winRate: number;
  profitPct: number;
}

export interface MinerviniAnalysisResult {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  sectorRank?: string;
  sectorRS?: number;
  /** Thuận gió / Trung tính / Ngược gió — theo xếp hạng ngành 3 tháng */
  sectorStatus?: string;
  price: number;
  change: number;
  changePct: number;
  volume: number;
  sma50: number;
  sma150: number;
  sma200: number;
  sma200SlopeUp: boolean;
  high52W: number;
  low52W: number;
  distFrom52WHighPct: number;
  distFrom52WLowPct: number;
  rsRating: number;
  rsRank?: number;
  rsUniverseTotal?: number;
  stage: 1 | 2 | 3 | 4;
  stageName: string;
  /** Cơ sở phân loại Stage (độ dốc MA150, xu hướng trước đó, quy tắc đã kích hoạt) */
  stageInfo?: { sub: StageSub; rule: string; confirmed: boolean; evidence: StageEvidence | null };
  /** Wyckoff đặt trong bối cảnh Stage (chu kỳ, pha, dấu hiệu phân phối) */
  cycle?: CycleContext;
  /** Sức khỏe doanh nghiệp (thông tin; chưa kiểm chứng được tác động lên kết quả) */
  fundamentals?: FundamentalsResult | null;
  /** Vị thế ngành theo xếp hạng sức mạnh tương đối 3 tháng */
  sectorInfo?: { name: string; rank: number | null; total: number | null; tone: SectorTone; status: string | null };
  /** Cờ cảnh báo chất lượng khi Stage đã cho phép mua */
  /** Trạng thái thị trường & hệ số tỷ trọng mua (1 / 0,5 / 0) */
  marketState?: { state: 'FAVORABLE' | 'NEUTRAL' | 'UNFAVORABLE'; date: string; provisional: boolean; buySize: number } | null;
  qualityFlags?: string[];
  /** Quyết định hợp nhất Stage × Wyckoff */
  decision?: Decision & { evidence: DecisionEvidence; marketUp: boolean | null };
  passedCount: number;
  totalCount: number;
  isStage2Eligible: boolean;
  sma20?: number;
  rsi14?: number;
  distFromSMA20Pct?: number;
  criteria: MinerviniCriterion[];
  signals: MinerviniStrategySignal[];
  wyckoff?: WyckoffDiagnosis;
  aiRecommendation?: AIRecommendation;
}

export interface RsLeaderboardItem {
  symbol: string;
  rsRating: number;
  rank: number;
  totalStocks: number;
  rawScore: number;
  q1Perf: number;
  q2Perf: number;
  q3Perf: number;
  q4Perf: number;
  currentPrice: number;
  calculatedDate: string;
}

export interface HeatCriterion {
  id: string;
  label: string;
  currentValue: string;
  threshold: string;
  status: 'SAFE' | 'WARNING' | 'DANGER';
  note: string;
}

export interface HeatAnalysis {
  isOverextended: boolean;
  heatLevel: 'COOL' | 'WARM' | 'HOT' | 'OVERHEATED';
  heatScore: number; // 0 - 100
  heatLabel: string;
  distFromSMA20Pct: number;
  distFromSMA50Pct: number;
  rsi14: number;
  macdStatus: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  macdHist: number;
  climaxWarning: boolean;
  criteria: HeatCriterion[];
}

export interface CapitalTranche {
  step: number;
  name: string;
  pct: number;
  targetPrice: string;
  priceRange?: string;
  condition: string;
  status: 'ACTIVE' | 'PENDING' | 'LOCKED' | 'BLOCKED';
  statusLabel?: string;
}

export interface CapitalAllocationPlan {
  totalBudgetPct: number;
  tranches: CapitalTranche[];
  maxLossBudgetPct: number;
  stopLossPrice: number;
  stopLossPct: number;
  targetPrice1: number;
  targetPrice2: number;
  riskRewardRatio: number;
  atr14?: number;
  atrPct?: number;
  pivotResistance?: number;
  swingLowSupport?: number;
  goldenRules: string[];
}

export interface BottomFishingAdvice {
  isAvailable: boolean;
  supportZone: string;
  supportPrice: number;
  stopLossPrice: number;
  maxNavPct: number; // Tối đa 5-10% vốn
  riskLevel: string;
  warning: string;
}

export interface AIRecommendation {
  action:
    | 'MUA THĂM DÒ (LẦN 1)'
    | 'MUA GIA TĂNG (LẦN 2)'
    | 'CHỜ KÉO NGƯỢC (PULLBACK)'
    | 'CẤM MUA ĐUỔI (QUÁ NÓNG)'
    | 'THEO DÕI NỀN GIÁ'
    | 'HẠ TỶ TRỌNG / QUẢN TRỊ RỦI RO'
    | 'KHÔNG KHUYẾN NGHỊ MUA'
    | 'VI PHẠM TREND TEMPLATE (CẤM MUA)'
    | 'CHỜ THỊ TRƯỜNG CHUNG (VN-INDEX)'
    | 'CHỜ TÍN HIỆU WYCKOFF'
    | 'THEO DÕI (ĐẠT 7/8 - THIẾU C6)'
    | 'GIỮ / THEO DÕI T+2'
    | 'BÁN / CẮT LỖ (-7%)'
    | 'ĐỨNG NGOÀI (THỊ TRƯỜNG YẾU)';
  actionType: 'BUY_PILOT' | 'BUY_ADD' | 'WAIT_PULLBACK' | 'NO_BUY_EXTENDED' | 'WATCH' | 'SELL_TRIM' | 'NO_BUY_TREND_FAIL';
  actionColor: 'emerald' | 'amber' | 'rose' | 'cyan';
  headline: string;
  summary: string;
  shouldBuyNow: boolean;
  buySuitabilityScore: number; // 0 - 100
  trendGatePassed: boolean;
  trendGateMessage: string;
  failedCriteria?: string[];
  decisionVerdict?: 'BUY_NOW' | 'WAIT' | 'DO_NOT_BUY';
  decisionVerdictText?: string;
  heat: HeatAnalysis;
  allocation: CapitalAllocationPlan;
  bottomFishing?: BottomFishingAdvice;
}

export interface MinerviniScreenerItem {
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  price: number;
  changePct: number;
  volume: number;
  avgVol20?: number;
  lastBarDate?: string;       // Ngày của nến cuối (yyyy-mm-dd, giờ VN); khác ngày bản quét là mã không giao dịch phiên đó
  liqVol20?: number;          // Khối lượng TB 20 phiên đã đóng, dùng cho điều kiện thanh khoản (CP/phiên)
  avgVal20B?: number;         // Giá trị giao dịch TB 20 phiên (Tỷ VNĐ/phiên)
  avgVal10B?: number;         // Giá trị giao dịch TB 10 phiên (Tỷ VNĐ/phiên)
  listedSharesM?: number;     // Số CP niêm yết thật (triệu CP) lấy từ nguồn giá sống
  upDownVolRatio?: number;    // Tỷ lệ Tổng Vol phiên tăng / Tổng Vol phiên giảm (20 phiên)
  volSignal?: 'BREAKOUT' | 'POCKET_PIVOT' | 'VCP_DRYUP' | 'NORMAL' | 'DISTRIBUTION';
  isVnLiquidStandard?: boolean; // Đạt chuẩn chất lượng & thanh khoản TTCK Việt Nam
  relVol: number;
  mktCapT: number;
  pe: number | null;
  epsDilTTM: number | null;
  epsGrowthYoY: number | null;
  divYieldPct: number | null;
  analystRating?: 'Strong buy' | 'Buy' | 'Hold' | 'Sell' | 'No rating';
  rsRating: number;
  rsRank?: number;
  rsUniverseTotal?: number;
  rawRsScore?: number;
  q1Perf?: number;
  q2Perf?: number;
  q3Perf?: number;
  q4Perf?: number;
  score: number; // 0 to 8
  isStage2: boolean;
  isStage2Eligible?: boolean;
  criteriaPassed?: number;
  failedCriteria?: string[];
  sma20?: number;
  sma50?: number;
  sma150?: number;
  sma200?: number;
  sma200Past?: number;
  sma200SlopeUp?: boolean;
  pivot20?: number;           // Đỉnh kháng cự nền 20 phiên liền trước (nghìn VND)
  swingLow15?: number;        // Đáy hỗ trợ 15 phiên gần nhất (nghìn VND)
  maxDownVol10?: number;      // Khối lượng phiên giảm cao nhất 10 phiên trước (cổ phiếu)
  high52W?: number;
  low52W?: number;
  distHigh?: number;
  distLow?: number;
  pctFrom52WHigh?: number;
  pctAbove52WLow?: number;
  perf1W?: number;
  perf1M?: number;
  perf1Y?: number;
  epsDiluted?: number | null;
  epsDilutedGrowthYoY?: number | null;
  dividendYield?: number | null;
}
