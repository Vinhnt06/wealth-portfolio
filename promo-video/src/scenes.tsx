import React from 'react';
import { AbsoluteFill, Img, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { clamp, EASE_IO, EASE_OUT, Laser, project, RingLock, Shot, Tag } from './camera';
import { C, DISPLAY, MONO, SERIF } from './fonts';
import { BlueprintGrid, CrashChart, CycleClock, RsMeter, SlamWord, StageChecks, Wordmark } from './kinetic';
import { CutFx, Presenter } from './fx';
import { cue, scene, TOTAL, W } from './timeline';

const A = {
  hero: 'assets/capture_landing_hero.png',
  market: 'assets/capture_market_overview.png',
  macro: 'assets/capture_dashboard_macro.png',
  flow: 'assets/capture_sector_flow.png',
  rrg: 'assets/capture_rrg_matrix.png',
  screener: 'assets/capture_minervini_screener.png',
  strategy: 'assets/capture_stock_strategy.png',
  expectancy: 'assets/capture_expectancy_rr.png',
};

/** Một micro-cut: [a, b) frame tuyệt đối. */
const Cut: React.FC<{ a: number; b: number; name: string; children: React.ReactNode }> = ({ a, b, name, children }) => (
  <Sequence from={a} durationInFrames={b - a} name={name}>
    {children}
  </Sequence>
);

/* ======================= Mốc thời gian (từ giọng đọc) ======================= */
const S1 = scene('s01_hook');
const S2 = scene('s02_reveal');
const S3 = scene('s03_macro');
const S4 = scene('s04_money');
const S5 = scene('s05_stocks');
const S6 = scene('s06_wait');
const S7 = scene('s07_honest');
const S8 = scene('s08_cta');

const T = {
  most: cue('s01_hook', 'most'),
  traders: cue('s01_hook', 'traders'),
  dont: cue('s01_hook', 'dont'),
  lose: cue('s01_hook', 'lose'),
  on: cue('s01_hook', 'on'),
  bad: cue('s01_hook', 'bad'),
  stocks: cue('s01_hook', 'stocks'),
  they: cue('s01_hook', 'they'),
  bad2: cue('s01_hook', 'bad', 1),
  timing: cue('s01_hook', 'timing'),
  order: cue('s02_reveal', 'order'),
  gdp: cue('s03_macro', 'gdp'),
  inflation: cue('s03_macro', 'inflation'),
  rates: cue('s03_macro', 'rates'),
  dollar: cue('s03_macro', 'dollar'),
  one: cue('s03_macro', 'one'),
  phase: cue('s03_macro', 'phase'),
  and: cue('s03_macro', 'and'),
  next: cue('s03_macro', 'next'),
  eleven: cue('s04_money', 'eleven'),
  tracked: cue('s04_money', 'tracked'),
  live: cue('s04_money', 'live'),
  leading: cue('s04_money', 'leading'),
  whos2: cue('s04_money', "who's", 1),
  fading: cue('s04_money', 'fading'),
  eight: cue('s05_stocks', 'eight'),
  a: cue('s05_stocks', 'a'),
  from: cue('s05_stocks', 'from'),
  turns: cue('s06_wait', 'turns'),
  it: cue('s06_wait', 'it'),
  wait: cue('s06_wait', 'wait'),
  edge: cue('s07_honest', 'edge'),
  noise: cue('s07_honest', 'noise'),
  guessing: cue('s08_cta', 'guessing'),
  trade: cue('s08_cta', 'trade'),
  yourfin: cue('s08_cta', 'yourfin'),
};

// Điểm cắt cảnh (ngoài các mốc đầu scene)
const K = {
  chart: T.stocks + 18,
  wheel: T.gdp - 4,
  wheel2: T.inflation,
  clock: T.dollar - 6,
  bar: T.one + 13,
  barNext: T.and - 4,
  flowCards: T.eleven,
  flowChart: T.tracked,
  rrg: T.leading - 8,
  rrgFade: T.whos2,
  checks: T.eight,
  rs: T.a,
  rsMeter: T.from - 6,
  chart2: T.turns + 10,
  verdict: T.it,
  stats: T.edge + 8,
  fly: T.trade,
};

/** Các cú cắt toàn khung (whip, slam, flash) — dùng cho camera toàn cục và SFX. */
export const CUTS: CutFx[] = [
  { frame: T.bad, type: 'slam', power: 0.8 },
  { frame: K.chart, type: 'whip', dir: 1 },
  { frame: T.bad2, type: 'slam', power: 1 },
  { frame: S2.start, type: 'slam', power: 1 },
  { frame: S2.start + 33, type: 'whip', dir: 1, power: 0.8 },
  { frame: K.wheel, type: 'flash', power: 0.6 },
  { frame: K.wheel2, type: 'whip', dir: -1, power: 0.6 },
  { frame: K.clock, type: 'flash', power: 0.8 },
  { frame: K.bar, type: 'whip', dir: 1 },
  { frame: S4.start, type: 'flash', power: 0.6 },
  { frame: K.flowCards, type: 'whip', dir: 1, power: 0.7 },
  { frame: K.flowChart, type: 'whip', dir: -1, power: 0.6 },
  { frame: K.rrg, type: 'whip', dir: 1 },
  { frame: K.rrgFade, type: 'whip', dir: -1, power: 0.5 },
  { frame: S5.start, type: 'flash', power: 0.6 },
  { frame: K.checks, type: 'slam', power: 0.5 },
  { frame: K.rs, type: 'whip', dir: 1 },
  { frame: K.rsMeter, type: 'flash', power: 0.6 },
  { frame: S6.start, type: 'whip', dir: -1, power: 0.8 },
  { frame: K.verdict, type: 'whip', dir: 1 },
  { frame: T.wait, type: 'slam', power: 1.3 },
  { frame: S7.start, type: 'flash', power: 0.5 },
  { frame: K.stats, type: 'whip', dir: -1, power: 0.6 },
  { frame: S8.start, type: 'flash', power: 0.7 },
  { frame: K.fly, type: 'whip', dir: 1, power: 0.6 },
  { frame: T.yourfin, type: 'slam', power: 1.2 },
];

/** Thời điểm ẩn phụ đề (khi chữ to trên màn hình đã nói thay). */
export const captionHidden = (f: number) =>
  f < S1.end || (f >= S2.start && f < S2.start + 33) || (f >= S3.start && f < K.wheel) || (f >= K.clock && f < K.bar) || (f >= K.checks && f < K.rs) || f >= T.wait && f < S7.start || f >= K.fly;

/* ======================= Scene 1 — HOOK ======================= */
const ColdOpen: React.FC = () => {
  const frame = useCurrentFrame();
  const w = EASE_OUT(interpolate(frame, [2, 22], [0, 1], clamp));
  return (
    <AbsoluteFill style={{ background: C.obsidian }}>
      <BlueprintGrid opacity={0.035} />
      <div style={{ position: 'absolute', top: 540, left: W / 2 - 700 * w, width: 1400 * w, height: 1.5, background: C.rose, boxShadow: `0 0 24px ${C.rose}` }} />
      <div
        style={{
          position: 'absolute',
          top: 566,
          width: '100%',
          textAlign: 'center',
          fontFamily: MONO,
          fontSize: 20,
          letterSpacing: 8,
          color: C.rose,
          opacity: frame % 6 < 4 ? interpolate(frame, [6, 12], [0, 0.9], clamp) : 0.2,
        }}
      >
        VN-INDEX · RETAIL P&amp;L
      </div>
    </AbsoluteFill>
  );
};

const Hook1: React.FC = () => {
  const frame = useCurrentFrame();
  const a = S1.start;
  const push = interpolate(frame, [0, T.bad - a], [1, 1.06], clamp);
  return (
    <AbsoluteFill style={{ background: C.obsidian, alignItems: 'flex-start', justifyContent: 'center', paddingLeft: 170 }}>
      <BlueprintGrid opacity={0.035} />
      <div style={{ transform: `scale(${push})`, transformOrigin: '0% 50%' }}>
        <div style={{ display: 'flex', gap: 34 }}>
          <SlamWord text="MOST" at={T.most - a} size={150} />
          <SlamWord text="TRADERS" at={T.traders - a} size={150} />
        </div>
        <div style={{ display: 'flex', gap: 30, marginTop: 18, alignItems: 'baseline' }}>
          <SlamWord text="don't lose" at={T.dont - a} size={150} serif color={C.dim} />
          <SlamWord text="on…" at={T.on - a} size={150} serif color={C.dim} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Hook2: React.FC = () => {
  const frame = useCurrentFrame();
  const a = T.bad;
  const strike = EASE_OUT(interpolate(frame, [T.stocks - a + 6, T.stocks - a + 16], [0, 1], clamp));
  return (
    <AbsoluteFill style={{ background: C.obsidian, alignItems: 'center', justifyContent: 'center' }}>
      <BlueprintGrid opacity={0.035} />
      <div style={{ position: 'relative', display: 'flex', gap: 50 }}>
        <SlamWord text="BAD" at={0} size={235} />
        <SlamWord text="STOCKS." at={T.stocks - a} size={235} />
        <div style={{ position: 'absolute', left: -20, top: '48%', height: 18, width: `${strike * 104}%`, background: C.rose, boxShadow: `0 0 30px ${C.rose}` }} />
      </div>
      <div
        style={{
          position: 'absolute',
          top: 760,
          fontFamily: MONO,
          fontWeight: 700,
          fontSize: 26,
          letterSpacing: 8,
          color: C.rose,
          opacity: strike,
        }}
      >
        NOT THE REAL PROBLEM
      </div>
    </AbsoluteFill>
  );
};

const Hook3: React.FC = () => (
  <AbsoluteFill style={{ background: C.obsidian }}>
    <BlueprintGrid opacity={0.04} />
    <CrashChart start={0} drawFrames={T.bad2 - K.chart - 2} />
    <div style={{ position: 'absolute', left: 140, top: 120, fontFamily: MONO, fontWeight: 700, fontSize: 24, letterSpacing: 6, color: C.dim }}>
      THEY LOSE ON…
    </div>
  </AbsoluteFill>
);

const Hook4: React.FC = () => {
  const frame = useCurrentFrame();
  const a = T.bad2;
  const zoom = interpolate(frame, [0, S1.end - a], [1, 1.05], clamp);
  return (
    <AbsoluteFill style={{ background: C.obsidian }}>
      <CrashChart start={-100} blur={10} dim={0.35} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${zoom})` }}>
        <div style={{ display: 'flex', gap: 48, alignItems: 'baseline' }}>
          <SlamWord text="BAD" at={0} size={245} />
          <SlamWord text="TIMING." at={T.timing - a} size={245} color={C.amber} from={1.9} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/* ======================= Scene 2 — REVEAL ======================= */
const Reveal1: React.FC = () => {
  const frame = useCurrentFrame();
  const glow = interpolate(frame, [0, 30], [0.0, 0.35], clamp);
  return (
    <AbsoluteFill style={{ background: C.obsidian, alignItems: 'center', justifyContent: 'center' }}>
      <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 55%, rgba(16,185,129,${glow}), transparent 45%)` }} />
      <div style={{ transform: `scale(${interpolate(frame, [0, 33], [1, 1.07], clamp)})` }}>
        <Wordmark start={2} size={260} />
      </div>
    </AbsoluteFill>
  );
};

