---
name: human-scriptwriter
description: Anti-GPT slop documentary and product promo scriptwriter generating structured, high-retention storyboard.json scripts with zero AI clichés.
---

# Human Scriptwriter — Anti-AI Slop Protocol

## Strict Blacklist (ZERO TOLERANCE)
Never use any of the following words or phrases anywhere in narration or on-screen copy:
- *delve*, *tapestry*, *testament*, *crucial*, *landscape*, *game-changer*, *unlock*, *revolutionize*
- *in today's fast-paced world*, *let's dive in*, *buckle up*, *moreover*, *furthermore*, *elevate*, *unleash*, *seamless*

## Hook Rule (First 15 Seconds)
- **Zero greetings**: Never start with "Welcome back", "Hey guys", "Hi everyone", or "In this video".
- **Frame-1 conflict**: Open immediately with a counter-intuitive paradox, a hard financial metric, or a high-stakes operational failure.

## Pacing & Burstiness
- Alternate punchy **2–6 word** sentences with crisp analytical sentences (`8–18 words`).
- Never go more than 2–3 sentences without a pattern interrupt, rhetorical shift, or visual beat change.
- Target spoken speed ~155–168 WPM so a sub-60s promo stays tight around `130–145` words.

## Output Format (`scripts/storyboard.json`)
Every scene object MUST contain:
- `scene_id`: unique slug
- `narration_text`: exact spoken US English lines
- `voice_emotion_tags`: 1–2 host emotions matching `public/character-sheet/` (`neutral`, `explaining`, `shocked`, `skeptical`, `pointing_chart`)
- `visual_type`: `"character_explainer" | "data_chart" | "editorial_illustration" | "kinetic_quote"`
- `visual_prompt`: art-directed editorial visual description (never 3D plastic)
- `camera_motion`: explicit Remotion motion spec
- `sfx_cue`: `"low_boom" | "riser" | "whoosh" | "tick" | "pop"`
- `pillar_tag`, `headline_text`, `sub_badges`, `ui_asset`, `secondary_asset`, `callout_region`
