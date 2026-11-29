#!/usr/bin/env python3
"""
Procedural Cinema Trailer Audio & Beat Engine (48kHz stereo WAV + beats.json).
Generates:
- 5 cinema SFX: sub_braaam.wav, impact_slam.wav, whip_pan.wav, glitch_shutter.wav, laser_draw.wav
- Retains/refreshes baseline SFX: low_boom.wav, whoosh.wav, pop.wav, tick.wav, riser.wav
- Energetic 132 BPM dark-tech trailer score: public/audio/ambient_bed.wav
- Frame-accurate cuts & voice+kick envelope: public/audio/beats.json
"""
import json
import math
import random
import struct
import subprocess
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT / "public" / "sfx"
AUDIO_DIR = ROOT / "public" / "audio"
TIMESTAMPS_PATH = AUDIO_DIR / "timestamps.json"
NARRATION_MP3 = AUDIO_DIR / "narration.mp3"
REMOTION_BIN = ROOT / "node_modules" / ".bin" / "remotion"
SR = 48000
FPS = 30
BPM = 132.0


def write_wav(path: Path, samples_l: list[float], samples_r: list[float] | None = None) -> None:
    if samples_r is None:
        samples_r = samples_l
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        frames = bytearray()
        for l_val, r_val in zip(samples_l, samples_r):
            li = max(-32767, min(32767, int(l_val * 32767)))
            ri = max(-32767, min(32767, int(r_val * 32767)))
            frames += struct.pack("<hh", li, ri)
        wf.writeframes(bytes(frames))


def make_low_boom() -> None:
    n = int(SR * 0.85)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        freq = 92.0 * math.exp(-t * 4.5) + 34.0
        phase += 2.0 * math.pi * freq / SR
        env = math.exp(-t * 4.2) * (1.0 - math.exp(-t * 140.0))
        out.append(0.75 * env * (math.sin(phase) + 0.25 * math.sin(phase * 2.0) * math.exp(-t * 9.0)))
    write_wav(SFX_DIR / "low_boom.wav", out)


def make_sub_braaam() -> None:
    dur = 1.25
    n = int(SR * dur)
    rng = random.Random(101)
    out_l, out_r = [], []
    lp = 0.0
    for i in range(n):
        t = i / SR
        env = math.exp(-t * 2.2) * (1.0 - math.exp(-t * 90.0))
        # Rich D1 (36.7Hz) + D2 (73.4Hz) + gritty odd harmonics
        f0 = 36.71 * (1.0 + 0.18 * math.exp(-t * 18.0))
        brass = (
            0.55 * math.sin(2 * math.pi * f0 * t)
            + 0.42 * math.sin(2 * math.pi * f0 * 2.0 * t)
            + 0.24 * math.tanh(2.2 * math.sin(2 * math.pi * f0 * 3.0 * t))
            + 0.14 * math.sin(2 * math.pi * (f0 * 4.02) * t)
        )
        lp += 0.08 * (rng.uniform(-1.0, 1.0) - lp)
        grit = 0.18 * lp * math.exp(-t * 3.5)
        out_l.append(max(-0.98, min(0.98, 0.72 * env * (brass + grit))))
        out_r.append(max(-0.98, min(0.98, 0.72 * env * (brass * 0.96 + grit))))
    write_wav(SFX_DIR / "sub_braaam.wav", out_l, out_r)


def make_impact_slam() -> None:
    dur = 0.42
    n = int(SR * dur)
    rng = random.Random(7)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        freq = 165.0 * math.exp(-t * 28.0) + 42.0
        phase += 2.0 * math.pi * freq / SR
        punch = math.exp(-t * 11.0) * math.sin(phase)
        snap = math.exp(-t * 85.0) * rng.uniform(-0.8, 0.8)
        out.append(max(-0.95, min(0.95, 0.82 * (punch + 0.45 * snap))))
    write_wav(SFX_DIR / "impact_slam.wav", out)


