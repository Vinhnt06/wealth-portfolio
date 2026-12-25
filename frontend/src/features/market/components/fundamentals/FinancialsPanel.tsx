'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fmt, fmtPct, fmtTy, fmtX, periodLabel } from '../../fundamentals/format';
import { coreEbit, div, freeCashFlow, trailing } from '../../fundamentals/statements';
import type { CompanyKind, CompanyRecord, FinancialPeriod, Num } from '../../fundamentals/types';
import { PeriodChart, SERIES, Sparkline } from './charts';
import { Card, CARD_BG, Segmented } from './ui';

type Mode = 'year' | 'quarter';
interface Column {
  label: string;
  p: FinancialPeriod;
  /** ROE của năm, hoặc của 4 quý tính đến quý đó */
  roe: Num;
}
interface Line {
  label: string;
  get: (c: Column) => Num;
  unit?: '%' | 'x';
  strong?: boolean;
  indent?: boolean;
}

const pct = (a: Num, b: Num): Num => {
  const v = div(a, b);
  return v === null ? null : v * 100;
};
const plus = (...v: Num[]): Num => (v.every((x) => x === null) ? null : v.reduce<number>((s, x) => s + (x ?? 0), 0));

function columnsOf(rec: CompanyRecord, mode: Mode): Column[] {
  const roe = (np: Num, now: Num, before: Num | undefined): Num => {
    const base = before != null && now !== null ? (now + before) / 2 : now;
    return base !== null && base > 0 ? pct(np, base) : null;
  };
  if (mode === 'year') {
    const cols = rec.years.map((p, i) => ({ label: String(p.y), p, roe: roe(p.np, p.eq, rec.years[i - 1]?.eq) }));
    const ttm = trailing(rec.quarters);
    const last = rec.years.at(-1);
    if (ttm && (!last || ttm.e > last.e)) cols.push({ label: '4 quý', p: ttm, roe: roe(ttm.np, ttm.eq, rec.quarters.at(-5)?.eq) });
    return cols;
  }
  const from = Math.max(0, rec.quarters.length - 12);
  return rec.quarters.slice(from).map((p, k) => {
    const i = from + k;
    const four = trailing(rec.quarters, i);
    return { label: periodLabel(p), p, roe: roe(four?.np ?? null, p.eq, rec.quarters[i - 4]?.eq) };
  });
}

const L = (label: string, get: (p: FinancialPeriod) => Num, x: Partial<Line> = {}): Line => ({ label, get: (c) => get(c.p), ...x });
const NP = L('Lợi nhuận cổ đông công ty mẹ', (p) => p.np, { strong: true });
const EQUITY = L('Vốn chủ cổ đông công ty mẹ', (p) => p.eq, { strong: true });
const ROE: Line = { label: 'ROE', get: (c) => c.roe, unit: '%' };

