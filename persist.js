import { state } from './state.js';

const KEY = 'world-save-v1';

const SLIDERS = {
  forceTemp: 'temperature', forceCloud: 'cloudCover', forceWind: 'windSpeed',
  forceRain: 'rain', forceRiver: 'riverLevel', forceSnowDepth: 'snowDepth',
};

// Copies saved values into the live object, skipping anything unknown or damaged
function restore(target, saved) {
  if (!saved || typeof saved !== 'object') return;
  for (const key of Object.keys(target)) {
    const value = saved[key];
    if (value === undefined) continue;
    if (key === 'forced') {
      for (const name of Object.keys(target.forced)) {
        const v = value?.[name];
        if (v === null || typeof v === 'string' || Number.isFinite(v)) target.forced[name] = v;
      }
    } else if (target[key] && typeof target[key] === 'object') {
      restore(target[key], value);
    } else if (typeof value === typeof target[key] && (typeof value !== 'number' || Number.isFinite(value))) {
      target[key] = value;
    }
  }
}

// makes the debug sliders and season menu match the restored overrides
function syncControls() {
  for (const [id, name] of Object.entries(SLIDERS)) {
    const input = document.getElementById(id);
    if (input && state.forced[name] !== null) input.value = state.forced[name];
  }
  const season = document.getElementById('forceSeason');
  if (season) season.value = state.forced.season ?? '';
}

export function persistWorld(camera, controls) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) {
      restore(state, saved.state);
      const view = [...(saved.camera ?? []), ...(saved.target ?? [])];
      if (view.length === 6 && view.every(Number.isFinite)) {
        camera.position.fromArray(saved.camera);
        controls.target.fromArray(saved.target);
        controls.update();
      }
      syncControls();
    }
  } catch (error) {
    console.warn('persist: could not load the saved world', error);
  }

  let restarting = false;
  function save() {
    if (restarting) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({
        state, camera: camera.position.toArray(), target: controls.target.toArray(),
      }));
    } catch { /* storage unavailable or full */ }
  }

  setInterval(save, 3000);
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => document.hidden && save());

  document.getElementById('restartWorld')?.addEventListener('click', () => {
    if (!window.confirm('Restart the world from day 0? Saved progress will be lost.')) return;
    restarting = true;
    try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
    window.location.reload();
  });
}