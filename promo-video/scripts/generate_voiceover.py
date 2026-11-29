#!/usr/bin/env python3
"""
Synthesizes US documentary promo narration + exact word/scene timestamps.
Primary: edge-tts (en-US-AndrewNeural, WordBoundary events).
Fallback: macOS `say` + `afconvert` + `remotion ffprobe` duration + syllable-weighted timings.
"""
import asyncio
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STORYBOARD_PATH = ROOT / "scripts" / "storyboard.json"
OUT_AUDIO_DIR = ROOT / "public" / "audio"
REMOTION_BIN = ROOT / "node_modules" / ".bin" / "remotion"

BLACKLIST = [
    "delve", "tapestry", "testament", "crucial", "landscape",
    "game-changer", "unlock", "revolutionize",
    "in today's fast-paced world", "let's dive in", "buckle up",
]
GREETINGS = ["welcome back", "hey guys", "hi everyone"]

FPS = 30
GAP_SEC = 0.32
TAIL_PAD_SEC = 0.2
VOICE = "en-US-AndrewNeural"
RATE = "+6%"


def validate_storyboard(storyboard: dict) -> None:
    for sc in storyboard["scenes"]:
        low = sc["narration_text"].lower()
        for bad in BLACKLIST + GREETINGS:
            if bad in low:
                raise ValueError(f"Blacklisted phrase '{bad}' found in {sc['scene_id']}: {sc['narration_text']}")


