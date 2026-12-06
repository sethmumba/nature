// World state — single source of truth. Pure logic, no Three.js.
//
// Values: hour, day, season, temperature, cloudCover, wind (speed, direction),
// rain, snowDepth, ice, soilMoisture, riverLevel. Every value has a default.
//
// One day = 10 minutes (600s) => 0.04 hours per real second.
// 5 days per season. Starts on a spring morning at 07:00.

const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const DAYS_PER_SEASON = 5;
const SECONDS_PER_DAY = 600;   // real seconds per game day: raise it for slower days
const HOURS_PER_SECOND = 24 / SECONDS_PER_DAY;

const SEASON_BASE_TEMP = { spring: 13, summer: 24, autumn: 11, winter: -4 };

function seasonAmplitude(season) {
  return season === 'winter' ? 4 : 7;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// Temperature driven by season and hour of day.
export function seasonTemp(season, hour) {
  const base = SEASON_BASE_TEMP[season] ?? SEASON_BASE_TEMP.spring;
  const amp = seasonAmplitude(season);
  const daily = amp * Math.cos(((hour - 14) / 24) * Math.PI * 2);
  return base + daily;
}

// Blend between two adjacent season temperature curves so season changes
// are smooth rather than a sudden jump at the season boundary.
export function lerpTemps(season, nextSeason, progress, hour) {
  const a = seasonTemp(season, hour);
  const b = seasonTemp(nextSeason, hour);
  return a + (b - a) * progress;
}

export const state = {
  hour: 7,            // start at 07:00
  day: 0,             // whole days elapsed
  season: 'spring',
  temperature: 12,
  cloudCover: 0,
  cloudTarget: 0.3,   // current drift target for cloud cover
  cloudTimer: 20 + Math.random() * 30, // seconds until the next new target
  wind: { speed: 2, direction: 0 },
  rain: 0,
  snowDepth: 0,
  ice: 0,
  soilMoisture: 0.3,
  riverLevel: 0.5,
  playing: true,
  // Forced overrides (null = let the simulation compute it).
  forced: {
    season: null,
    temperature: null,
    cloudCover: null,
    windSpeed: null,
    windDirection: null,
    rain: null,
    riverLevel: null,
    snowDepth: null,
  },
};

export function update(dt) {
  // Clamp delta time so a paused/tabbed-away tab can't spike the clock.
  if (!Number.isFinite(dt) || dt < 0) dt = 0;
  dt = clamp(dt, 0, 0.1);

  // ---- clock ----
  if (state.playing) {
    let h = state.hour + HOURS_PER_SECOND * dt;
    const daysPassed = Math.floor(h / 24);
    state.hour = h % 24;
    state.day += daysPassed;
  }

  // ---- season ----
  const seasonIndex = Math.floor(state.day / DAYS_PER_SEASON) % SEASONS.length;
  const computedSeason = SEASONS[seasonIndex];
  if (state.forced.season === null) {
    state.season = computedSeason;
  } else {
    state.season = state.forced.season;
  }

  // ---- temperature (smooth with hour and season) ----
  // A forced season uses that season's own temperature curve, not a blend
  // toward the next calendar season. A forced temperature overrides everything.
  if (state.forced.temperature !== null) {
    state.temperature = state.forced.temperature;
  } else if (state.forced.season !== null) {
    state.temperature = seasonTemp(state.forced.season, state.hour);
  } else {
    const nextSeason = SEASONS[(seasonIndex + 1) % SEASONS.length];
    // includes the time of day, so temperature never jumps at midnight
    const seasonProgress =
      ((state.day % DAYS_PER_SEASON) + state.hour / 24) / DAYS_PER_SEASON;
    state.temperature = lerpTemps(
      state.season, nextSeason, seasonProgress, state.hour);
  }

  // ---- cloud cover: picks a new target every 20-50 seconds, range 0 to 1 ----
  if (state.forced.cloudCover === null) {
    state.cloudTimer -= dt;
    if (state.cloudTimer <= 0) {
      state.cloudTarget = Math.random();
      state.cloudTimer = 20 + Math.random() * 30;
    }
    state.cloudCover += (state.cloudTarget - state.cloudCover) * 0.05 * dt;
    state.cloudCover = clamp(state.cloudCover, 0, 1);
  } else {
    state.cloudCover = clamp(state.forced.cloudCover, 0, 1);
  }

  // ---- rain only when cloudCover > 0.6, otherwise 0 ----
  const rainTarget = state.cloudCover > 0.6 ? state.cloudCover * 0.7 : 0;
  if (state.forced.rain === null) {
    state.rain += (rainTarget - state.rain) * 0.1 * dt;
    if (state.cloudCover <= 0.6) state.rain = 0;
    state.rain = clamp(state.rain, 0, 1);
  } else {
    state.rain = clamp(state.forced.rain, 0, 1);
    if (state.cloudCover <= 0.6) state.rain = 0;
  }

  // ---- wind drifts gradually ----
  if (state.forced.windSpeed === null) {
    const targetSpeed = 3;
    state.wind.speed += (targetSpeed - state.wind.speed) * 0.05 * dt
      + (Math.random() - 0.5) * 0.05 * dt;
    state.wind.speed = clamp(state.wind.speed, 0, 20);
  } else {
    state.wind.speed = clamp(state.forced.windSpeed, 0, 20);
  }
  if (state.forced.windDirection === null) {
    state.wind.direction += (Math.random() - 0.5) * 0.1 * dt;
    state.wind.direction = ((state.wind.direction % (Math.PI * 2)) + (Math.PI * 2)) % (Math.PI * 2);
  } else {
    state.wind.direction = ((state.forced.windDirection % (Math.PI * 2)) + (Math.PI * 2)) % (Math.PI * 2);
  }

  // ---- soil moisture & river level (rain raises them; dry weather lowers them) ----
  const evaporation = Math.max(0, state.temperature - 15) * 0.0005 * dt;
  // Dry weather drains soil slowly so it doesn't stick at 1 after rain stops.
  const dryDrain = state.rain > 0 ? 0 : 0.0001 * dt;
  const liquidRain = state.temperature > 0 ? state.rain : 0;
state.soilMoisture += liquidRain * 0.5 * dt - evaporation - dryDrain;
  state.soilMoisture = clamp(state.soilMoisture, 0, 1);

  // River rises when soil is moist, dries toward 0.5 when dry, settles around 0.5.
  const riverTarget = 0.5 + (state.soilMoisture - 0.5) * 0.8;
  state.riverLevel += (riverTarget - state.riverLevel) * 0.02 * dt;
  if (state.forced.riverLevel != null) {
    state.riverLevel = state.forced.riverLevel;
  }
  state.riverLevel = clamp(state.riverLevel, 0, 2);

  // ---- snow depth & ice ----
  // Below 0°C: snow and ice build up from precipitation. Above 0°C both melt,
  // faster when warmer or raining. Meltwater raises soil moisture and river
  // level. Frozen build-up (snow/ice) does not raise soil or river.
  const freezing = state.temperature <= 0;
  const precip = clamp(state.rain, 0, 1);

  let snowMelt = 0;
  let iceMelt = 0;
  if (freezing && precip > 0) {
    state.snowDepth += precip * 0.015 * dt;
    state.ice += precip * 0.008 * dt;
  } else if (!freezing) {
    const meltRate = (Math.max(0, state.temperature) * 0.02 + precip * 0.03) * dt;
    snowMelt = Math.min(state.snowDepth, meltRate);
    iceMelt = Math.min(state.ice, meltRate * 0.4);
    state.snowDepth -= snowMelt;
    state.ice -= iceMelt;
    state.soilMoisture += snowMelt * 0.5 + iceMelt * 0.25;
    state.riverLevel += snowMelt * 0.3 + iceMelt * 0.15;
  }

  state.soilMoisture = clamp(state.soilMoisture, 0, 1);
  state.riverLevel = clamp(state.riverLevel, 0, 2);
  state.snowDepth = clamp(state.snowDepth, 0, 5);
  state.ice = clamp(state.ice, 0, 5);

  // Forced snowDepth overrides seasonal build-up/melt.
  if (state.forced.snowDepth != null) {
    state.snowDepth = clamp(state.forced.snowDepth, 0, 5);
  }
}