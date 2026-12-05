import { state } from './state.js';
import { riverX } from './terrain.js';
import { daylight, flockPresence } from './birdlife.js';

// Files live in public/audio/
const BASE = `${import.meta.env?.BASE_URL ?? '/'}audio/`;
const LOOPS = ['birds', 'birds2', 'birds3', 'insects', 'rain', 'river', 'wind'];
const THUNDER = ['thunder', 'thunder2', 'thunder3'];

// Loudness of each sound at its strongest. Adjust these to balance your recordings.
const MIX = {
  birds: 0.5, birds2: 0.45, birds3: 0.45, insects: 0.4,
  rain: 0.85, river: 0.6, wind: 0.8, thunder: 1.0,
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v, a, b) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const random = (a, b) => a + Math.random() * (b - a);

// Endless playback that overlaps each repeat with the last, hiding the join
function createLooper(ctx, buffer, output) {
  const fade = Math.min(2.5, buffer.duration / 4);
  const points = 32;
  const fadeIn = new Float32Array(points);
  const fadeOut = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const t = (i / (points - 1)) * Math.PI * 0.5;
    fadeIn[i] = Math.sin(t); // equal-power curves keep the loudness steady
    fadeOut[i] = Math.cos(t);
  }
  let next = ctx.currentTime;
  let offset = Math.random() * buffer.duration * 0.5; // layers don't start in step

  return function schedule() {
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 3) {
      const length = buffer.duration - offset;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      source.connect(gain).connect(output);
      gain.gain.value = 0;
      gain.gain.setValueCurveAtTime(fadeIn, next, fade);
      gain.gain.setValueCurveAtTime(fadeOut, next + length - fade, fade * 0.999);
      source.start(next, offset);
      source.stop(next + length);
      next += length - fade;
      offset = 0;
    }
  };
}

