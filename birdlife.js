// Shared rules for when birds are out, used by birds.js (sight) and audio.js (sound).

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Rain intensities at which each species starts and finishes taking shelter
const SHELTER = {
  finch: [0.12, 0.4],
  swallow: [0.12, 0.42],
  hawk: [0.1, 0.36],
  crow: [0.25, 0.55],
  gull: [0.28, 0.55],
};
const COUNTS = { finch: 12, swallow: 8, crow: 8, gull: 6, hawk: 4 };

// 0 at night, 1 by day, changing gradually around dawn and dusk
export const daylight = (hour) => smooth(4.8, 6, hour) * (1 - smooth(18, 19.8, hour));

// 0..1: how much of a species is willing to be out in this weather.
// Cloud alone doesn't matter; rain (not snow) and strong wind do.
export function weatherPresence(name, state) {
  const rain = state.temperature > 0 && state.rain > 0.05 ? state.rain * state.cloudCover : 0;
  const [from, to] = SHELTER[name];
  return (1 - smooth(from, to, rain)) * (1 - smooth(10, 15, state.wind.speed));
}

// The same, averaged over the whole bird population
export function flockPresence(state) {
  let sum = 0;
  let total = 0;
  for (const [name, count] of Object.entries(COUNTS)) {
    sum += weatherPresence(name, state) * count;
    total += count;
  }
  return sum / total;
}