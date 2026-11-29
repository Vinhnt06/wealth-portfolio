#!/usr/bin/env python3
"""
Nhạc nền v2 có cấu trúc kịch tính, khớp với timeline lời đọc.

  A  cold open + hook : drone trầm, nhịp tim, riser dẫn vào reveal
  B  drive            : kick 4/4, bass arp, hats; tăng mật độ từ cảnh Stocks
  C  "Wait."          : nhạc rút dần, IM LẶNG tuyệt đối, rồi một cú sub-impact
  D  honest           : pad mỏng + tiếng ping
  E  CTA              : riser -> hit lớn -> braaam ở chữ "YourFin" -> ngân dài

Đầu ra: public/audio/score_v2.wav  (48 kHz stereo)
"""
import json
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
TS = json.loads((ROOT / "public/audio/timestamps.json").read_text())
SR = 48000
FPS = 30
VO_OFFSET_F = 24  # phải khớp VO_OFFSET trong src/timeline.ts
TAIL_F = 96
BPM = 124.0
BEAT = 60.0 / BPM

total_f = TS["totalFrames"] + VO_OFFSET_F + TAIL_F
total_s = total_f / FPS
n = int(SR * total_s)
t = np.arange(n) / SR


def f2s(frame: float) -> float:
    return (frame + VO_OFFSET_F) / FPS


def scene_start(sid: str) -> float:
    return f2s(next(s for s in TS["scenes"] if s["scene_id"] == sid)["startFrame"])


def word_time(sid: str, word: str) -> float:
    sc = next(s for s in TS["scenes"] if s["scene_id"] == sid)
    w = next(w for w in sc["words"] if w["text"].lower().startswith(word.lower()))
    return (w["startMs"] / 1000.0) + VO_OFFSET_F / FPS


T_REVEAL = scene_start("s02_reveal")
T_STOCKS = scene_start("s05_stocks")
T_SAYS = word_time("s06_wait", "says")
T_WAIT = word_time("s06_wait", "wait")
T_HONEST = scene_start("s07_honest")
T_CTA = scene_start("s08_cta")
T_LOGO = word_time("s08_cta", "yourfin")
print(f"reveal={T_REVEAL:.2f} stocks={T_STOCKS:.2f} says={T_SAYS:.2f} wait={T_WAIT:.2f} "
      f"honest={T_HONEST:.2f} cta={T_CTA:.2f} logo={T_LOGO:.2f} total={total_s:.2f}")


def ramp(a: float, b: float) -> np.ndarray:
    """0 trước a, 1 sau b, tuyến tính ở giữa."""
    return np.clip((t - a) / max(1e-6, b - a), 0, 1)


def window(a: float, b: float, fin=0.05, fout=0.05) -> np.ndarray:
    return ramp(a - fin, a) * (1 - ramp(b, b + fout))


def lowpass(x: np.ndarray, cutoff: float) -> np.ndarray:
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    # vòng lặp đơn giản; đủ nhanh cho ~40s
    for i in range(len(x)):
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


rng = np.random.default_rng(7)
L = np.zeros(n)
R = np.zeros(n)

# ---------- Pad hợp âm Rê thứ (saw detune, lọc thấp) ----------
chords = [  # i - VI - III - VII  (Dm - Bb - F - C)
    [73.42, 146.83, 174.61, 220.00],
    [58.27, 116.54, 146.83, 174.61],
    [87.31, 130.81, 174.61, 220.00],
    [65.41, 130.81, 164.81, 196.00],
]
bar = BEAT * 4
pad = np.zeros(n)
for ci in range(int(total_s / bar) + 2):
    a, b = ci * bar, (ci + 1) * bar
    seg = (t >= a) & (t < b)
    for f in chords[ci % 4]:
        for det in (-0.15, 0.15):
            ph = 2 * np.pi * (f + det) * t[seg]
            pad[seg] += 0.5 * np.sin(ph) + 0.18 * np.sin(2 * ph) + 0.08 * np.sin(3 * ph)
pad = lowpass(pad, 900) * 0.05
pad_gain = (
    0.55 * ramp(0, 1.2)
    + 0.45 * ramp(T_REVEAL - 0.2, T_REVEAL)
) * (1 - ramp(T_SAYS + 0.6, T_WAIT - 0.25)) + 0.8 * ramp(T_WAIT + 0.6, T_HONEST + 0.4)
pad_gain = np.clip(pad_gain, 0, 1) * (1 - ramp(total_s - 2.0, total_s))
L += pad * pad_gain
R += np.roll(pad, 240) * pad_gain

# ---------- Drone sub cho cold open ----------
drone = 0.22 * np.sin(2 * np.pi * 36.71 * t) * (1 + 0.3 * np.sin(2 * np.pi * 0.5 * t))
drone_gain = ramp(0, 0.8) * (1 - ramp(T_REVEAL, T_REVEAL + 0.6))
L += drone * drone_gain
R += drone * drone_gain


# ---------- Bộ gõ ----------
def kick_at(t0: float, amp=0.85, tail=11.0):
    i0 = int(t0 * SR)
    m = int(0.45 * SR)
    if i0 >= n:
        return
    m = min(m, n - i0)
    tt = np.arange(m) / SR
    f = 130 * np.exp(-tt * 30) + 44
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = amp * np.exp(-tt * tail) * np.sin(ph)
    L[i0:i0 + m] += s
    R[i0:i0 + m] += s


