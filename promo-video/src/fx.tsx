import React from 'react';
import { AbsoluteFill, Img, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { clamp, EASE_OUT } from './camera';
import { C, DISPLAY, MONO } from './fonts';
import { FPS, H, SCENES, sceneAt, TOTAL, W } from './timeline';

/* ---------- Sự kiện cắt toàn cục (whip / slam) ---------- */

export type CutFx = { frame: number; type: 'whip' | 'slam' | 'flash'; dir?: 1 | -1; power?: number };

/** Biến đổi toàn khung: whip-pan có motion blur, slam có anticipation -6% + overshoot + rung. */
export const useGlobalCamera = (cuts: CutFx[]) => {
  const frame = useCurrentFrame();
  let tx = 0;
  let blur = 0;
  let scale = 1;
  let shakeX = 0;
  let shakeY = 0;
  let rot = 0;
  let flash = 0;

  for (const c of cuts) {
    const d = frame - c.frame;
    const p = c.power ?? 1;
    if (c.type === 'whip' && d >= -6 && d < 7) {
      const dir = c.dir ?? 1;
      // ra: tăng tốc sang trái; vào: giảm tốc từ phải
      if (d < 0) {
        const k = (d + 6) / 6;
        tx += -dir * k * k * 260 * p;
        blur += k * k * 46 * p;
      } else {
        const k = 1 - d / 7;
        tx += dir * k * k * 260 * p;
        blur += k * k * 46 * p;
      }
    }
    if (c.type === 'slam') {
      if (d >= -3 && d < 0) scale *= 1 - 0.06 * ((d + 4) / 3) * p; // anticipation
      if (d >= 0 && d < 24) {
        const s = spring({ frame: d, fps: FPS, config: { stiffness: 240, damping: 16 } });
        scale *= interpolate(s, [0, 1], [1 + 0.09 * p, 1]);
        const amp = Math.max(0, 1 - d / 14) * 14 * p;
        shakeX += (random(`sx${c.frame}${d}`) - 0.5) * amp;
        shakeY += (random(`sy${c.frame}${d}`) - 0.5) * amp;
        rot += (random(`sr${c.frame}${d}`) - 0.5) * amp * 0.05;
      }
      if (d >= 0 && d < 5) flash = Math.max(flash, (1 - d / 5) * 0.55 * p);
    }
    if (c.type === 'flash' && d >= 0 && d < 6) flash = Math.max(flash, (1 - d / 6) * 0.7 * p);
  }
  return { tx, blur, scale, shakeX, shakeY, rot, flash };
};

export const MotionBlurDefs: React.FC<{ blur: number }> = ({ blur }) => (
  <svg width={0} height={0} style={{ position: 'absolute' }}>
    <defs>
      <filter id="whipBlur" x="-20%" y="0" width="140%" height="100%">
        <feGaussianBlur stdDeviation={`${blur.toFixed(2)} 0`} />
      </filter>
    </defs>
  </svg>
);

/* ---------- Film grain ---------- */
export const Grain: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ mixBlendMode: 'overlay', opacity: 0.16, pointerEvents: 'none' }}>
      <svg width={W} height={H}>
        <filter id="grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={frame % 24} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width={W} height={H} filter="url(#grain)" />
      </svg>
    </AbsoluteFill>
  );
};