def ffprobe_duration_ms(path: Path) -> float:
    out = subprocess.check_output(
        [
            str(REMOTION_BIN), "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        cwd=str(ROOT),
        text=True,
    ).strip()
    return float(out) * 1000.0


def build_weighted_words(text: str, duration_ms: float) -> list[dict]:
    tokens = [w for w in text.strip().split() if w]
    weights = [max(2, len(re.sub(r"[^A-Za-z0-9]", "", w))) + (2 if w.endswith((".", ",", "—")) else 0) for w in tokens]
    total_w = sum(weights) or 1
    usable = max(200.0, duration_ms - 80.0)
    cur = 40.0
    words = []
    for tok, w in zip(tokens, weights):
        dur = usable * (w / total_w)
        words.append({"text": tok, "startMs": round(cur), "endMs": round(cur + dur)})
        cur += dur
    return words


async def synth_edge_tts_scene(text: str, mp3_path: Path) -> list[dict]:
    import edge_tts

    words: list[dict] = []
    communicate = edge_tts.Communicate(text, VOICE, rate=RATE, boundary="WordBoundary")
    audio_chunks = bytearray()
    async for chunk in communicate.stream():
        ctype = chunk["type"]
        if ctype == "audio":
            audio_chunks.extend(chunk["data"])
        elif ctype == "WordBoundary":
            start_ms = chunk["offset"] / 10000.0
            dur_ms = chunk["duration"] / 10000.0
            words.append({
                "text": chunk["text"],
                "startMs": round(start_ms),
                "endMs": round(start_ms + max(dur_ms, 80.0)),
            })
    mp3_path.write_bytes(bytes(audio_chunks))
    return words


def synth_macos_say_scene(text: str, mp3_path: Path, tmp_dir: Path, idx: int) -> None:
    aiff_path = tmp_dir / f"say_{idx}.aiff"
    subprocess.run(["/usr/bin/say", "-v", "Samantha", "-r", "185", "-o", str(aiff_path), text], check=True)
    subprocess.run(
        [
            str(REMOTION_BIN), "ffmpeg", "-y", "-i", str(aiff_path),
            "-ar", "48000", "-ac", "2", "-b:a", "192k", str(mp3_path),
        ],
        cwd=str(ROOT),
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def make_silence_mp3(dur_sec: float, out_path: Path) -> None:
    subprocess.run(
        [
            str(REMOTION_BIN), "ffmpeg", "-y",
            "-f", "lavfi", "-i", f"anullsrc=r=48000:cl=stereo",
            "-t", f"{dur_sec:.3f}",
            "-ar", "48000", "-ac", "2", "-b:a", "192k",
            str(out_path),
        ],
        cwd=str(ROOT),
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


async def main() -> None:
    OUT_AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    storyboard = json.loads(STORYBOARD_PATH.read_text(encoding="utf-8"))
    validate_storyboard(storyboard)
    shutil.copy2(STORYBOARD_PATH, ROOT / "public" / "storyboard.json")

    tmp_dir = Path(tempfile.mkdtemp(prefix="yf_tts_"))
    concat_parts: list[Path] = []
    scenes_meta = []
    all_captions = []
    cursor_ms = 0.0
    used_backend = "edge-tts"

    # Try edge-tts first; fallback cleanly if offline
    try:
        import edge_tts  # noqa: F401
        test_mp3 = tmp_dir / "probe.mp3"
        await synth_edge_tts_scene("Test audio probe.", test_mp3)
        if test_mp3.stat().st_size < 100:
            raise RuntimeError("Empty edge-tts probe")
    except Exception as exc:
        print(f"edge-tts unavailable ({exc}); switching to macOS Samantha fallback")
        used_backend = "macos-say"

    gap_file = tmp_dir / "gap.mp3"
    make_silence_mp3(GAP_SEC, gap_file)
    tail_file = tmp_dir / "tail.mp3"
    make_silence_mp3(TAIL_PAD_SEC, tail_file)

    scenes = storyboard["scenes"]
    for idx, sc in enumerate(scenes):
        raw_mp3 = tmp_dir / f"scene_{idx}_raw.mp3"
        norm_mp3 = tmp_dir / f"scene_{idx}.mp3"

        if used_backend == "edge-tts":
            rel_words = await synth_edge_tts_scene(sc["narration_text"], raw_mp3)
        else:
            synth_macos_say_scene(sc["narration_text"], raw_mp3, tmp_dir, idx)
            rel_words = []

        # Normalize sample rate & stereo layout per scene so concatenation never glitches
        subprocess.run(
            [
                str(REMOTION_BIN), "ffmpeg", "-y", "-i", str(raw_mp3),
                "-ar", "48000", "-ac", "2", "-b:a", "192k", str(norm_mp3),
            ],
            cwd=str(ROOT),
            check=True,
        )

        speech_ms = ffprobe_duration_ms(norm_mp3)
        if not rel_words:
            rel_words = build_weighted_words(sc["narration_text"], speech_ms)
        else:
            # Clamp inside speech_ms
            for w in rel_words:
                w["startMs"] = min(w["startMs"], max(0, int(speech_ms - 60)))
                w["endMs"] = min(max(w["endMs"], w["startMs"] + 60), int(speech_ms))

        pad_ms = (TAIL_PAD_SEC if idx == len(scenes) - 1 else GAP_SEC) * 1000.0
        scene_start_ms = cursor_ms
        scene_end_ms = scene_start_ms + speech_ms + pad_ms

        abs_words = []
        for w in rel_words:
            ws = round(scene_start_ms + w["startMs"])
            we = round(scene_start_ms + w["endMs"])
            abs_words.append({"text": w["text"], "startMs": ws, "endMs": we})
            all_captions.append({
                "text": (" " if all_captions else "") + w["text"],
                "startMs": ws,
                "endMs": we,
                "timestampMs": round((ws + we) / 2),
                "confidence": 1.0,
            })

        start_frame = round((scene_start_ms / 1000.0) * FPS)
        end_frame = round((scene_end_ms / 1000.0) * FPS)
        scenes_meta.append({
            "scene_id": sc["scene_id"],
            "startMs": round(scene_start_ms),
            "endMs": round(scene_end_ms),
            "speechDurationMs": round(speech_ms),
            "startFrame": start_frame,
            "durationInFrames": max(30, end_frame - start_frame),
            "words": abs_words,
        })

        concat_parts.append(norm_mp3)
        concat_parts.append(tail_file if idx == len(scenes) - 1 else gap_file)
        cursor_ms = scene_end_ms

    list_file = tmp_dir / "concat.txt"
    list_file.write_text("\n".join(f"file '{p}'" for p in concat_parts), encoding="utf-8")

    out_narration = OUT_AUDIO_DIR / "narration.mp3"
    subprocess.run(
        [
            str(REMOTION_BIN), "ffmpeg", "-y", "-f", "concat", "-safe", "0",
            "-i", str(list_file), "-ar", "48000", "-ac", "2", "-b:a", "192k",
            str(out_narration),
        ],
        cwd=str(ROOT),
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    actual_total_ms = ffprobe_duration_ms(out_narration)
    total_frames = round((actual_total_ms / 1000.0) * FPS)
    # Snap last scene durationInFrames cleanly to exact totalFrames
    if scenes_meta:
        last = scenes_meta[-1]
        last["durationInFrames"] = max(30, total_frames - last["startFrame"])
        last["endMs"] = round(actual_total_ms)

    ts_payload = {
        "backend": used_backend,
        "voice": VOICE if used_backend == "edge-tts" else "Samantha",
        "fps": FPS,
        "totalDurationMs": round(actual_total_ms),
        "totalDurationSec": round(actual_total_ms / 1000.0, 2),
        "totalFrames": total_frames,
        "scenes": scenes_meta,
        "captions": all_captions,
    }
    ts_path = OUT_AUDIO_DIR / "timestamps.json"
    ts_path.write_text(json.dumps(ts_payload, indent=2), encoding="utf-8")
    shutil.rmtree(tmp_dir, ignore_errors=True)
    print(f"OK backend={used_backend} totalSec={ts_payload['totalDurationSec']}s totalFrames={total_frames} scenes={len(scenes_meta)}")


if __name__ == "__main__":
    asyncio.run(main())