const OrderStrip: React.FC<{ start: number; y: number }> = ({ start, y }) => {
  const items = [
    { t: '01  MACRO', c: C.amber },
    { t: '02  MONEY', c: C.cyan },
    { t: '03  STOCKS', c: C.emerald },
  ];
  return (
    <>
      {items.map((it, i) => (
        <Tag key={it.t} x={W / 2 + (i - 1) * 330} y={y} start={start + i * 5} text={it.t} color={it.c} align="center" size={28} />
      ))}
    </>
  );
};

/* ======================= Scene 3 — MACRO ======================= */
const MacroTags: React.FC = () => {
  const items: [string, number][] = [
    ['GDP', T.gdp],
    ['INFLATION', T.inflation],
    ['RATES', T.rates],
    ['USD', T.dollar],
  ];
  return (
    <>
      {items.map(([t, at], i) => (
        <Tag key={t} x={1430} y={240 + i * 92} start={at - K.wheel} text={`0${i + 1} ${t}`} color={C.amber} size={30} solid={i === items.length - 1} />
      ))}
    </>
  );
};

/* ======================= Scene 8 — CTA (anatomy + fly) ======================= */
const AnatomyExplode: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const sep = EASE_OUT(interpolate(frame, [0, dur * 0.7], [0, 1], clamp));
  const rot = interpolate(frame, [0, dur], [-38, -26], clamp);
  const layers = [A.market, A.macro, A.screener];
  return (
    <AbsoluteFill style={{ background: C.obsidian, perspective: 2400 }}>
      <BlueprintGrid opacity={0.04} />
      <AbsoluteFill style={{ transformStyle: 'preserve-3d', transform: `translateY(40px) rotateX(55deg) rotateZ(${rot}deg) scale(0.78)` }}>
        {layers.map((src, i) => (
          <div
            key={src}
            style={{
              position: 'absolute',
              inset: 0,
              transform: `translateZ(${i * 170 * sep}px)`,
              borderRadius: 16,
              overflow: 'hidden',
              border: `1.5px solid ${[C.emerald, C.amber, C.cyan][i]}`,
              opacity: i === 0 ? 1 : 0.92,
              boxShadow: '0 40px 120px rgba(0,0,0,0.6)',
            }}
          >
            <Img src={staticFile(src)} style={{ width: '100%', height: '100%' }} />
          </div>
        ))}
      </AbsoluteFill>
      {['MARKET', 'MACRO', 'STOCKS'].map((l, i) => (
        <Tag key={l} x={1460} y={690 - i * 150 * sep - 40} start={4 + i * 4} text={`Z ${i * 85}  ·  ${l}`} color={[C.emerald, C.amber, C.cyan][i]} size={22} />
      ))}
    </AbsoluteFill>
  );
};

