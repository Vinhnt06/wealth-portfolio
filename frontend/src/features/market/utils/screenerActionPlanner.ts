import { MinerviniScreenerItem } from '../types/minervini.types';
import { expectedVolumeShare, projectDayVolume } from './sessionVolume';

/** Khớp ít nhất chừng này khối lượng cả phiên (khoảng 13:45) mới kết luận cạn cung */
export const DRYUP_MIN_SHARE = 0.6;

/**
 * Tái tính tín hiệu khối lượng trực tiếp khi có tick khớp lệnh mới trong phiên
 */
export function recomputeLiveVolMetrics(params: {
  priceK: number;
  changePct: number;
  volume: number;
  avgVol20?: number;
  maxDownVol10?: number;
  sma50?: number;
  fallbackRelVol?: number;
  fallbackSignal?: MinerviniScreenerItem['volSignal'];
}): { relVol: number; volSignal: NonNullable<MinerviniScreenerItem['volSignal']> } {
  const {
    priceK,
    changePct,
    volume,
    avgVol20 = 0,
    maxDownVol10 = 0,
    sma50 = 0,
    fallbackRelVol = 1,
    fallbackSignal = 'NORMAL',
  } = params;

  const relVol = avgVol20 > 0 && volume > 0 ? Math.round((volume / avgVol20) * 100) / 100 : fallbackRelVol;

  if (avgVol20 <= 0) {
    return { relVol, volSignal: fallbackSignal };
  }

  // Quy đổi cả phiên chỉ để kiểm tra VCP_DRYUP (tránh 10h sáng mới khớp 0.2x đã báo Cạn cung)
  const share = expectedVolumeShare();
  const paceAdjustedRelVol = projectDayVolume(relVol, 1, share);
  const canConfirmDryUp = share >= DRYUP_MIN_SHARE;

  const volSignal: NonNullable<MinerviniScreenerItem['volSignal']> =
    relVol >= 1.5 && changePct >= 2.0
      ? 'BREAKOUT'
      : changePct > 0.5 && maxDownVol10 > 0 && volume > maxDownVol10 && relVol >= 1.05
      ? 'POCKET_PIVOT'
      : canConfirmDryUp && paceAdjustedRelVol <= 0.65 && Math.abs(changePct) <= 1.5 && sma50 > 0 && priceK > sma50
      ? 'VCP_DRYUP'
      : relVol >= 1.4 && changePct <= -2.0
      ? 'DISTRIBUTION'
      : 'NORMAL';

  return { relVol, volSignal };
}
