---
name: visual-qa-critic
description: Automated keyframe extraction and visual quality inspection protocol for rendered Remotion MP4 drafts and thumbnails.
---

# Visual QA Critic — Frame-by-Frame Inspection Protocol

## Extraction Command
Extract representative keyframes every 5 seconds from `out/draft.mp4`:
```bash
./node_modules/.bin/remotion ffmpeg -y -i out/draft.mp4 -vf "fps=1/5" out/qa_frames/frame_%02d.png
```

## Five Mandatory Inspection Gates
Read every generated frame in `out/qa_frames/` and every thumbnail in `out/thumbnails/` and verify:
1. **Zero Text Overflow / Clipping**: Headlines, mono badges, and multi-line captions fit cleanly within `1920x1080` safe margins.
2. **Zero Face / Chart Overlap**: Captions never cover the presenter portrait (`left: 48..258px`) or central UI focal metric.
3. **High Contrast & Strict Purple Ban**: Obsidian `#09090b` contrast remains legible (`>= 4.5:1`) with zero purple/violet accents.
4. **Authentic Live Platform Data**: Every UI capture shows real loaded numbers, charts, and tables—zero skeleton loaders or mock placeholders.
5. **Zero Blank or Glitched Frames**: No unmounted components, broken image icons, or frame drops.

If any defect is detected, fix the Remotion layout or asset and re-render before producing `out/final_video.mp4`.