const FlyThrough: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const z = interpolate(frame, [0, dur], [0, 3400], { ...clamp, easing: EASE_IO });
  const planes = [A.macro, A.flow, A.rrg, A.screener, A.strategy];
  const txt = spring({ frame: frame - 6, fps, config: { stiffness: 200, damping: 18 } });
  return (
    <AbsoluteFill style={{ background: C.obsidian, perspective: 1400, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transformStyle: 'preserve-3d', transform: `translateZ(${z}px) rotateY(${interpolate(frame, [0, dur], [6, -6])}deg)` }}>
        {planes.map((src, i) => {
          const pz = -600 - i * 800;
          const px = (i % 2 ? 1 : -1) * 560;
          const py = (i % 3) * 90 - 90;
          return (
            <div
              key={src}
              style={{
                position: 'absolute',
                left: W / 2 - 480 + px,
                top: 540 - 270 + py,
                width: 960,
                height: 540,
                transform: `translateZ(${pz}px)`,
                borderRadius: 12,
                overflow: 'hidden',
                border: '1px solid rgba(255,255,255,0.12)',
                boxShadow: '0 30px 90px rgba(0,0,0,0.7)',
              }}
            >
              <Img src={staticFile(src)} style={{ width: '100%', height: '100%' }} />
            </div>
          );
        })}
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, rgba(9,9,11,0.55), rgba(9,9,11,0.2) 60%)' }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div
          style={{
            fontFamily: SERIF,
            fontStyle: 'italic',
            fontSize: 190,
            color: C.ink,
            letterSpacing: '-0.02em',
            opacity: txt,
            transform: `translateY(${(1 - txt) * 40}px)`,
            filter: `blur(${(1 - txt) * 12}px)`,
            textShadow: '0 10px 60px rgba(0,0,0,0.9)',
          }}
        >
          Trade the <span style={{ color: C.emerald }}>cycle.</span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const EndCard: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const sub = interpolate(frame, [18, 30], [0, 1], clamp);
  const ring = EASE_OUT(interpolate(frame, [0, 26], [0, 1], clamp));
  const fade = interpolate(frame, [dur - 20, dur], [1, 0], clamp);
  return (
    <AbsoluteFill style={{ background: C.obsidian, opacity: fade }}>
      <AbsoluteFill style={{ background: 'radial-gradient(circle at 50% 50%, rgba(16,185,129,0.22), transparent 42%)' }} />
      <svg width={W} height={1080} style={{ position: 'absolute' }}>
        <circle cx={W / 2} cy={520} r={430} fill="none" stroke={C.emerald} strokeOpacity={0.35} strokeWidth={1.5} strokeDasharray={2702} strokeDashoffset={2702 * (1 - ring)} transform={`rotate(-90 ${W / 2} 520)`} />
        <circle cx={W / 2} cy={520} r={460} fill="none" stroke={C.ink} strokeOpacity={0.08} strokeDasharray="2 10" transform={`rotate(${frame * 0.6} ${W / 2} 520)`} />
      </svg>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 26 }}>
        <div style={{ transform: `scale(${interpolate(frame, [0, dur], [1, 1.05])})` }}>
          <Wordmark start={0} size={230} />
        </div>
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 26, letterSpacing: 10, color: C.ink, opacity: sub * 0.85 }}>
          MACRO <span style={{ color: C.amber }}>·</span> MONEY <span style={{ color: C.amber }}>·</span> STOCKS
        </div>
        <div style={{ fontFamily: SERIF, fontStyle: 'italic', fontSize: 44, color: C.emerald, opacity: interpolate(frame, [28, 40], [0, 1], clamp) }}>
          Trade the cycle.
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/* ======================= Ghép toàn bộ ======================= */
export const Scenes: React.FC = () => {
  return (
    <>
      {/* ---- S1 HOOK ---- */}
      <Cut a={0} b={S1.start} name="cold-open">
        <ColdOpen />
      </Cut>
      <Cut a={S1.start} b={T.bad} name="hook-1 most traders">
        <Hook1 />
      </Cut>
      <Cut a={T.bad} b={K.chart} name="hook-2 bad stocks">
        <Hook2 />
      </Cut>
      <Cut a={K.chart} b={T.bad2} name="hook-3 chart">
        <Hook3 />
      </Cut>
      <Cut a={T.bad2} b={S1.end} name="hook-4 bad timing">
        <Hook4 />
      </Cut>

      {/* ---- S2 REVEAL ---- */}
      <Cut a={S2.start} b={S2.start + 33} name="reveal-1 wordmark">
        <Reveal1 />
      </Cut>
      <Cut a={S2.start + 33} b={T.order + 6} name="reveal-2 tilt">
        <Shot src={A.hero} dur={T.order + 6 - S2.start - 33} from={{ x: 0.5, y: 0.5, z: 0.74, rx: 26 }} to={{ x: 0.5, y: 0.46, z: 0.98, rx: 6 }} />
      </Cut>
      <Cut a={T.order + 6} b={S2.end} name="reveal-3 push">
        <Shot src={A.hero} dur={S2.end - T.order - 6} from={{ x: 0.5, y: 0.47, z: 1.45, ry: -4 }} to={{ x: 0.5, y: 0.5, z: 1.7, ry: 2 }} />
      </Cut>
      <Sequence from={T.order} durationInFrames={S2.end - T.order} name="order strip">
        <OrderStrip start={0} y={130} />
      </Sequence>

      {/* ---- S3 MACRO ---- */}
      <Cut a={S3.start} b={K.wheel} name="macro-1 economy first">
        <Shot src={A.macro} dur={K.wheel - S3.start} from={{ x: 0.5, y: 0.45, z: 0.86, ry: -18, rx: 6 }} to={{ x: 0.46, y: 0.4, z: 1.05, ry: -6, rx: 2 }}>
          {() => (
            <div style={{ position: 'absolute', left: 140, top: 640 }}>
              <SlamWord text="Economy" at={2} size={170} serif />
              <span style={{ display: 'inline-block', width: 34 }} />
              <SlamWord text="first." at={14} size={170} serif color={C.amber} />
            </div>
          )}
        </Shot>
      </Cut>
      <Cut a={K.wheel} b={K.wheel2} name="macro-2 wheel">
        <Shot src={A.macro} dur={K.wheel2 - K.wheel} from={{ x: 0.335, y: 0.33, z: 2.0, rz: -2 }} to={{ x: 0.335, y: 0.33, z: 2.3 }}>
          {(cam) => {
            const p = project(cam, 0.335, 0.33);
            return <RingLock sx={p.sx} sy={p.sy} r={300} start={4} label="4-PHASE CLOCK" color={C.amber} side="left" />;
          }}
        </Shot>
      </Cut>
      <Cut a={K.wheel2} b={K.clock} name="macro-3 wheel angle">
        <Shot src={A.macro} dur={K.clock - K.wheel2} from={{ x: 0.3, y: 0.36, z: 2.3, ry: 10 }} to={{ x: 0.34, y: 0.31, z: 2.55, ry: 3 }} />
      </Cut>
      <Cut a={K.clock} b={K.bar} name="macro-4 cycle clock">
        <AbsoluteFill style={{ background: C.obsidian }}>
          <BlueprintGrid opacity={0.04} />
          <CycleClock start={0} dur={K.bar - K.clock} />
        </AbsoluteFill>
      </Cut>
      <Sequence from={K.wheel} durationInFrames={K.bar - K.wheel} name="macro tags">
        <MacroTags />
        <Presenter pose="pointing_chart" start={0} end={K.clock - K.wheel} label="ECONOMY FIRST" color={C.amber} />
      </Sequence>
      <Cut a={K.bar} b={K.barNext} name="macro-5 phase bar">
        <Shot src={A.macro} dur={K.barNext - K.bar} from={{ x: 0.6, y: 0.17, z: 2.3 }} to={{ x: 0.68, y: 0.17, z: 2.5 }} ease={EASE_IO}>
          {(cam) => {
            const a = project(cam, 0.512, 0.168);
            const b = project(cam, 0.792, 0.168);
            return (
              <>
                <Laser x1={a.sx} x2={b.sx} y={a.sy + 38} start={2} dur={20} color={C.cyan} />
                <Tag x={b.sx} y={a.sy + 80} start={T.phase - K.bar} text="NOW · EXPANSION · 68%" color={C.cyan} align="center" size={28} solid />
              </>
            );
          }}
        </Shot>
      </Cut>
      <Cut a={K.barNext} b={S3.end} name="macro-6 next">
        <Shot src={A.macro} dur={S3.end - K.barNext} from={{ x: 0.76, y: 0.165, z: 2.5 }} to={{ x: 0.84, y: 0.165, z: 2.8 }} ease={EASE_IO}>
          {(cam) => {
            const p = project(cam, 0.925, 0.168);
            return <RingLock sx={p.sx} sy={p.sy} r={70} start={T.next - K.barNext - 6} label="NEXT · LATE CYCLE" color={C.amber} side="left" />;
          }}
        </Shot>
      </Cut>

      {/* ---- S4 MONEY ---- */}
      <Cut a={S4.start} b={K.flowCards} name="money-1">
        <Shot src={A.flow} dur={K.flowCards - S4.start} from={{ x: 0.56, y: 0.48, z: 0.9, rx: 16 }} to={{ x: 0.56, y: 0.43, z: 1.08, rx: 4 }} />
      </Cut>
      <Cut a={K.flowCards} b={K.flowChart} name="money-2 cards">
        <Shot src={A.flow} dur={K.flowChart - K.flowCards} from={{ x: 0.42, y: 0.4, z: 1.9 }} to={{ x: 0.66, y: 0.4, z: 1.95 }} ease={EASE_IO}>
          {() => (
            <div style={{ position: 'absolute', left: 120, top: 640, display: 'flex', alignItems: 'baseline', gap: 26 }}>
              <SlamWord text="11" at={0} size={230} color={C.cyan} />
              <SlamWord text="sectors" at={8} size={110} serif />
            </div>
          )}
        </Shot>
      </Cut>
      <Cut a={K.flowChart} b={K.rrg} name="money-3 live chart">
        <Shot src={A.flow} dur={K.rrg - K.flowChart} from={{ x: 0.5, y: 0.75, z: 1.5, ry: -6 }} to={{ x: 0.64, y: 0.73, z: 1.7 }}>
          {(_, f) => (
            <Tag x={1500} y={130} start={T.live - K.flowChart} text={f % 20 < 12 ? '●  LIVE' : '○  LIVE'} color={C.rose} size={30} />
          )}
        </Shot>
      </Cut>
      <Cut a={K.rrg} b={K.rrgFade} name="money-4 rrg leading">
        <Shot src={A.rrg} dur={K.rrgFade - K.rrg} from={{ x: 0.6, y: 0.47, z: 1.6 }} to={{ x: 0.63, y: 0.45, z: 2.0 }}>
          {(cam) => {
            const p = project(cam, 0.645, 0.46);
            return <RingLock sx={p.sx} sy={p.sy} r={120} start={6} label="LEADING" color={C.emerald} side="right" />;
          }}
        </Shot>
      </Cut>
      <Cut a={K.rrgFade} b={S4.end} name="money-5 rrg fading">
        <Shot src={A.rrg} dur={S4.end - K.rrgFade} from={{ x: 0.5, y: 0.6, z: 1.9 }} to={{ x: 0.47, y: 0.63, z: 2.2 }}>
          {(cam) => {
            const p = project(cam, 0.458, 0.63);
            return <RingLock sx={p.sx} sy={p.sy} r={110} start={T.fading - K.rrgFade - 4} label="FADING" color={C.rose} side="left" />;
          }}
        </Shot>
      </Cut>

      {/* ---- S5 STOCKS ---- */}
      <Cut a={S5.start} b={K.checks} name="stocks-1 screener">
        <Shot src={A.screener} dur={K.checks - S5.start} from={{ x: 0.36, y: 0.32, z: 1.2, rx: 10, ry: 10 }} to={{ x: 0.3, y: 0.27, z: 1.65, rx: 2, ry: 2 }} />
      </Cut>
      <Cut a={K.checks} b={K.rs} name="stocks-2 8 checks">
        <Shot src={A.screener} dur={K.rs - K.checks} from={{ x: 0.5, y: 0.7, z: 1.1 }} to={{ x: 0.52, y: 0.7, z: 1.2 }} tint="rgba(9,9,11,0.25)" focus={0}>
          {() => (
            <>
              <AbsoluteFill style={{ background: 'rgba(9,9,11,0.72)' }} />
              <StageChecks start={2} stagger={4} />
            </>
          )}
        </Shot>
      </Cut>
      <Cut a={K.rs} b={K.rsMeter} name="stocks-3 RS 98">
        <Shot src={A.screener} dur={K.rsMeter - K.rs} from={{ x: 0.6, y: 0.8, z: 2.1 }} to={{ x: 0.66, y: 0.82, z: 2.6 }}>
          {(cam) => {
            const p = project(cam, 0.6795, 0.818);
            return <RingLock sx={p.sx} sy={p.sy} r={70} start={5} label="RS 98" sub="STRENGTH SCORE" color={C.emerald} side="left" />;
          }}
        </Shot>
      </Cut>
      <Cut a={K.rsMeter} b={S5.end} name="stocks-4 RS meter">
        <AbsoluteFill style={{ background: C.obsidian }}>
          <BlueprintGrid opacity={0.04} />
          <RsMeter start={0} dur={S5.end - K.rsMeter} />
        </AbsoluteFill>
      </Cut>

      {/* ---- S6 WAIT ---- */}
      <Cut a={S6.start} b={K.chart2} name="wait-1 chart">
        <Shot src={A.strategy} dur={K.chart2 - S6.start} from={{ x: 0.3, y: 0.58, z: 1.6, ry: 8 }} to={{ x: 0.46, y: 0.56, z: 1.7, ry: 2 }} ease={EASE_IO} />
      </Cut>
      <Cut a={K.chart2} b={K.verdict} name="wait-2 against you">
        <Shot
          src={A.strategy}
          dur={K.verdict - K.chart2}
          from={{ x: 0.52, y: 0.62, z: 2.1, rz: -1.5 }}
          to={{ x: 0.58, y: 0.6, z: 2.35 }}
          tint="rgba(244,63,94,0.28)"
        />
      </Cut>
      <Cut a={K.verdict} b={T.wait} name="wait-3 verdict">
        <Shot src={A.strategy} dur={T.wait - K.verdict} from={{ x: 0.82, y: 0.44, z: 2.0 }} to={{ x: 0.807, y: 0.456, z: 3.4 }} ease={EASE_IO}>
          {(cam) => {
            const p = project(cam, 0.807, 0.456);
            return <RingLock sx={p.sx} sy={p.sy} r={130} start={8} color={C.amber} />;
          }}
        </Shot>
        <Presenter pose="skeptical" start={0} end={T.wait - K.verdict} label="THE HARD PART" color={C.amber} />
      </Cut>
      <Cut a={T.wait} b={S6.end} name="wait-4 WAIT slam">
        <WaitSlam dur={S6.end - T.wait} />
      </Cut>

      {/* ---- S7 HONEST ---- */}
      <Cut a={S7.start} b={K.stats} name="honest-1 interval">
        <Shot src={A.expectancy} dur={K.stats - S7.start} from={{ x: 0.36, y: 0.16, z: 1.38, ry: -4 }} to={{ x: 0.39, y: 0.15, z: 1.5 }} ease={EASE_IO}>
          {(cam) => {
            const a = project(cam, 0.128, 0.116);
            const b = project(cam, 0.665, 0.116);
            return <Laser x1={a.sx} x2={b.sx} y={a.sy + 14} start={4} dur={T.edge - S7.start} color={C.amber} />;
          }}
        </Shot>
      </Cut>
      <Cut a={K.stats} b={S8.start} name="honest-2 stats">
        <Shot src={A.expectancy} dur={S8.start - K.stats} from={{ x: 0.46, y: 0.72, z: 1.7, rx: 8 }} to={{ x: 0.46, y: 0.7, z: 1.3, rx: 2 }}>
          {() => (
            <>
              <Tag x={W / 2} y={150} start={T.noise - K.stats} text="EDGE  —  OR NOISE?" color={C.amber} align="center" size={34} solid />
            </>
          )}
        </Shot>
      </Cut>

      {/* ---- S8 CTA ---- */}
      <Cut a={S8.start} b={K.fly} name="cta-1 anatomy">
        <AnatomyExplode dur={K.fly - S8.start} />
      </Cut>
      <Cut a={K.fly} b={T.yourfin} name="cta-2 fly">
        <FlyThrough dur={T.yourfin - K.fly} />
      </Cut>
      <Cut a={T.yourfin} b={TOTAL} name="cta-3 end card">
        <EndCard dur={TOTAL - T.yourfin} />
      </Cut>
    </>
  );
};

