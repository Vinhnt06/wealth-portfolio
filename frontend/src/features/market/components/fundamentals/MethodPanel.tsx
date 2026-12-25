'use client';

import React from 'react';
import { fmt, fmtPct } from '../../fundamentals/format';
import type { Evaluated } from '../../fundamentals/market';
import type { FundamentalsPayload } from '../../fundamentals/payload';
import { GRADES } from '../../fundamentals/scoring';
import { Card } from './ui';

const GROUP_NOTE: Record<string, string> = {
  industry: 'Doanh thu, lợi nhuận và ROE của ngành so với các ngành khác.',
  scale: 'Doanh thu và tài sản trong ngành, vốn hoá trên toàn thị trường, thị phần.',
  liquidity: 'Khả năng trả nợ ngắn hạn, tiền thật thu về so với lợi nhuận.',
  profit: 'ROE, ROA, biên lợi nhuận, tốc độ tăng trưởng và độ ổn định.',
  capital: 'Nợ so với vốn chủ, khả năng trả lãi vay. Ngân hàng: nợ xấu và dự phòng.',
  value: 'P/E, P/B, EV/EBITDA, cổ tức, giá trị ước tính so với thị giá.',
};
const METHODS: [string, string][] = [
  ['P/E, P/B, EV/EBITDA so với ngành', 'Áp mức giữa của các mã cùng ngành có vốn hoá từ 500 tỷ, tăng giảm theo ROE và quy mô.'],
  ['Graham', 'Căn bậc hai của 22,5 × EPS × giá trị sổ sách. Bản có tăng trưởng dùng công thức sau này của Graham.'],
  ['Thu nhập thặng dư', 'Giá trị sổ sách cộng phần lời vượt chi phí vốn, giảm dần về 0 sau 10 năm.'],
  ['Chiết khấu dòng tiền tự do', 'Dòng tiền 5 năm tới và phần sau đó, quy về hiện tại theo chi phí vốn.'],
];

export function MethodPanel({ data, e }: { data: FundamentalsPayload; e: Evaluated }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Điểm được chấm thế nào" note="Mỗi tiêu chí được 0–10 điểm, 5 là mức trung bình. Tiêu chí thiếu số liệu thì bỏ ra, không đoán.">
        <ul className="space-y-3">
          {e.score.groups.map((g) => (
            <li key={g.id} className="flex gap-3 text-xs">
              <span className="w-9 shrink-0 text-right font-mono font-bold tabular-nums text-zinc-100">{fmt(g.weight, 0)}%</span>
              <div>
                <div className="font-semibold text-zinc-200">{g.label}</div>
                <p className="mt-0.5 leading-relaxed text-zinc-400">{GROUP_NOTE[g.id]}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-zinc-800/80 pt-4 text-xs text-zinc-400">
          {GRADES.map((g, i) => (
            <span key={g.grade}>
              <b className="font-mono text-zinc-100">{g.grade}</b> {i === GRADES.length - 1 ? `dưới ${GRADES[i - 1].from}` : `từ ${g.from}`} · {g.label}
            </span>
          ))}
        </div>
      </Card>
      <Card title="Giá trị ước tính thế nào" note={`Lấy mức giữa của các cách, bỏ cách lệch quá xa. Chi phí vốn đang dùng cho ${data.symbol}: ${fmtPct(e.valuation.costOfEquity)} một năm.`}>
        <ul className="space-y-3 text-xs">
          {METHODS.map(([name, note]) => (
            <li key={name}>
              <div className="font-semibold text-zinc-200">{name}</div>
              <p className="mt-0.5 leading-relaxed text-zinc-400">{note}</p>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Nên hiểu các con số này ra sao" className="lg:col-span-2">
        <ul className="list-disc space-y-2 pl-4 text-xs leading-relaxed text-zinc-300">
          <li>Điểm mô tả sức khoẻ doanh nghiệp và mức giá hiện tại. Điểm chưa được kiểm chứng là dự báo được giá cổ phiếu.</li>
          <li>Báo cáo tài chính ra chậm tới 45 ngày sau khi hết quý, nên tin mới về doanh nghiệp chưa có trong điểm.</li>
          <li>Bất động sản, chứng khoán và doanh nghiệp theo chu kỳ có lợi nhuận thất thường. Hãy xem thêm P/B và nhiều năm, không chỉ P/E của một năm.</li>
          <li>Doanh nghiệp vừa phát hành thêm cổ phiếu có thể bị tính EPS và giá trị sổ sách thấp hơn thực tế cho đến báo cáo kế tiếp.</li>
        </ul>
        <p className="mt-4 border-t border-zinc-800/80 pt-4 text-[11px] text-zinc-500">
          Nguồn báo cáo, giá và sở hữu: VNDIRECT. Lãi suất phi rủi ro {fmtPct(data.riskFree, 2)}: trái phiếu Chính phủ 10 năm. Mặt bằng ngành cập nhật {data.universeDate.split('-').reverse().join('/')}.
        </p>
      </Card>
    </div>
  );
}