function sectionsOf(kind: CompanyKind): { title: string; lines: Line[] }[] {
  if (kind === 'NH')
    return [
      {
        title: 'Kết quả kinh doanh',
        lines: [
          L('Tổng thu nhập hoạt động', (p) => p.rev, { strong: true }),
          L('Thu nhập lãi thuần', (p) => p.nii, { indent: true }),
          L('Chi phí hoạt động', (p) => p.opex),
          L('Chi phí dự phòng rủi ro', (p) => p.provision),
          L('Lợi nhuận trước thuế', (p) => p.pbt),
          NP,
        ],
      },
      { title: 'Bảng cân đối', lines: [L('Tổng tài sản', (p) => p.ta, { strong: true }), L('Cho vay khách hàng', (p) => p.loans), L('Tiền gửi khách hàng', (p) => p.deposits), EQUITY] },
      {
        title: 'Tỷ số',
        lines: [
          ROE,
          L('Chi phí / thu nhập', (p) => pct(p.opex === null ? null : Math.abs(p.opex), p.rev), { unit: '%' }),
          L('Dự phòng / cho vay', (p) => pct(p.provision === null ? null : Math.abs(p.provision), p.loans), { unit: '%' }),
          L('Vốn chủ / tổng tài sản', (p) => pct(p.eq, p.ta), { unit: '%' }),
        ],
      },
    ];
  const ordinary = kind === 'CT';
  return [
    {
      title: 'Kết quả kinh doanh',
      lines: [
        L(kind === 'BH' ? 'Doanh thu thuần bảo hiểm' : 'Doanh thu thuần', (p) => p.rev, { strong: true }),
        L('Lợi nhuận gộp', (p) => p.gross),
        ...(ordinary ? [L('Chi phí bán hàng', (p) => p.sell, { indent: true })] : []),
        L('Chi phí quản lý', (p) => p.admin, { indent: true }),
        L('Lợi nhuận kinh doanh chính', coreEbit),
        L('Doanh thu tài chính', (p) => p.finInc),
        L('Chi phí tài chính', (p) => p.finCost),
        L('trong đó lãi vay', (p) => p.interest, { indent: true }),
        L('Lợi nhuận trước thuế', (p) => p.pbt),
        NP,
      ],
    },
    {
      title: 'Bảng cân đối',
      lines: [
        L('Tổng tài sản', (p) => p.ta, { strong: true }),
        L('Tiền và đầu tư ngắn hạn', (p) => plus(p.cash, p.stInv)),
        L('Phải thu ngắn hạn', (p) => p.recv),
        ...(ordinary ? [L('Hàng tồn kho', (p) => p.inv)] : []),
        L('Nợ phải trả', (p) => p.liab),
        ...(ordinary ? [L('trong đó nợ vay', (p) => plus(p.stDebt, p.ltDebt), { indent: true })] : []),
        EQUITY,
      ],
    },
    {
      title: 'Dòng tiền',
      lines: [
        L('Từ hoạt động kinh doanh', (p) => p.cfo, { strong: true }),
        L('Mua sắm tài sản cố định', (p) => p.capex),
        ...(ordinary ? [L('Dòng tiền tự do', freeCashFlow)] : []),
        L('Cổ tức đã trả', (p) => p.divPaid),
      ],
    },
    {
      title: 'Tỷ số',
      lines: [
        ROE,
        L(kind === 'BH' ? 'Biên lợi nhuận bảo hiểm' : 'Biên lợi nhuận gộp', (p) => pct(p.gross, p.rev), { unit: '%' }),
        L('Biên lợi nhuận ròng', (p) => pct(p.np, p.rev), { unit: '%' }),
        L('Nợ phải trả / vốn chủ', (p) => (p.eq !== null && p.eq > 0 ? div(p.liab, p.eq) : null), { unit: 'x' }),
        L('Thanh toán hiện hành', (p) => div(p.ca, p.cl || null), { unit: 'x' }),
      ],
    },
  ];
}

const show = (v: Num, unit?: '%' | 'x') => (unit === '%' ? fmtPct(v) : unit === 'x' ? fmtX(v, 2) : fmtTy(v));
const money = (v: Num) => fmtTy(v, true);

