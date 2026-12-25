/**
 * Bảng sức mạnh ngành từ bản quét toàn thị trường mới nhất (sectorUniverse, vnindexRet3M).
 * Chỉ dùng phía server. Nhớ kết quả theo từng bản quét để không tính lại mỗi yêu cầu.
 */
import { computeSectorStrength, SectorStrengthRow } from './sectorStrength';
import { loadLatestScan } from './marketScan';
import { ICB_20_SECTORS } from '../data/sectorMapping';

let cache: { scan: object; table: SectorStrengthRow[] } | null = null;

export function getSectorStrengthTable(): SectorStrengthRow[] {
  const scan = loadLatestScan();
  if (!scan) return [];
  if (cache?.scan === scan) return cache.table;
  const rows = Array.isArray(scan.sectorUniverse) ? scan.sectorUniverse : [];
  const indexRet = typeof scan.vnindexRet3M === 'number' ? scan.vnindexRet3M : null;
  const table = rows.length > 0 ? computeSectorStrength(rows, indexRet, ICB_20_SECTORS) : [];
  cache = { scan, table };
  return table;
}
