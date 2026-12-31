import { useEffect, useRef } from 'react';
import type { IChartApi } from 'lightweight-charts';

/**
 * Giữ nguyên các khung chỉ báo khi có nến mới: chỉ nạp lại dữ liệu vào các đường đang có.
 * Dựng lại cả khung sau mỗi nến thì biểu đồ bị giật khi tua.
 * Phải gọi TRƯỚC effect dựng khung, để effect đó đọc được `latest` mới nhất.
 */
export function useSubChartFeed<T>(mainChart: IChartApi | null, latest: T, version: unknown) {
  const latestRef = useRef(latest);
  const feedsRef = useRef<Array<() => void>>([]);
  const chartsRef = useRef<IChartApi[]>([]);
  /** Đang nạp: khung phụ tự đổi khung nhìn, không được kéo biểu đồ chính theo */
  const feedingRef = useRef(false);

  useEffect(() => {
    latestRef.current = latest;
  });

  useEffect(() => {
    if (!feedsRef.current.length) return;
    const followMain = () => {
      const range = mainChart?.timeScale().getVisibleLogicalRange();
      if (range) chartsRef.current.forEach((c) => c.timeScale().setVisibleLogicalRange(range));
    };
    feedingRef.current = true;
    feedsRef.current.forEach((feed) => feed());
    followMain();
    let raf = requestAnimationFrame(() => {
      followMain();
      raf = requestAnimationFrame(() => {
        feedingRef.current = false;
      });
    });
    return () => {
      cancelAnimationFrame(raf);
      feedingRef.current = false;
    };
  }, [version, mainChart]);

  return { latestRef, feedsRef, chartsRef, feedingRef };
}