function Charts({ kind, cols }: { kind: CompanyKind; cols: Column[] }) {
  const rows = (get: Record<string, (c: Column) => Num>) => cols.map((c) => ({ label: c.label, ...Object.fromEntries(Object.entries(get).map(([k, f]) => [k, f(c)])) }));
  const bank = kind === 'NH';
  const sumFcf = cols.filter((c) => c.p.q >= 0).reduce((s, c) => s + (freeCashFlow(c.p) ?? 0), 0);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={bank ? 'Thu nhập và lợi nhuận' : 'Doanh thu và lợi nhuận'} note="Hai thang đo riêng, tỷ đồng">
        <div className="text-[11px] text-zinc-400">{bank ? 'Tổng thu nhập hoạt động' : 'Doanh thu thuần'}</div>
        <PeriodChart rows={rows({ rev: (c) => c.p.rev })} series={[{ key: 'rev', label: bank ? 'Tổng thu nhập' : 'Doanh thu', color: SERIES.blue }]} format={money} height={125} hideX />
        <div className="mt-2 text-[11px] text-zinc-400">Lợi nhuận cổ đông công ty mẹ</div>
        <PeriodChart rows={rows({ np: (c) => c.p.np })} series={[{ key: 'np', label: 'Lợi nhuận', color: SERIES.amber }]} format={money} height={140} />
      </Card>
      {bank ? (
        <Card title="Chi phí và khả năng sinh lời" note="Phần trăm">
          <PeriodChart
            rows={rows({ cir: (c) => pct(c.p.opex === null ? null : Math.abs(c.p.opex), c.p.rev), prov: (c) => pct(c.p.provision === null ? null : Math.abs(c.p.provision), c.p.rev), roe: (c) => c.roe })}
            series={[
              { key: 'cir', label: 'Chi phí hoạt động / thu nhập', color: SERIES.blue, type: 'line' },
              { key: 'prov', label: 'Dự phòng / thu nhập', color: SERIES.amber, type: 'line' },
              { key: 'roe', label: 'ROE', color: SERIES.violet, type: 'line' },
            ]}
            format={(v) => fmtPct(v)}
            tick={(v) => `${fmt(v, 0)}%`}
            height={260}
          />
        </Card>
      ) : (
        <Card title="Biên lợi nhuận" note="Phần trăm doanh thu">
          <PeriodChart
            rows={rows({ gm: (c) => pct(c.p.gross, c.p.rev), core: (c) => pct(coreEbit(c.p), c.p.rev), nm: (c) => pct(c.p.np, c.p.rev) })}
            series={[
              { key: 'gm', label: 'Gộp', color: SERIES.blue, type: 'line' },
              { key: 'core', label: 'Kinh doanh chính', color: SERIES.amber, type: 'line' },
              { key: 'nm', label: 'Ròng', color: SERIES.violet, type: 'line' },
            ]}
            format={(v) => fmtPct(v)}
            tick={(v) => `${fmt(v, 0)}%`}
            height={260}
          />
        </Card>
      )}
      <Card title="Nguồn vốn" note={bank ? 'Tỷ đồng, cuối kỳ' : 'Tỷ đồng, cuối kỳ. Cột càng nhiều phần vốn chủ thì càng ít phụ thuộc vào nợ.'}>
        <PeriodChart
          rows={rows({
            eq: (c) => plus(c.p.eq, c.p.minority),
            debt: (c) => (bank ? c.p.deposits : plus(c.p.stDebt, c.p.ltDebt)),
            other: (c) => (c.p.liab === null ? null : Math.max(0, c.p.liab - ((bank ? c.p.deposits : plus(c.p.stDebt, c.p.ltDebt)) ?? 0))),
          })}
          series={
            kind === 'CT' || bank
              ? [
                  { key: 'eq', label: 'Vốn chủ', color: SERIES.blue, stack: 's' },
                  { key: 'debt', label: bank ? 'Tiền gửi khách hàng' : 'Nợ vay', color: SERIES.amber, stack: 's' },
                  { key: 'other', label: 'Nợ khác', color: SERIES.violet, stack: 's' },
                ]
              : [
                  { key: 'eq', label: 'Vốn chủ', color: SERIES.blue, stack: 's' },
                  { key: 'other', label: 'Nợ phải trả', color: SERIES.violet, stack: 's' },
                ]
          }
          format={money}
          height={240}
        />
      </Card>
      {bank ? (
        <Card title="Cho vay và tiền gửi" note="Tỷ đồng, cuối kỳ">
          <PeriodChart
            rows={rows({ loans: (c) => c.p.loans, dep: (c) => c.p.deposits })}
            series={[
              { key: 'loans', label: 'Cho vay khách hàng', color: SERIES.blue },
              { key: 'dep', label: 'Tiền gửi khách hàng', color: SERIES.amber },
            ]}
            format={money}
              height={240}
          />
        </Card>
      ) : (
        <Card title="Dòng tiền" note={kind === 'CT' ? `Tỷ đồng. Dòng tiền tự do cộng dồn các kỳ trong biểu đồ: ${money(sumFcf)}.` : 'Tỷ đồng'}>
          <PeriodChart
            rows={rows({ cfo: (c) => c.p.cfo, fcf: (c) => freeCashFlow(c.p), np: (c) => c.p.np })}
            series={
              kind === 'CT'
                ? [
                    { key: 'cfo', label: 'Từ kinh doanh', color: SERIES.blue },
                    { key: 'fcf', label: 'Tự do, sau đầu tư', color: SERIES.violet },
                  ]
                : [
                    { key: 'cfo', label: 'Từ kinh doanh', color: SERIES.blue },
                    { key: 'np', label: 'Lợi nhuận', color: SERIES.amber },
                  ]
            }
            format={money}
              height={240}
          />
        </Card>
      )}
    </div>
  );
}

