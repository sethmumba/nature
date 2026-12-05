---
name: step-8-audio
description: Step 8 complete: living soundscape (audio.js) committed as Part A; quality selector committed as Part B.
metadata:
  type: project
---

Done:
- birds.js: added read-only `getVisibleBirdCount()` (returns Math.round(sum of bird.active)) via api; only allowed change in birds.js.
- New audio.js: Web Audio API soundscape (wind/rain/river/birds/thunder), pure volume functions exported for vitest, seamless crossfade loopers, master compressor, starts on click, muted when tab hidden, debug volumes.
- New __tests__/audio.test.js: tests for pure volume funcs incl. zero birds => zero bird volume.
- index.html: Sound toggle, master volume slider, quality select, debug sound rows.
- main.js: wires audio, quality presets (Low/Medium/High, default Medium) adjusting pixel ratio, cloud steps, shadows, reflections, bloom, particle counts.
- clouds.js: exposed setSteps via uSteps uniform.
- precipitation.js: exposed setParticleCounts.
- All 23 vitest tests pass; vite build passes. Could not load in a real browser (none installed) — user should verify console output.
- Committed: Part A (audio) + Part B (performance) as separate commits.
