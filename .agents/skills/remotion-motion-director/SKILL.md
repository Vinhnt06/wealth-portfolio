---
name: remotion-motion-director
description: Zero static frame Remotion choreography system enforcing hyper-kinetic 0.8s–1.5s beat-synced micro-cuts, Disney 12 Principles, 3D Anatomy Reveal, Hairline SVG blueprints, and directional whip motion blur.
---

# Remotion Motion Director — Cinematic Hyper-Kinetic Policy

## Foundation
- Follow `.agents/skills/remotion-best-practices/SKILL.md` rules (`useCurrentFrame()`, `spring()`, `interpolate()`, `Easing.bezier()`, no CSS transitions or Tailwind `animate-*` classes).

## Hyper-Kinetic Micro-Cut Cadence (`25–45 frames` / `0.8s–1.5s`)
- **Zero Static Holds**: Every scene (`5–8s`) MUST fracture into **3–4 distinct camera angles, zoom punches, or layout shifts** synchronized with `beats.json` (`132 BPM` trailer pulse + `cutEvents`).
- Never leave any single framing unbroken for more than `45 frames` (`1.5s`).

## Disney's 12 Principles + Speed-Ramp Physics
- **Anticipation**: `-6%` scale/translate pullback `3 frames` before major whip-pan or stomp impact.
- **Overshoot & Follow-Through**: Stiff spring (`stiffness: 240, damping: 16`) settling smoothly.
- **Directional Motion Blur**: Fast whip-pans drive lightweight ghost trails / SVG directional blur tied to instantaneous velocity (`velocityBlurX`, `velocityBlurY`).

## 3D Isometric Anatomy Reveal & Hairline Schematics
- Explode complex product UIs into floating Z-depth `preserve-3d` glass planes (`translateZ(0 / 85 / 170px)`).
- Overlay live animated `strokeDashoffset` Hairline CAD rings, leader lines, and Manim-style mathematical callouts (`8/8 Stage 2`, `E = (W × 2.5R) - (L × 1R)`).

## 2.39:1 Cinema Letterbox & Safe Captions
- Frame the canvas with crisp `42px` top & bottom cinema bars carrying live frame timecode and 32-bar beat-reactive spectrum.
- Center 3–4 word punchy captions just above the bottom cinema bar (`bottom: 58px`) with active spoken-word highlight pill and zero obstruction of focal charts or cutaway presenter.
