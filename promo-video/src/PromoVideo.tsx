import React from 'react';
import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { C } from './fonts';
import { Captions, Grain, Letterbox, LightLeak, MotionBlurDefs, useGlobalCamera } from './fx';
import { captionHidden, CUTS, Scenes } from './scenes';
import { FPS, SCENES, TOTAL, VO_OFFSET } from './timeline';

const SFX_FOR: Record<string, { file: string; vol: number; lead: number }> = {
  whip: { file: 'sfx/whip_pan.wav', vol: 0.45, lead: 6 },
  slam: { file: 'sfx/impact_slam.wav', vol: 0.4, lead: 0 },
  flash: { file: 'sfx/glitch_shutter.wav', vol: 0.28, lead: 0 },
};

// Ducking: nhạc nền nhỏ lại khi đang có giọng đọc
const speaking = (f: number) =>
  SCENES.some((s) => s.words.some((w) => f >= w.start - 3 && f <= w.end + 4));

const BEAT_F = (60 / 124) * FPS;
const DRIVE_START = SCENES[1].start;

export const PromoVideo: React.FC = () => {
  const frame = useCurrentFrame();
  const g = useGlobalCamera(CUTS);

  // năng lượng cho phổ letterbox + light leak
  const inDrive = frame >= DRIVE_START;
  const phase = inDrive ? ((frame - DRIVE_START) % BEAT_F) / BEAT_F : 1;
  const energy = (speaking(frame) ? 0.6 : 0.3) + (inDrive ? 0.5 * Math.exp(-phase * 5) : 0);

  return (
    <AbsoluteFill style={{ backgroundColor: C.obsidian, overflow: 'hidden' }}>
      {/* ---------- Âm thanh ---------- */}
      <Audio
        src={staticFile('audio/score_v2.wav')}
        volume={(f) => {
          const duck = speaking(f) ? 0.42 : 0.64;
          return duck * interpolate(f, [TOTAL - 30, TOTAL], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        }}
      />
      <Sequence from={VO_OFFSET} name="voiceover">
        <Audio src={staticFile('audio/narration.mp3')} volume={1} />
      </Sequence>
      {CUTS.map((c, i) => {
        const s = SFX_FOR[c.type];
        return (
          <Sequence key={i} from={Math.max(0, c.frame - s.lead)} durationInFrames={45} name={`sfx ${c.type}`}>
            <Audio src={staticFile(s.file)} volume={s.vol * Math.min(1.2, c.power ?? 1)} />
          </Sequence>
        );
      })}
      <Sequence from={2} durationInFrames={40} name="sfx laser">
        <Audio src={staticFile('sfx/laser_draw.wav')} volume={0.35} />
      </Sequence>

      {/* ---------- Hình ---------- */}
      <MotionBlurDefs blur={g.blur} />
      <AbsoluteFill
        style={{
          transform: `translate(${g.tx + g.shakeX}px, ${g.shakeY}px) rotate(${g.rot}deg) scale(${g.scale})`,
          filter: g.blur > 0.5 ? 'url(#whipBlur)' : undefined,
        }}
      >
        <Scenes />
      </AbsoluteFill>

      <LightLeak boost={g.flash} />
      <AbsoluteFill style={{ background: '#fff', opacity: g.flash * 0.6, mixBlendMode: 'overlay', pointerEvents: 'none' }} />
      <Grain />
      <Captions hidden={captionHidden} />
      <Letterbox energy={energy} />
    </AbsoluteFill>
  );
};
