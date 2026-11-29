import timestamps from '../public/audio/timestamps.json';
import storyboard from '../scripts/storyboard.json';

export const FPS = 30;
export const W = 1920;
export const H = 1080;
// Cold open trước khi giọng đọc bắt đầu (phải khớp scripts/generate_score.py)
export const VO_OFFSET = 24;
export const TAIL = 96;
export const TOTAL = timestamps.totalFrames + VO_OFFSET + TAIL;

type Word = { text: string; startMs: number; endMs: number };
type SceneTs = {
  scene_id: string;
  startFrame: number;
  durationInFrames: number;
  words: Word[];
};

export type SceneInfo = {
  id: string;
  index: number;
  start: number;
  end: number;
  pillar: string;
  narration: string;
  words: { text: string; start: number; end: number }[];
};

const tsScenes = timestamps.scenes as SceneTs[];

export const SCENES: SceneInfo[] = tsScenes.map((s, i) => {
  const sb = storyboard.scenes.find((x) => x.scene_id === s.scene_id)!;
  const next = tsScenes[i + 1];
  return {
    id: s.scene_id,
    index: i,
    start: s.startFrame + VO_OFFSET,
    end: next ? next.startFrame + VO_OFFSET : TOTAL,
    pillar: sb.pillar_tag,
    narration: sb.narration_text,
    words: s.words.map((w) => ({
      text: w.text,
      start: Math.round((w.startMs / 1000) * FPS) + VO_OFFSET,
      end: Math.round((w.endMs / 1000) * FPS) + VO_OFFSET,
    })),
  };
});

export const scene = (id: string): SceneInfo => {
  const s = SCENES.find((x) => x.id === id);
  if (!s) throw new Error(`Không có scene ${id}`);
  return s;
};

/** Frame tuyệt đối khi từ `word` (lần xuất hiện thứ `nth`) bắt đầu được đọc trong scene. */
export const cue = (id: string, word: string, nth = 0): number => {
  const s = scene(id);
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const hits = s.words.filter((w) => norm(w.text).startsWith(norm(word)));
  const hit = hits[nth];
  if (!hit) throw new Error(`Không tìm thấy từ "${word}" trong ${id}`);
  return hit.start;
};

export const sceneAt = (frame: number): SceneInfo =>
  SCENES.find((s) => frame >= s.start && frame < s.end) ?? (frame < SCENES[0].start ? SCENES[0] : SCENES[SCENES.length - 1]);