def make_whip_pan() -> None:
    dur = 0.34
    n = int(SR * dur)
    rng = random.Random(42)
    lp1 = lp2 = 0.0
    out_l, out_r = [], []
    for i in range(n):
        t = i / SR
        norm = t / dur
        env = math.sin(math.pi * norm) ** 1.25
        cutoff = 0.06 + 0.48 * math.sin(math.pi * norm)
        noise = rng.uniform(-1.0, 1.0)
        lp1 += cutoff * (noise - lp1)
        lp2 += cutoff * 0.75 * (lp1 - lp2)
        pan_l = math.cos(norm * math.pi * 0.5)
        pan_r = math.sin(norm * math.pi * 0.5)
        sig = 0.75 * env * lp2
        out_l.append(sig * (0.35 + 0.65 * pan_l))
        out_r.append(sig * (0.35 + 0.65 * pan_r))
    write_wav(SFX_DIR / "whip_pan.wav", out_l, out_r)


def make_glitch_shutter() -> None:
    dur = 0.14
    n = int(SR * dur)
    rng = random.Random(303)
    out_l, out_r = [], []
    for i in range(n):
        t = i / SR
        gate = 1.0 if (i // 750) % 2 == 0 else 0.25
        env = math.exp(-t * 28.0) * gate
        sig = 0.5 * math.sin(2 * math.pi * 2400.0 * t) + 0.4 * rng.uniform(-1.0, 1.0)
        out_l.append(0.55 * env * sig)
        out_r.append(0.55 * env * (-sig if (i // 500) % 2 else sig))
    write_wav(SFX_DIR / "glitch_shutter.wav", out_l, out_r)


def make_laser_draw() -> None:
    dur = 0.52
    n = int(SR * dur)
    out_l, out_r = [], []
    phase = 0.0
    for i in range(n):
        t = i / SR
        norm = t / dur
        env = math.sin(math.pi * norm) * math.exp(-t * 2.2)
        freq = 640.0 + 1320.0 * norm
        phase += 2.0 * math.pi * freq / SR
        tone = 0.55 * math.sin(phase) + 0.25 * math.sin(phase * 1.5)
        out_l.append(0.42 * env * tone * (1.0 - 0.3 * norm))
        out_r.append(0.42 * env * tone * (0.7 + 0.3 * norm))
    write_wav(SFX_DIR / "laser_draw.wav", out_l, out_r)


def make_whoosh() -> None:
    dur = 0.42
    n = int(SR * dur)
    rng = random.Random(19)
    lp = 0.0
    out = []
    for i in range(n):
        norm = i / n
        env = math.sin(math.pi * norm) ** 1.5
        lp += (0.05 + 0.30 * math.sin(math.pi * norm)) * (rng.uniform(-1.0, 1.0) - lp)
        out.append(0.55 * env * lp)
    write_wav(SFX_DIR / "whoosh.wav", out)


def make_pop() -> None:
    n = int(SR * 0.14)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        phase += 2.0 * math.pi * (540.0 + 380.0 * math.exp(-t * 45.0)) / SR
        out.append(0.55 * math.exp(-t * 32.0) * math.sin(phase))
    write_wav(SFX_DIR / "pop.wav", out)


def make_tick() -> None:
    n = int(SR * 0.08)
    out = []
    for i in range(n):
        t = i / SR
        env = math.exp(-t * 68.0)
        out.append(0.48 * env * (0.65 * math.sin(2 * math.pi * 1580.0 * t) + 0.35 * math.sin(2 * math.pi * 2370.0 * t)))
    write_wav(SFX_DIR / "tick.wav", out)


def make_riser() -> None:
    dur = 1.05
    n = int(SR * dur)
    rng = random.Random(99)
    lp = 0.0
    phase = 0.0
    out = []
    for i in range(n):
        norm = i / n
        env = (norm ** 1.8) * math.exp(-max(0.0, norm - 0.92) * 30.0)
        phase += 2.0 * math.pi * (110.0 * (2.0 ** (norm * 2.1))) / SR
        lp += 0.14 * (rng.uniform(-1.0, 1.0) - lp)
        out.append(0.52 * env * (0.55 * math.sin(phase) + 0.38 * lp))
    write_wav(SFX_DIR / "riser.wav", out)


def make_trailer_score(total_sec: float) -> None:
    """
    Synthesizes an energetic 132 BPM dark electronic fintech trailer bed:
    - Punchy sub kick every beat (0.4545s)
    - 16th-note dark D-minor pulse bassline (D2-F2-A2-C3)
    - Crisp offbeat hi-tick percussive pulse
    """
    n = int(SR * (total_sec + 0.4))
    out_l, out_r = [0.0] * n, [0.0] * n
    beat_sec = 60.0 / BPM
    step_sec = beat_sec / 4.0  # 16th note = 0.1136s
    arp_notes = [73.42, 73.42, 87.31, 73.42, 110.00, 73.42, 130.81, 110.00]
    rng = random.Random(512)

    for i in range(n):
        t = i / SR
        fade_in = min(1.0, t / 0.35)
        fade_out = min(1.0, max(0.0, (total_sec - t) / 1.1))
        master = fade_in * fade_out

        # 1. Tight 132 BPM Kick on every beat
        beat_t = t % beat_sec
        kick_freq = 125.0 * math.exp(-beat_t * 32.0) + 42.0
        kick = 0.55 * math.exp(-beat_t * 14.0) * math.sin(2.0 * math.pi * kick_freq * beat_t)

        # 2. Driving 16th-note dark synth pulse
        step_idx = int(t / step_sec)
        step_t = t - step_idx * step_sec
        note_f = arp_notes[step_idx % len(arp_notes)]
        arp_env = math.exp(-step_t * 18.0) * (1.0 - math.exp(-step_t * 250.0))
        arp = 0.24 * arp_env * (
            math.sin(2 * math.pi * note_f * t) + 0.45 * math.tanh(1.6 * math.sin(2 * math.pi * note_f * 2.0 * t))
        )

        # 3. Offbeat crisp hat/tick on "&" of every beat
        off_t = (t + beat_sec * 0.5) % beat_sec
        hat = 0.12 * math.exp(-off_t * 65.0) * rng.uniform(-1.0, 1.0)

        # 4. Warm sub atmosphere (D2 + A2)
        pad_l = 0.14 * math.sin(2 * math.pi * 73.42 * t) + 0.08 * math.sin(2 * math.pi * 110.0 * t)
        pad_r = 0.14 * math.sin(2 * math.pi * 73.65 * t) + 0.08 * math.sin(2 * math.pi * 109.75 * t)

        out_l[i] = max(-0.96, min(0.96, master * (kick + arp + hat + pad_l)))
        out_r[i] = max(-0.96, min(0.96, master * (kick + arp * 0.92 + hat + pad_r)))

    write_wav(AUDIO_DIR / "ambient_bed.wav", out_l, out_r)


def compute_narration_envelope(total_frames: int) -> list[float]:
    if not NARRATION_MP3.exists():
        return [0.35] * total_frames
    tmp_dir = Path(tempfile.mkdtemp(prefix="yf_env_"))
    wav_path = tmp_dir / "narr.wav"
    subprocess.run(
        [str(REMOTION_BIN), "ffmpeg", "-y", "-i", str(NARRATION_MP3), "-ar", "12000", "-ac", "1", str(wav_path)],
        cwd=str(ROOT),
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    with wave.open(str(wav_path), "rb") as wf:
        raw = wf.readframes(wf.getnframes())
        samples = struct.unpack(f"<{len(raw)//2}h", raw)
    samples_per_frame = max(1, 12000 // FPS)
    env = []
    for f in range(total_frames):
        s0 = f * samples_per_frame
        s1 = min(len(samples), s0 + samples_per_frame)
        if s0 >= len(samples):
            env.append(0.1)
            continue
        rms = math.sqrt(sum((x / 32768.0) ** 2 for x in samples[s0:s1]) / max(1, s1 - s0))
        env.append(round(min(1.0, rms * 3.8), 3))
    try:
        wav_path.unlink()
        tmp_dir.rmdir()
    except OSError:
        pass
    return env


def build_beats_json(timestamps: dict) -> None:
    total_frames = int(timestamps["totalFrames"])
    total_sec = float(timestamps["totalDurationSec"])
    beat_frames_float = (60.0 / BPM) * FPS  # 13.636 frames
    kick_frames = []
    k = 0
    while round(k * beat_frames_float) < total_frames:
        kick_frames.append(round(k * beat_frames_float))
        k += 1

    # Explicit 31 cinematic cut/impact cues synced directly to exact word timings across all 8 scenes!
    cut_events = [
        # Scene 1 (0..183)
        {"frame": 0, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 1.0},
        {"frame": 68, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 1.0},
        {"frame": 103, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.9},
        {"frame": 138, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 1.0},
        # Scene 2 (183..334)
        {"frame": 183, "type": "HARD_SLAM", "sfx": "sub_braaam", "intensity": 1.0},
        {"frame": 212, "type": "ANATOMY_EXPLODE", "sfx": "laser_draw", "intensity": 0.9},
        {"frame": 262, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.85},
        # Scene 3 (334..563)
        {"frame": 334, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 0.95},
        {"frame": 381, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.9},
        {"frame": 448, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.85},
        {"frame": 510, "type": "LASER_LOCK", "sfx": "laser_draw", "intensity": 0.9},
        # Scene 4 (563..806)
        {"frame": 563, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 0.95},
        {"frame": 631, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.85},
        {"frame": 719, "type": "ANATOMY_EXPLODE", "sfx": "laser_draw", "intensity": 0.95},
        {"frame": 758, "type": "LASER_LOCK", "sfx": "pop", "intensity": 0.85},
        # Scene 5 (806..1029)
        {"frame": 806, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 0.95},
        {"frame": 849, "type": "ANATOMY_EXPLODE", "sfx": "laser_draw", "intensity": 0.95},
        {"frame": 923, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.9},
        {"frame": 970, "type": "HARD_SLAM", "sfx": "tick", "intensity": 0.85},
        # Scene 6 (1029..1288)
        {"frame": 1029, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 0.95},
        {"frame": 1108, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.85},
        {"frame": 1158, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.85},
        {"frame": 1225, "type": "HARD_SLAM", "sfx": "pop", "intensity": 0.9},
        # Scene 7 (1288..1527)
        {"frame": 1288, "type": "LASER_LOCK", "sfx": "laser_draw", "intensity": 0.95},
        {"frame": 1346, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 1.0},
        {"frame": 1413, "type": "WHIP_PAN", "sfx": "whip_pan", "intensity": 0.85},
        {"frame": 1460, "type": "HARD_SLAM", "sfx": "pop", "intensity": 0.9},
        # Scene 8 (1527..1680)
        {"frame": 1527, "type": "HARD_SLAM", "sfx": "sub_braaam", "intensity": 1.0},
        {"frame": 1570, "type": "ANATOMY_EXPLODE", "sfx": "whip_pan", "intensity": 0.95},
        {"frame": 1628, "type": "HARD_SLAM", "sfx": "impact_slam", "intensity": 0.95},
    ]
    for ev in cut_events:
        ev["ms"] = round((ev["frame"] / FPS) * 1000.0)

    narr_env = compute_narration_envelope(total_frames)
    # Blend voice envelope + 132 BPM kick pulse into smooth 0..1 per-frame driver
    blended_env = []
    for f in range(total_frames):
        beat_dist = min((abs(f - kf) for kf in kick_frames), default=10)
        kick_bump = math.exp(-beat_dist * 0.45) * 0.55
        v = narr_env[f] if f < len(narr_env) else 0.1
        blended_env.append(round(min(1.0, max(v, kick_bump)), 3))

    payload = {
        "bpm": BPM,
        "fps": FPS,
        "totalFrames": total_frames,
        "totalDurationSec": total_sec,
        "kickFrames": kick_frames,
        "cutEvents": cut_events,
        "audioEnvelope": blended_env,
    }
    (AUDIO_DIR / "beats.json").write_text(json.dumps(payload), encoding="utf-8")
    print(f"OK beats.json generated: {len(kick_frames)} kicks, {len(cut_events)} cutEvents, {len(blended_env)} envelope frames")


def main() -> None:
    make_low_boom()
    make_sub_braaam()
    make_impact_slam()
    make_whip_pan()
    make_glitch_shutter()
    make_laser_draw()
    make_whoosh()
    make_pop()
    make_tick()
    make_riser()

    timestamps = json.loads(TIMESTAMPS_PATH.read_text(encoding="utf-8"))
    total_sec = float(timestamps.get("totalDurationSec", 56.02))
    make_trailer_score(total_sec)
    build_beats_json(timestamps)
    print(f"OK synthesized 10 SFX + 132 BPM ambient_bed.wav ({total_sec:.2f}s)")


if __name__ == "__main__":
    main()
