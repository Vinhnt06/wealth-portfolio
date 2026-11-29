import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REMOTION_BIN = path.join(ROOT, 'node_modules', '.bin', 'remotion');
const TIMESTAMPS = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/audio/timestamps.json'), 'utf8'));
const BEATS = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/audio/beats.json'), 'utf8'));

const NARRATION = path.join(ROOT, 'public/audio/narration.mp3');
const AMBIENT = path.join(ROOT, 'public/audio/ambient_bed.wav');
const OUT_MASTER = path.join(ROOT, 'public/audio/mixed_master.wav');

const sfxMap = {
  low_boom: path.join(ROOT, 'public/sfx/low_boom.wav'),
  sub_braaam: path.join(ROOT, 'public/sfx/sub_braaam.wav'),
  impact_slam: path.join(ROOT, 'public/sfx/impact_slam.wav'),
  whip_pan: path.join(ROOT, 'public/sfx/whip_pan.wav'),
  glitch_shutter: path.join(ROOT, 'public/sfx/glitch_shutter.wav'),
  laser_draw: path.join(ROOT, 'public/sfx/laser_draw.wav'),
  whoosh: path.join(ROOT, 'public/sfx/whoosh.wav'),
  pop: path.join(ROOT, 'public/sfx/pop.wav'),
  tick: path.join(ROOT, 'public/sfx/tick.wav'),
  riser: path.join(ROOT, 'public/sfx/riser.wav'),
};

const totalSec = TIMESTAMPS.totalDurationSec;

// Mix foreground US voiceover (0dB) + 132 BPM trailer pulse (-21dB ducked) + 30 beat-synced cut SFX
const inputs = ['-i', NARRATION, '-i', AMBIENT];
const filterParts = [
  '[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[narr_main]',
  `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=-21dB,atrim=0:${totalSec.toFixed(3)}[bed_ducked]`,
];

const mixLabels = ['[narr_main]', '[bed_ducked]'];
let inputIdx = 2;

for (let i = 0; i < BEATS.cutEvents.length; i++) {
  const ev = BEATS.cutEvents[i];
  const sfxFile = sfxMap[ev.sfx] || sfxMap.whip_pan;
  const delayMs = Math.max(0, Math.round(ev.ms));
  const dbAtten = ev.sfx === 'sub_braaam' ? '-11dB' : ev.sfx === 'impact_slam' ? '-12dB' : '-14dB';

  inputs.push('-i', sfxFile);
  const lbl = `[sfx_${i}]`;
  filterParts.push(
    `[${inputIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${dbAtten},adelay=${delayMs}|${delayMs}${lbl}`
  );
  mixLabels.push(lbl);
  inputIdx++;
}

filterParts.push(
  `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=9[out_a]`
);

const args = [
  'ffmpeg',
  '-y',
  ...inputs,
  '-filter_complex',
  filterParts.join(';'),
  '-map',
  '[out_a]',
  '-t',
  totalSec.toFixed(3),
  '-ar',
  '48000',
  '-ac',
  '2',
  '-c:a',
  'pcm_s16le',
  OUT_MASTER,
];

execFileSync(REMOTION_BIN, args, { cwd: ROOT, stdio: 'inherit' });
console.log(`OK mixed_master.wav mixed with ${BEATS.cutEvents.length} SFX cues at ${OUT_MASTER}`);
