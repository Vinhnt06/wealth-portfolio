'use client';

import { useEffect, useState } from 'react';
import type { PlanData } from '../utils/deployPlan';
import type { SectorContext } from '../utils/sectorContext';

const TTL_MS = 15 * 60_000;
/** Dùng chung cho mọi mã nên giữ ngoài component, đổi cổ phiếu không tải lại */
const cache = new Map<string, { at: number; data: Promise<unknown> }>();

function getShared<T>(url: string): Promise<T | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data as Promise<T | null>;
  const data = fetch(url)
    .then((r) => r.json())
    .then((j) => (j?.success ? (j.data as T) : null))
    .catch(() => null)
    .then((d) => {
      if (d === null) cache.delete(url);
      return d;
    });
  cache.set(url, { at: Date.now(), data });
  return data;
}

/** undefined = đang tải, null = không lấy được */
export function useBuyContext(): { plan: PlanData['plan'] | null | undefined; sector: SectorContext | null | undefined } {
  const [plan, setPlan] = useState<PlanData['plan'] | null>();
  const [sector, setSector] = useState<SectorContext | null>();

  useEffect(() => {
    let alive = true;
    const load = () => {
      getShared<PlanData>('/api/macro/plan').then((d) => alive && setPlan(d?.plan ?? null));
      getShared<SectorContext>('/api/market/sector-context').then((d) => alive && setSector(d));
    };
    load();
    const timer = setInterval(() => !document.hidden && load(), TTL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  return { plan, sector };
}