export function createAudio(camera) {
  let ctx = null;
  let master;
  let muffle;
  let thunderBus;
  const tracks = {};
  const thunderBuffers = [];
  const schedulers = [];
  let volume = 0.8;
  let enabled = false;
  let time = 0;
  let wasFlashing = false;
  let lastThunder = -10;
  let lastClip = -1;

  // Each bird recording comes and goes on its own, so the chorus keeps changing
  const singers = ['birds', 'birds2', 'birds3'].map((name) => ({ name, level: 0.5, timer: 0 }));

  async function load(name) {
    try {
      const response = await fetch(`${BASE}${name}.mp3`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await ctx.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      console.warn(`audio: could not load ${name}.mp3`, error);
      return null;
    }
  }

  function filter(type, frequency) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    return node;
  }

  function build() {
    ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor(); // stops storms from distorting
    limiter.threshold.value = -10;
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(limiter).connect(ctx.destination);
    muffle = filter('lowpass', 20000); // lying snow softens the world
    muffle.connect(master);
    thunderBus = ctx.createGain();
    thunderBus.gain.value = MIX.thunder;
    thunderBus.connect(master);

    for (const name of LOOPS) {
      load(name).then((buffer) => {
        if (!buffer) return;
        const gain = ctx.createGain();
        const tone = filter('lowpass', 20000);
        const pan = ctx.createStereoPanner();
        gain.gain.value = 0;
        tone.connect(gain).connect(pan).connect(muffle);
        tracks[name] = { gain: gain.gain, tone: tone.frequency, pan: pan.pan };
        const schedule = createLooper(ctx, buffer, tone);
        schedule();
        schedulers.push(schedule);
      });
    }
    for (const name of THUNDER) load(name).then((b) => b && thunderBuffers.push(b));

    // a timer rather than the frame loop, so loops are queued even if frames stall
    setInterval(() => {
      if (ctx.state === 'running') schedulers.forEach((schedule) => schedule());
    }, 500);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ctx.suspend();
      else if (enabled) ctx.resume();
    });
  }

  const ease = (param, value, seconds) => param.setTargetAtTime(value, ctx.currentTime, seconds);

  function set(name, level, seconds = 1.2) {
    if (tracks[name]) ease(tracks[name].gain, clamp01(level) * MIX[name], seconds);
  }

  function playThunder() {
    if (!thunderBuffers.length) return;
    let index = Math.floor(Math.random() * thunderBuffers.length);
    if (index === lastClip) index = (index + 1) % thunderBuffers.length;
    lastClip = index;

    const distance = Math.random(); // 0 = overhead, 1 = far away
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const tone = filter('lowpass', 12000 * Math.pow(0.06, distance));
    const pan = ctx.createStereoPanner();
    source.buffer = thunderBuffers[index];
    source.playbackRate.value = random(0.92, 1.06);
    gain.gain.value = 1 - distance * 0.65;
    pan.pan.value = random(-0.7, 0.7);
    source.connect(tone).connect(gain).connect(pan).connect(thunderBus);
    source.start(ctx.currentTime + 0.25 + distance * 4); // light travels first
  }

  return {
    // Must be called from a click or key press, as browsers require
    async setEnabled(on) {
      enabled = on;
      if (!ctx) {
        if (!on) return;
        build();
      }
      if (on) await ctx.resume();
      ease(master.gain, on ? volume : 0, 0.2);
    },

    setVolume(value) {
      volume = clamp01(value);
      if (ctx && enabled) ease(master.gain, volume, 0.1);
    },

    get enabled() { return enabled; },
    get running() { return ctx?.state === 'running'; },

    update(dt) {
      // a new lightning flash (set by lights.js) triggers thunder
      const flashing = (state.flash || 0) > 0;
      const struck = flashing && !wasFlashing;
      wasFlashing = flashing;
      time += dt;
      if (!ctx || !enabled) return;
      if (struck && time - lastThunder > 2.5) {
        lastThunder = time;
        playThunder();
      }

      const { hour, temperature, season } = state;
      const speed = state.wind.speed;
      const raining = temperature > 0 && state.rain > 0.05;
      const rain = raining ? clamp01(state.rain * state.cloudCover) : 0;

      /* wind: louder and brighter with speed, with irregular gusts */
      const force = clamp01(speed / 20);
      const gust = 1 + (Math.sin(time * 0.53) * 0.5 + Math.sin(time * 1.31 + 2) * 0.3
        + Math.sin(time * 0.17 + 4) * 0.4) * (0.12 + force * 0.2);
      set('wind', (0.04 + 0.96 * Math.pow(force, 0.9)) * gust, 0.5);
      if (tracks.wind) ease(tracks.wind.tone, (700 + 11000 * force) * gust, 0.5);

      /* rain: heavier rain is louder and brighter */
      set('rain', rain > 0 ? 0.15 + 0.85 * Math.pow(rain, 0.8) : 0);
      if (tracks.rain) ease(tracks.rain.tone, 2500 + 15000 * rain, 1);

      /* river: depends on distance, direction, water level and ice */
      const ice = smooth(state.ice, 0, 0.6);
      const z = Math.max(-300, Math.min(300, camera.position.z));
      const dx = riverX(z) - camera.position.x;
      const dz = z - camera.position.z;
      const distance = Math.hypot(dx, camera.position.y, dz);
      const near = 1 - smooth(distance, 15, 220);
      const level = Number.isFinite(state.riverLevel) ? state.riverLevel : 0.5;
      set('river', (0.15 + 0.85 * near) * (0.55 + 0.45 * level) * (1 - ice * 0.95), 0.6);
      if (tracks.river) {
        const m = camera.matrixWorld.elements; // first column = camera's right
        const side = (m[0] * dx + m[2] * dz) / Math.max(Math.hypot(dx, dz), 1);
        ease(tracks.river.pan, side * 0.6 * smooth(Math.hypot(dx, dz), 3, 40), 0.3);
        ease(tracks.river.tone, (1200 + 12000 * near) * (1 - ice * 0.85) + 200, 0.6);
      }

      /* birds: same daylight and weather rules as the flying birds, plus a dawn chorus */
      const light = daylight(hour);
      const dawn = Math.exp(-Math.pow((hour - 6.5) / 1.4, 2));
      const dusk = Math.exp(-Math.pow((hour - 17.8) / 1.2, 2));
      const seasonal = { spring: 1, summer: 0.8, autumn: 0.45, winter: 0.15 }[season] ?? 1;
      const birds = light * (0.5 + 0.5 * dawn + 0.25 * dusk) * seasonal * flockPresence(state)
        * smooth(temperature, -10, 6);
      singers.forEach((singer) => {
        singer.timer -= dt;
        if (singer.timer <= 0) {
          singer.level = Math.random() < 0.25 ? 0.05 : random(0.35, 1);
          singer.timer = random(7, 22);
        }
        set(singer.name, birds * singer.level, 2.5);
      });

      /* insects: warm, dry evenings and nights */
      const evening = Math.max(smooth(hour, 17, 19.5), 1 - smooth(hour, 4.5, 6.5));
      const warm = smooth(temperature, 7, 19);
      const dry = (1 - smooth(rain, 0, 0.3)) * (1 - smooth(speed, 8, 16));
      set('insects', Math.max(evening, 0.12 * light) * warm * dry, 2.5);

      ease(muffle.frequency, 20000 - 15000 * smooth(state.snowDepth, 0, 1.2), 1);
    },
  };
}