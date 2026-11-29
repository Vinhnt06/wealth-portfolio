import React from 'react';
import { AbsoluteFill, interpolate, random, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { clamp, EASE_IO, EASE_OUT } from './camera';
import { C, DISPLAY, MONO, SERIF } from './fonts';
import { H, W } from './timeline';

/** Một từ đập vào khung: scale 1.5→1, blur→nét, overshoot lò xo. `at` là frame local. */
export const SlamWord: React.FC<{
  text: string;
  at: number;
  size: number;
  color?: string;
  serif?: boolean;
  weight?: number;
  from?: number;
  tracking?: number;
}> = ({ text, at, size, color = C.ink, serif = false, weight = 900, from = 1.5, tracking = -0.04 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - at, fps, config: { stiffness: 240, damping: 16 } });
  const vis = frame >= at;
  return (
    <span
      style={{
        display: 'inline-block',
        fontFamily: serif ? SERIF : DISPLAY,
        fontStyle: serif ? 'italic' : 'normal',
        fontWeight: serif ? 400 : weight,
        fontSize: size,
        lineHeight: 0.92,
        letterSpacing: `${tracking}em`,
        color,
        opacity: vis ? Math.min(1, s * 2) : 0,
        transform: `scale(${interpolate(s, [0, 1], [from, 1])})`,
        filter: `blur(${vis ? (1 - Math.min(1, s)) * 14 : 0}px)`,
        transformOrigin: '50% 60%',
        whiteSpace: 'pre',
      }}
    >
      {text}
    </span>
  );
};

/** Lưới hairline mờ làm nền cho cảnh motion graphic. */
export const BlueprintGrid: React.FC<{ color?: string; opacity?: number }> = ({ color = C.ink, opacity = 0.05 }) => {
  const frame = useCurrentFrame();
  const off = (frame * 0.6) % 80;
  return (
    <AbsoluteFill
      style={{
        backgroundImage: `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`,
        backgroundSize: '80px 80px',
        backgroundPosition: `${off}px ${off * 0.5}px`,
        opacity,
      }}
    />
  );
};

/* ---------- Biểu đồ "mua đúng đỉnh" cho hook ---------- */
const PEAK = 40;
const N = 58;
const chartPoints = (() => {
  const pts: [number, number][] = [];
  let y = 0.78;
  for (let i = 0; i < N; i++) {
    if (i <= PEAK) y = 0.78 - (i / PEAK) * 0.62 + (random(`c${i}`) - 0.5) * 0.07;
    else y = 0.16 + ((i - PEAK) / (N - 1 - PEAK)) ** 1.4 * 0.74 + (random(`d${i}`) - 0.5) * 0.05;
    pts.push([i / (N - 1), y]);
  }
  pts[PEAK][1] = 0.1;
  return pts;
})();