def hat_at(t0: float, amp=0.08, decay=70.0):
    i0 = int(t0 * SR)
    m = min(int(0.08 * SR), n - i0)
    if m <= 0:
        return
    tt = np.arange(m) / SR
    s = amp * np.exp(-tt * decay) * rng.uniform(-1, 1, m)
    s = s - np.concatenate([[0], s[:-1]])  # high-pass thô
    L[i0:i0 + m] += s * 0.9
    R[i0:i0 + m] += s


def bass_note(t0: float, f: float, dur: float, amp=0.16):
    i0 = int(t0 * SR)
    m = min(int(dur * SR), n - i0)
    if m <= 0:
        return
    tt = np.arange(m) / SR
    env = np.exp(-tt * 9) * (1 - np.exp(-tt * 300))
    s = amp * env * (np.sin(2 * np.pi * f * tt) + 0.5 * np.tanh(2.2 * np.sin(2 * np.pi * 2 * f * tt)))
    L[i0:i0 + m] += s
    R[i0:i0 + m] += s


# Nhịp tim trong hook
hb = 0.9
while hb < T_REVEAL - 0.5:
    kick_at(hb, 0.5, 16)
    kick_at(hb + 0.22, 0.32, 18)
    hb += 60 / 72

# Phần drive: lưới phách bắt đầu từ reveal
bass_roots = [73.42, 58.27, 87.31, 65.41]
k = 0
tb = T_REVEAL
music_stop = T_SAYS + 0.35
while tb < music_stop:
    kick_at(tb, 0.8 if tb >= T_REVEAL + 0.01 else 1.0)
    root = bass_roots[int((tb - T_REVEAL) / bar) % 4]
    for s16 in range(4):
        ts16 = tb + s16 * BEAT / 4
        if ts16 >= music_stop:
            break
        bass_note(ts16, root * (2 if s16 == 2 else 1), BEAT / 4, 0.12)
        dense = ts16 >= T_STOCKS
        if s16 == 2 or (dense and s16 % 2 == 1):
            hat_at(ts16, 0.07 if s16 == 2 else 0.04)
    k += 1
    tb += BEAT

# Phần CTA: kick lại từ T_CTA tới logo
tb = T_CTA
while tb < T_LOGO - 0.05:
    kick_at(tb, 0.85)
    hat_at(tb + BEAT / 2, 0.07)
    bass_note(tb, 73.42, BEAT / 2, 0.14)
    tb += BEAT


# ---------- Riser (noise lọc dần mở) ----------
def riser(a: float, b: float, amp=0.18):
    i0, i1 = int(a * SR), int(b * SR)
    m = i1 - i0
    noise = rng.uniform(-1, 1, m)
    env = (np.arange(m) / m) ** 2.2
    tone = np.sin(2 * np.pi * np.cumsum(np.linspace(200, 1400, m)) / SR)
    s = amp * env * (0.6 * noise + 0.4 * tone)
    L[i0:i1] += s
    R[i0:i1] += s[::-1] * 0 + s


riser(T_REVEAL - 1.6, T_REVEAL, 0.14)
riser(T_CTA - 1.3, T_CTA, 0.16)


# ---------- Impact / braaam ----------
def braaam(t0: float, amp=0.5, dur=3.2):
    i0 = int(t0 * SR)
    m = min(int(dur * SR), n - i0)
    tt = np.arange(m) / SR
    env = np.exp(-tt * 1.1) * (1 - np.exp(-tt * 80))
    s = np.zeros(m)
    for f, g in ((36.71, 1.0), (73.42, 0.6), (110.0, 0.35), (146.83, 0.2)):
        s += g * np.tanh(2.5 * np.sin(2 * np.pi * f * tt))
    s = amp * env * s / 2.2
    L[i0:i0 + m] += s
    R[i0:i0 + m] += s


kick_at(T_REVEAL, 1.0, 6)
braaam(T_WAIT - 0.02, 0.55, 2.4)
kick_at(T_WAIT - 0.02, 1.0, 5)
kick_at(T_CTA, 1.0, 5)
braaam(T_LOGO - 0.03, 0.6, 3.8)
kick_at(T_LOGO - 0.03, 1.0, 4)

# Ping mỏng ở cảnh honest
for i in range(6):
    t0 = T_HONEST + 0.15 + i * BEAT
    i0 = int(t0 * SR)
    m = min(int(0.9 * SR), n - i0)
    tt = np.arange(m) / SR
    f = [587.33, 440.0, 523.25, 440.0, 587.33, 698.46][i]
    s = 0.05 * np.exp(-tt * 4) * np.sin(2 * np.pi * f * tt)
    L[i0:i0 + m] += s
    R[i0:i0 + m] += s * 0.8

# Im lặng tuyệt đối ngay trước "Wait." (chỉ còn giọng đọc)
gap = window(T_SAYS + 0.55, T_WAIT - 0.03, 0.25, 0.0)
L *= 1 - gap
R *= 1 - gap

# Master: soft clip + chuẩn hoá
mix = np.stack([L, R], axis=1)
mix = np.tanh(mix * 1.1)
mix /= max(1e-6, np.max(np.abs(mix))) / 0.89
pcm = (mix * 32767).astype("<i2")
out = ROOT / "public/audio/score_v2.wav"
with wave.open(str(out), "wb") as wf:
    wf.setnchannels(2)
    wf.setsampwidth(2)
    wf.setframerate(SR)
    wf.writeframes(pcm.tobytes())
print("wrote", out, f"{total_s:.2f}s")