function DataTable({ kind, cols }: { kind: CompanyKind; cols: Column[] }) {
  const box = useRef<HTMLDivElement>(null);
  // Kỳ mới nhất nằm bên phải: mở ra là thấy ngay
  useEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [cols]);
  return (
    <div ref={box} className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[11px] text-zinc-400">
            <th className={`sticky left-0 z-10 min-w-[150px] ${CARD_BG} pb-2 pr-3 text-left font-medium`}>Tỷ đồng</th>
            <th className="hidden pb-2 pl-3 text-left font-medium lg:table-cell">Xu hướng</th>
            {cols.map((c) => (
              <th key={c.label} className="whitespace-nowrap pb-2 pl-4 text-right font-mono font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        {sectionsOf(kind).map((s) => (
          <tbody key={s.title}>
            <tr>
              <th scope="colgroup" className={`sticky left-0 z-10 ${CARD_BG} pb-1 pt-4 text-left text-xs font-bold text-zinc-100`}>
                {s.title}
              </th>
              <td colSpan={cols.length + 1} />
            </tr>
            {s.lines.map((line) => {
              const values = cols.map(line.get);
              if (values.every((v) => v === null)) return null;
              return (
                <tr key={line.label} className="border-t border-zinc-800/60">
                  <td className={`sticky left-0 z-10 ${CARD_BG} py-2 pr-3 ${line.indent ? 'pl-3 text-zinc-400' : line.strong ? 'font-semibold text-zinc-100' : 'text-zinc-300'}`}>{line.label}</td>
                  <td className="hidden pl-3 lg:table-cell">
                    <Sparkline values={values} label={`${line.label}, ${cols[0]?.label} đến ${cols[cols.length - 1]?.label}`} />
                  </td>
                  {values.map((v, i) => (
                    <td key={cols[i].label} className={`whitespace-nowrap py-2 pl-4 text-right font-mono tabular-nums ${v !== null && v < 0 && !/^(Chi phí|Mua sắm|Cổ tức|trong đó)/.test(line.label) ? 'text-rose-400' : line.strong ? 'font-semibold text-zinc-50' : 'text-zinc-200'}`}>
                      {show(v, line.unit)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

export function FinancialsPanel({ record }: { record: CompanyRecord | null }) {
  const hasQuarters = (record?.quarters.length ?? 0) > 0;
  const [mode, setMode] = useState<Mode>('year');
  const active: Mode = hasQuarters ? mode : 'year';
  const cols = useMemo(() => (record ? columnsOf(record, active) : []), [record, active]);
  if (!record) return <Card><p className="text-sm text-zinc-300">Chưa tải được báo cáo chi tiết. Hãy thử lại sau ít phút.</p></Card>;
  return (
    <div className="space-y-4">
      {hasQuarters && (
        <Segmented
          label="Chọn kỳ báo cáo"
          value={active}
          onChange={setMode}
          options={[
            { id: 'year', label: 'Theo năm' },
            { id: 'quarter', label: 'Theo quý' },
          ]}
        />
      )}
      <Charts kind={record.kind} cols={cols} />
      <Card title="Bảng số liệu" note={active === 'quarter' ? '12 quý gần nhất. ROE tính cho 4 quý đến quý đó.' : `${cols.length} kỳ. Cột "4 quý" là tổng 4 quý gần nhất.`}>
        <DataTable kind={record.kind} cols={cols} />
      </Card>
    </div>
  );
}