export const CrashChart: React.FC<{ start: number; drawFrames?: number; blur?: number; dim?: number }> = ({
  start,
  drawFrames = 18,
  blur = 0,
  dim = 1,
}) => {
  const frame = useCurrentFrame();
  const bw = 1500;
  const bh = 560;
  const ox = (W - bw) / 2;
  const oy = (H - bh) / 2 - 10;
  const p = EASE_IO(interpolate(frame - start, [0, drawFrames], [0, 1], clamp));
  const d = chartPoints.map(([x, y], i) => `${i ? 'L' : 'M'}${(ox + x * bw).toFixed(1)},${(oy + y * bh).toFixed(1)}`).join(' ');
  const len = 4200;
  const peakX = ox + chartPoints[PEAK][0] * bw;
  const peakY = oy + chartPoints[PEAK][1] * bh;
  const peakShown = p >= PEAK / (N - 1);
  const mk = spring({ frame: frame - start - Math.round((PEAK / (N - 1)) * drawFrames), fps: 30, config: { stiffness: 260, damping: 14 } });
  return (
    <AbsoluteFill style={{ filter: blur ? `blur(${blur}px)` : undefined, opacity: dim }}>
      <svg width={W} height={H}>
        <defs>
          <linearGradient id="crash" x1="0" x2="1">
            <stop offset="0%" stopColor={C.emerald} />
            <stop offset={`${(PEAK / (N - 1)) * 100}%`} stopColor={C.emerald} />
            <stop offset={`${(PEAK / (N - 1)) * 100 + 2}%`} stopColor={C.rose} />
            <stop offset="100%" stopColor={C.rose} />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={ox} x2={ox + bw} y1={oy + g * bh} y2={oy + g * bh} stroke={C.ink} strokeOpacity={0.07} strokeDasharray="4 10" />
        ))}
        <path d={d} fill="none" stroke="url(#crash)" strokeWidth={4} strokeDasharray={len} strokeDashoffset={len * (1 - p)} strokeLinejoin="round" />
        {peakShown ? (
          <g transform={`translate(${peakX} ${peakY}) scale(${mk})`}>
            <circle r={12} fill={C.rose} />
            <circle r={30} fill="none" stroke={C.rose} strokeWidth={2} />
            <line x1={0} y1={-30} x2={0} y2={-90} stroke={C.rose} strokeWidth={2} />
          </g>
        ) : null}
      </svg>
      {peakShown ? (
        <div
          style={{
            position: 'absolute',
            left: peakX,
            top: peakY - 140,
            transform: `translateX(-50%) scale(${mk})`,
            fontFamily: MONO,
            fontWeight: 700,
            fontSize: 30,
            letterSpacing: 4,
            color: C.obsidian,
            background: C.rose,
            padding: '6px 14px',
          }}
        >
          YOU BOUGHT HERE
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/* ---------- Đồng hồ chu kỳ hairline (motion graphic) ---------- */
const PHASES = [
  { name: 'RECOVERY', color: C.emerald },
  { name: 'EXPANSION', color: C.cyan },
  { name: 'LATE CYCLE', color: C.amber },
  { name: 'CONTRACTION', color: C.rose },
];

export const CycleClock: React.FC<{ start: number; dur: number }> = ({ start, dur }) => {
  const frame = useCurrentFrame();
  const f = frame - start;
  const cx = W / 2;
  const cy = H / 2 + 6;
  const r = 300;
  const draw = EASE_OUT(interpolate(f, [0, 16], [0, 1], clamp));
  // kim quét rồi dừng trong pha EXPANSION (góc ~ 135° tính từ 12h)
  const hand = interpolate(f, [4, dur - 8], [-200, 128], { ...clamp, easing: EASE_OUT });
  const arc = (a0: number, a1: number, rr: number) => {
    const p = (a: number) => [cx + rr * Math.sin((a * Math.PI) / 180), cy - rr * Math.cos((a * Math.PI) / 180)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    return `M${x0},${y0} A${rr},${rr} 0 0 1 ${x1},${y1}`;
  };
  return (
    <AbsoluteFill>
      <svg width={W} height={H}>
        {PHASES.map((ph, i) => (
          <path
            key={ph.name}
            d={arc(i * 90 + 3, i * 90 + 87, r)}
            stroke={ph.color}
            strokeWidth={i === 1 ? 10 : 4}
            fill="none"
            strokeDasharray={480}
            strokeDashoffset={480 * (1 - draw)}
            opacity={i === 1 ? 1 : 0.55}
          />
        ))}
        {Array.from({ length: 60 }).map((_, i) => {
          const a = (i / 60) * Math.PI * 2;
          const long = i % 15 === 0;
          const r0 = r - 30;
          const r1 = r - (long ? 58 : 40);
          return (
            <line
              key={i}
              x1={cx + Math.sin(a) * r0}
              y1={cy - Math.cos(a) * r0}
              x2={cx + Math.sin(a) * r1}
              y2={cy - Math.cos(a) * r1}
              stroke={C.ink}
              strokeOpacity={(long ? 0.7 : 0.22) * draw}
              strokeWidth={long ? 2 : 1}
            />
          );
        })}
        <circle cx={cx} cy={cy} r={r + 40} fill="none" stroke={C.ink} strokeOpacity={0.08} strokeDasharray="2 8" />
        <line
          x1={cx}
          y1={cy}
          x2={cx + Math.sin((hand * Math.PI) / 180) * (r - 70)}
          y2={cy - Math.cos((hand * Math.PI) / 180) * (r - 70)}
          stroke={C.amber}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r={12} fill={C.amber} />
      </svg>
      {PHASES.map((ph, i) => {
        const a = ((i * 90 + 45) * Math.PI) / 180;
        const lx = cx + Math.sin(a) * (r + 120);
        const ly = cy - Math.cos(a) * (r + 90);
        const op = interpolate(f, [6 + i * 3, 14 + i * 3], [0, 1], clamp);
        return (
          <div
            key={ph.name}
            style={{
              position: 'absolute',
              left: lx,
              top: ly,
              transform: 'translate(-50%,-50%)',
              fontFamily: MONO,
              fontWeight: 700,
              fontSize: 22,
              letterSpacing: 4,
              color: ph.color,
              opacity: op,
            }}
          >
            {ph.name}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/* ---------- 8 điều kiện Stage 2 (Minervini Trend Template) ---------- */
const CHECKS = [
  'PRICE > MA150 & MA200',
  'MA150 > MA200',
  'MA200 RISING ≥ 1 MONTH',
  'MA50 > MA150 & MA200',
  'PRICE > MA50',
  '≥ 30% ABOVE 52W LOW',
  'WITHIN 25% OF 52W HIGH',
  'RS RATING ≥ 70',
];

export const StageChecks: React.FC<{ start: number; stagger?: number }> = ({ start, stagger = 4 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const lit = Math.max(0, Math.min(8, Math.floor((frame - start) / stagger) + 1));
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 90 }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 900, fontSize: 260, letterSpacing: '-0.05em', color: C.ink, width: 520, textAlign: 'right' }}>
          <span style={{ color: lit === 8 ? C.emerald : C.ink }}>{frame < start ? 0 : lit}</span>
          <span style={{ opacity: 0.3 }}>/8</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {CHECKS.map((c, i) => {
            const at = start + i * stagger;
            const s = spring({ frame: frame - at, fps, config: { stiffness: 240, damping: 16 } });
            const on = frame >= at;
            return (
              <div
                key={c}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  width: 420,
                  padding: '16px 18px',
                  border: `1px solid ${on ? C.emerald : 'rgba(255,255,255,0.12)'}`,
                  background: on ? 'rgba(16,185,129,0.12)' : 'rgba(9,9,11,0.6)',
                  transform: `translateX(${(1 - s) * 30}px)`,
                  fontFamily: MONO,
                  fontWeight: 700,
                  fontSize: 20,
                  letterSpacing: 1.5,
                  color: on ? C.ink : 'rgba(250,250,250,0.35)',
                }}
              >
                <span
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 26,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: on ? C.emerald : 'transparent',
                    border: `1.5px solid ${on ? C.emerald : 'rgba(255,255,255,0.25)'}`,
                    color: C.obsidian,
                    fontSize: 16,
                    transform: `scale(${on ? interpolate(s, [0, 1], [1.8, 1]) : 1})`,
                  }}
                >
                  {on ? '✓' : ''}
                </span>
                {c}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- Thước RS 1–99 ---------- */
export const RsMeter: React.FC<{ start: number; dur: number; value?: number }> = ({ start, dur, value = 98 }) => {
  const frame = useCurrentFrame();
  const f = frame - start;
  const x0 = 260;
  const x1 = W - 260;
  const y = H / 2 + 80;
  const draw = EASE_OUT(interpolate(f, [0, 10], [0, 1], clamp));
  const v = interpolate(f, [4, dur - 6], [1, value], { ...clamp, easing: EASE_OUT });
  const mx = x0 + ((v - 1) / 98) * (x1 - x0);
  return (
    <AbsoluteFill>
      <svg width={W} height={H}>
        <defs>
          <linearGradient id="rs" x1="0" x2="1">
            <stop offset="0%" stopColor={C.rose} />
            <stop offset="55%" stopColor={C.amber} />
            <stop offset="100%" stopColor={C.emerald} />
          </linearGradient>
        </defs>
        <line x1={x0} x2={x0 + (x1 - x0) * draw} y1={y} y2={y} stroke="url(#rs)" strokeWidth={6} />
        {Array.from({ length: 99 }).map((_, i) => (
          <line
            key={i}
            x1={x0 + (i / 98) * (x1 - x0)}
            x2={x0 + (i / 98) * (x1 - x0)}
            y1={y + 14}
            y2={y + (i % 10 === 0 ? 40 : 24)}
            stroke={C.ink}
            strokeOpacity={(i % 10 === 0 ? 0.6 : 0.2) * draw}
          />
        ))}
        <line x1={mx} x2={mx} y1={y - 150} y2={y} stroke={C.emerald} strokeWidth={2} />
        <circle cx={mx} cy={y} r={14} fill={C.emerald} />
      </svg>
      <div style={{ position: 'absolute', left: x0, top: y + 56, fontFamily: MONO, fontSize: 24, color: C.dim, letterSpacing: 3 }}>RS 1</div>
      <div style={{ position: 'absolute', right: 260, top: y + 56, fontFamily: MONO, fontSize: 24, color: C.dim, letterSpacing: 3 }}>RS 99</div>
      <div
        style={{
          position: 'absolute',
          left: mx,
          top: y - 330,
          transform: 'translateX(-50%)',
          fontFamily: DISPLAY,
          fontWeight: 900,
          fontSize: 180,
          letterSpacing: '-0.05em',
          color: C.ink,
        }}
      >
        {Math.round(v)}
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 150, textAlign: 'center', fontFamily: MONO, fontWeight: 700, fontSize: 24, letterSpacing: 6, color: C.emerald }}>
        RELATIVE STRENGTH vs THE WHOLE MARKET
      </div>
    </AbsoluteFill>
  );
};

/* ---------- Wordmark ---------- */
export const Wordmark: React.FC<{ start: number; size?: number }> = ({ start, size = 250 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = 'YourFin'.split('');
  const sweep = interpolate(frame - start, [6, 40], [-30, 130], clamp);
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', overflow: 'hidden', paddingBottom: size * 0.08 }}>
      {letters.map((l, i) => {
        const s = spring({ frame: frame - start - i * 2, fps, config: { stiffness: 220, damping: 18 } });
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              fontFamily: DISPLAY,
              fontWeight: 800,
              fontSize: size,
              letterSpacing: '-0.055em',
              lineHeight: 1,
              transform: `translateY(${(1 - s) * 110}%)`,
              backgroundImage: `linear-gradient(100deg, ${C.ink} ${sweep - 20}%, #d1fae5 ${sweep - 4}%, #ffffff ${sweep}%, ${C.ink} ${sweep + 16}%)`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            {l}
          </span>
        );
      })}
      <span
        style={{
          display: 'inline-block',
          fontFamily: DISPLAY,
          fontWeight: 800,
          fontSize: size,
          lineHeight: 1,
          color: C.emerald,
          transform: `scale(${spring({ frame: frame - start - 16, fps, config: { stiffness: 300, damping: 12 } })})`,
        }}
      >
        .
      </span>
    </div>
  );
};
