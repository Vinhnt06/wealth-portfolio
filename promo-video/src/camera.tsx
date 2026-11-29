import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, MONO } from './fonts';
import { H, W } from './timeline';

export const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_IO = Easing.bezier(0.65, 0, 0.35, 1);

export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

/** Lò xo cứng có overshoot (stiffness 240, damping 16) theo motion-director. */
export const useSnap = (startLocal: number, cfg: { stiffness?: number; damping?: number } = {}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({
    frame: frame - startLocal,
    fps,
    config: { stiffness: cfg.stiffness ?? 240, damping: cfg.damping ?? 16, mass: 1 },
  });
};

export type Cam = {
  /** điểm lấy nét chuẩn hoá trên ảnh (0..1) */
  x: number;
  y: number;
  /** zoom: 1 = ảnh vừa khung 1920x1080 */
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const camAt = (from: Cam, to: Cam, t: number): Required<Cam> => ({
  x: lerp(from.x, to.x, t),
  y: lerp(from.y, to.y, t),
  z: lerp(from.z, to.z, t),
  rx: lerp(from.rx ?? 0, to.rx ?? 0, t),
  ry: lerp(from.ry ?? 0, to.ry ?? 0, t),
  rz: lerp(from.rz ?? 0, to.rz ?? 0, t),
});

/** Chiếu một điểm chuẩn hoá trên ảnh ra toạ độ màn hình (bỏ qua xoay nhỏ). */
export const project = (cam: Cam, px: number, py: number) => ({
  sx: W / 2 + (px - cam.x) * W * cam.z,
  sy: H / 2 + (py - cam.y) * H * cam.z,
});

type ShotProps = {
  src: string;
  /** độ dài shot (frame local) */
  dur: number;
  from: Cam;
  to: Cam;
  /** đường cong chuyển động camera */
  ease?: (t: number) => number;
  /** độ tối nền mờ phía sau */
  children?: (cam: Required<Cam>, frame: number) => React.ReactNode;
  tint?: string;
  focus?: number;
};

/**
 * Một "góc máy" trên ảnh chụp UI thật: mặt kính 3D + nền bokeh mờ + vignette lấy nét.
 * children nhận camera hiện tại để vẽ chú thích bám theo đúng điểm trên UI.
 */
export const Shot: React.FC<ShotProps> = ({ src, dur, from, to, ease = EASE_OUT, children, tint, focus = 0.6 }) => {
  const frame = useCurrentFrame();
  const t = ease(interpolate(frame, [0, dur], [0, 1], clamp));
  // trôi tuyến tính nhẹ để không bao giờ có khung tĩnh
  const drift = interpolate(frame, [0, dur], [0, 1], clamp);
  const cam = camAt(from, to, t);
  cam.z *= 1 + drift * 0.018;

  const dx = (0.5 - cam.x) * W;
  const dy = (0.5 - cam.y) * H;
  const img = staticFile(src);

  return (
    <AbsoluteFill style={{ backgroundColor: C.obsidian, overflow: 'hidden' }}>
      {/* Nền bokeh: chính ảnh đó, phóng to, mờ, tối */}
      <AbsoluteFill style={{ transform: `scale(${1.25 + drift * 0.05})`, filter: 'blur(38px) brightness(0.32) saturate(1.2)' }}>
        <Img src={img} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ perspective: 2200 }}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: W,
            height: H,
            transformOrigin: `${cam.x * 100}% ${cam.y * 100}%`,
            transform: `translate(${dx}px, ${dy}px) rotateX(${cam.rx}deg) rotateY(${cam.ry}deg) rotateZ(${cam.rz}deg) scale(${cam.z})`,
            borderRadius: 14,
            overflow: 'hidden',
            boxShadow: '0 60px 160px rgba(0,0,0,0.75), 0 0 0 1px rgba(255,255,255,0.09)',
          }}
        >
          <Img src={img} style={{ width: '100%', height: '100%', display: 'block' }} />
          {/* phản chiếu kính lướt qua */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `linear-gradient(115deg, transparent ${20 + drift * 40}%, rgba(255,255,255,0.06) ${28 + drift * 40}%, transparent ${36 + drift * 40}%)`,
            }}
          />
        </div>
      </AbsoluteFill>
      {tint ? <AbsoluteFill style={{ background: tint, mixBlendMode: 'multiply' }} /> : null}
      {/* vignette lấy nét */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse 62% 58% at 50% 50%, transparent ${focus * 60}%, rgba(9,9,11,0.82) 100%)`,
        }}
      />
      {children ? children(cam, frame) : null}
    </AbsoluteFill>
  );
};

/* ---------------- Chú thích Hairline CAD ---------------- */

type RingProps = {
  sx: number;
  sy: number;
  r: number;
  start: number; // frame local
  label?: string;
  sub?: string;
  color?: string;
  side?: 'left' | 'right';
};

export const RingLock: React.FC<RingProps> = ({ sx, sy, r, start, label, sub, color = C.emerald, side = 'right' }) => {
  const frame = useCurrentFrame();
  const f = frame - start;
  const snap = useSnap(start);
  if (f < 0) return null;
  const draw = EASE_OUT(Math.min(1, f / 16));
  const circ = 2 * Math.PI * r;
  const rr = r * interpolate(snap, [0, 1], [1.5, 1]);
  const spin = f * 1.4;
  const lead = EASE_OUT(interpolate(f, [4, 12], [0, 1], clamp));
  const dir = side === 'right' ? 1 : -1;
  const lx = sx + dir * (r * 0.72);
  const ly = sy - r * 0.72;
  const ex = lx + dir * 90 * lead;
  const ey = ly - 70 * lead;
  const ex2 = ex + dir * 40 * lead;
  const textOp = interpolate(f, [8, 14], [0, 1], clamp);

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <svg width={W} height={H} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
        <circle cx={sx} cy={sy} r={rr} fill="none" stroke={color} strokeWidth={2} strokeDasharray={circ} strokeDashoffset={circ * (1 - draw)} transform={`rotate(-90 ${sx} ${sy})`} />
        <circle
          cx={sx}
          cy={sy}
          r={rr + 14}
          fill="none"
          stroke={color}
          strokeOpacity={0.45}
          strokeWidth={1}
          strokeDasharray="3 9"
          transform={`rotate(${spin} ${sx} ${sy})`}
          opacity={draw}
        />
        {[0, 90, 180, 270].map((a) => {
          const rad = (a * Math.PI) / 180;
          const x1 = sx + Math.cos(rad) * (rr + 6);
          const y1 = sy + Math.sin(rad) * (rr + 6);
          const x2 = sx + Math.cos(rad) * (rr + 26 * draw);
          const y2 = sy + Math.sin(rad) * (rr + 26 * draw);
          return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={1.5} />;
        })}
        {label ? (
          <polyline points={`${lx},${ly} ${ex},${ey} ${ex2},${ey}`} fill="none" stroke={color} strokeWidth={1.5} />
        ) : null}
        {label ? <circle cx={lx} cy={ly} r={3.5} fill={color} opacity={lead} /> : null}
      </svg>
      {label ? (
        <div
          style={{
            position: 'absolute',
            left: side === 'right' ? ex2 + 12 : undefined,
            right: side === 'left' ? W - ex2 + 12 : undefined,
            top: ey - 22,
            opacity: textOp,
            transform: `translateY(${(1 - textOp) * 8}px)`,
            textAlign: side === 'right' ? 'left' : 'right',
          }}
        >
          <div
            style={{
              fontFamily: MONO,
              fontWeight: 700,
              fontSize: 26,
              letterSpacing: 3,
              color: C.obsidian,
              background: color,
              padding: '6px 12px',
              display: 'inline-block',
            }}
          >
            {label}
          </div>
          {sub ? (
            <div style={{ fontFamily: MONO, fontSize: 18, letterSpacing: 2, color: C.ink, opacity: 0.8, marginTop: 8 }}>{sub}</div>
          ) : null}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/** Đường laser chạy từ (x1,y) tới (x2,y), đầu sáng. */
export const Laser: React.FC<{ x1: number; x2: number; y: number; start: number; dur?: number; color?: string; thick?: number }> = ({
  x1,
  x2,
  y,
  start,
  dur = 18,
  color = C.amber,
  thick = 3,
}) => {
  const frame = useCurrentFrame();
  const p = EASE_IO(interpolate(frame - start, [0, dur], [0, 1], clamp));
  if (frame < start) return null;
  const x = x1 + (x2 - x1) * p;
  return (
    <svg width={W} height={H} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <line x1={x1} y1={y} x2={x} y2={y} stroke={color} strokeWidth={thick} />
      <circle cx={x} cy={y} r={7} fill={color} />
      <circle cx={x} cy={y} r={18} fill={color} opacity={0.25} />
    </svg>
  );
};

/** Thẻ chữ mono nhỏ, bật vào bằng lò xo. */
export const Tag: React.FC<{
  x: number;
  y: number;
  start: number;
  text: string;
  color?: string;
  solid?: boolean;
  size?: number;
  align?: 'left' | 'center' | 'right';
}> = ({ x, y, start, text, color = C.emerald, solid = false, size = 24, align = 'left' }) => {
  const frame = useCurrentFrame();
  const s = useSnap(start);
  if (frame < start) return null;
  const tx = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0';
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform: `translate(${tx}, ${(1 - s) * 26}px) scale(${0.9 + s * 0.1})`,
        opacity: Math.min(1, s * 1.4),
        fontFamily: MONO,
        fontWeight: 700,
        fontSize: size,
        letterSpacing: 3,
        color: solid ? C.obsidian : color,
        background: solid ? color : 'rgba(9,9,11,0.72)',
        border: `1px solid ${color}`,
        padding: '8px 14px',
        whiteSpace: 'nowrap',
      }}
    >
      {text}
    </div>
  );
};