const WaitSlam: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const ca = Math.max(0, 1 - frame / 10) * 16;
  const zoom = interpolate(frame, [0, dur], [1, 1.07]);
  const sub = interpolate(frame, [10, 18], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ background: C.obsidian, alignItems: 'center', justifyContent: 'center' }}>
      <AbsoluteFill style={{ background: 'radial-gradient(circle at 50% 50%, rgba(234,179,8,0.16), transparent 50%)' }} />
      <div
        style={{
          transform: `scale(${zoom})`,
          fontFamily: DISPLAY,
          fontWeight: 900,
          fontSize: 420,
          letterSpacing: '-0.06em',
          color: C.amber,
          lineHeight: 1,
          textShadow: `${ca}px 0 0 rgba(244,63,94,0.75), ${-ca}px 0 0 rgba(6,182,212,0.75)`,
        }}
      >
        <SlamWord text="WAIT." at={0} size={420} color={C.amber} from={1.9} />
      </div>
      <div style={{ position: 'absolute', top: 790, fontFamily: MONO, fontWeight: 700, fontSize: 26, letterSpacing: 8, color: C.ink, opacity: sub * 0.8 }}>
        NO NEW POSITIONS · MARKET UNFAVORABLE
      </div>
    </AbsoluteFill>
  );
};