/* ---------- Light leak ấm (amber/emerald, không tím) ---------- */
export const LightLeak: React.FC<{ boost: number }> = ({ boost }) => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const ax = 15 + Math.sin(t * 0.35) * 12;
  const ay = 20 + Math.cos(t * 0.27) * 10;
  const ex = 85 + Math.cos(t * 0.31) * 10;
  const ey = 80 + Math.sin(t * 0.22) * 8;
  return (
    <AbsoluteFill style={{ mixBlendMode: 'screen', pointerEvents: 'none', opacity: 0.55 + boost * 0.8 }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at ${ax}% ${ay}%, rgba(234,179,8,0.18), transparent 38%), radial-gradient(circle at ${ex}% ${ey}%, rgba(16,185,129,0.16), transparent 40%)`,
        }}
      />
    </AbsoluteFill>
  );
};

/* ---------- Letterbox HUD 42px: timecode + phổ beat ---------- */
const tc = (frame: number) => {
  const s = Math.floor(frame / FPS);
  const ff = frame % FPS;
  const p = (n: number) => String(n).padStart(2, '0');
  return `00:${p(Math.floor(s / 60))}:${p(s % 60)}:${p(ff)}`;
};

const ACCENT: Record<string, string> = {
  s01_hook: C.rose,
  s02_reveal: C.emerald,
  s03_macro: C.amber,
  s04_money: C.cyan,
  s05_stocks: C.emerald,
  s06_wait: C.amber,
  s07_honest: C.cyan,
  s08_cta: C.emerald,
};
export const accentOf = (id: string) => ACCENT[id] ?? C.emerald;

export const Letterbox: React.FC<{ energy: number }> = ({ energy }) => {
  const frame = useCurrentFrame();
  const sc = sceneAt(frame);
  const accent = accentOf(sc.id);
  const bar = 42;
  const open = EASE_OUT(interpolate(frame, [0, 18], [0, 1], clamp));
  const prog = frame / TOTAL;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: bar, background: '#000', transform: `translateY(${(open - 1) * bar}px)` }}>
        <div style={{ position: 'absolute', left: 32, top: 12, fontFamily: MONO, fontSize: 15, letterSpacing: 3, color: C.ink, display: 'flex', gap: 14 }}>
          <span style={{ fontWeight: 700 }}>YOURFIN</span>
          <span style={{ opacity: 0.35 }}>//</span>
          <span style={{ color: accent, fontWeight: 700 }}>{sc.pillar}</span>
        </div>
        <div style={{ position: 'absolute', right: 32, top: 12, fontFamily: MONO, fontSize: 15, letterSpacing: 3, color: C.ink, display: 'flex', gap: 18, alignItems: 'center' }}>
          <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 9, background: C.rose, opacity: Math.floor(frame / 15) % 2 ? 1 : 0.25 }} />
          <span>{tc(frame)}</span>
          <span style={{ opacity: 0.45 }}>
            {String(sc.index + 1).padStart(2, '0')} / {String(SCENES.length).padStart(2, '0')}
          </span>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: bar, background: '#000', transform: `translateY(${(1 - open) * bar}px)` }}>
        <div style={{ position: 'absolute', left: 0, top: 0, height: 2, width: `${prog * 100}%`, background: accent }} />
        <div style={{ position: 'absolute', left: 32, top: 13, fontFamily: MONO, fontSize: 14, letterSpacing: 3, color: C.ink, opacity: 0.5 }}>
          MACRO → MONEY → STOCKS
        </div>
        <div style={{ position: 'absolute', right: 32, top: 9, display: 'flex', gap: 3, alignItems: 'flex-end', height: 24 }}>
          {Array.from({ length: 32 }).map((_, i) => {
            const base = 0.18 + 0.5 * random(`b${i}${Math.floor(frame / 2)}`);
            const h = Math.max(2, Math.min(24, base * energy * 24 * (1 - Math.abs(i - 16) / 26)));
            return <div key={i} style={{ width: 3, height: h, background: accent, opacity: 0.85 }} />;
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- Phụ đề 3–4 từ, highlight đúng từ đang đọc ---------- */
type Group = { words: { text: string; start: number; end: number }[]; start: number; end: number };

const buildGroups = (): Group[] => {
  const groups: Group[] = [];
  for (const s of SCENES) {
    const tokens = s.narration.split(/\s+/);
    let cur: Group['words'] = [];
    s.words.forEach((w, i) => {
      const tok = tokens[i] ?? w.text;
      cur.push({ ...w, text: tok.replace(/[.,]$/, '') });
      const breakHere = /[.,!?]$/.test(tok) || cur.length >= 4;
      if (breakHere || i === s.words.length - 1) {
        groups.push({ words: cur, start: cur[0].start, end: cur[cur.length - 1].end });
        cur = [];
      }
    });
  }
  // nối thời gian để phụ đề không nháy tắt giữa các cụm sát nhau
  for (let i = 0; i < groups.length - 1; i++) {
    const gap = groups[i + 1].start - groups[i].end;
    groups[i].end = gap < 10 ? groups[i + 1].start : groups[i].end + 6;
  }
  groups[groups.length - 1].end += 12;
  return groups;
};
const GROUPS = buildGroups();

export const Captions: React.FC<{ hidden: (f: number) => boolean }> = ({ hidden }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (hidden(frame)) return null;
  const g = GROUPS.find((x) => frame >= x.start && frame < x.end);
  if (!g) return null;
  const s = spring({ frame: frame - g.start, fps, config: { stiffness: 260, damping: 20 } });
  const accent = accentOf(sceneAt(frame).id);
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 58,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        transform: `translateY(${(1 - s) * 18}px)`,
        opacity: Math.min(1, s * 1.5),
      }}
    >
      <div
        style={{
          display: 'flex',
          gap: 10,
          padding: '10px 18px',
          background: 'rgba(9,9,11,0.78)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 10,
          fontFamily: DISPLAY,
          fontWeight: 700,
          fontSize: 38,
          letterSpacing: -0.5,
        }}
      >
        {g.words.map((w, i) => {
          const active = frame >= w.start && frame < (g.words[i + 1]?.start ?? g.end);
          const spoken = frame >= w.start;
          return (
            <span
              key={i}
              style={{
                padding: '2px 10px',
                borderRadius: 6,
                background: active ? accent : 'transparent',
                color: active ? C.obsidian : C.ink,
                opacity: spoken ? 1 : 0.38,
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
};

/* ---------- Người dẫn (character sheet) trong khung kính ---------- */
export const Presenter: React.FC<{ pose: string; start: number; end: number; label: string; color?: string }> = ({
  pose,
  start,
  end,
  label,
  color = C.amber,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < start || frame >= end) return null;
  const inS = spring({ frame: frame - start, fps, config: { stiffness: 240, damping: 16 } });
  const out = interpolate(frame, [end - 8, end], [0, 1], clamp);
  const x = 48 - (1 - inS) * 280 - out * 280;
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        bottom: 150,
        width: 210,
        height: 250,
        borderRadius: 14,
        overflow: 'hidden',
        border: `1.5px solid ${color}`,
        boxShadow: '0 30px 80px rgba(0,0,0,0.7)',
        background: C.obsidian,
      }}
    >
      <Img
        src={staticFile(`character-sheet/${pose}.png`)}
        style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.08 + (frame - start) * 0.0015})` }}
      />
      <div
        style={{
          position: 'absolute',
          left: 10,
          bottom: 10,
          fontFamily: MONO,
          fontWeight: 700,
          fontSize: 13,
          letterSpacing: 2,
          color: C.obsidian,
          background: color,
          padding: '4px 8px',
        }}
      >
        {label}
      </div>
    </div>
  );
};
