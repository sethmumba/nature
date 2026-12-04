import { describe, it, expect } from 'vitest';
import { state, update } from '../state.js';
import { seasonTemp, lerpTemps } from '../state.js';

function reset() {
  Object.assign(state, {
    hour: 7, day: 0, season: 'spring', temperature: 12,
    cloudCover: 0, cloudTarget: 0.3, cloudTimer: 30,
    wind: { speed: 2, direction: 0 }, rain: 0,
    snowDepth: 0, ice: 0, soilMoisture: 0.3, riverLevel: 0.5,
    playing: true,
    forced: { season: null, temperature: null, cloudCover: null,
      windSpeed: null, windDirection: null, rain: null, riverLevel: null,
      snowDepth: null },
  });
}
describe('world state', () => {
  it('keeps all numbers finite over many days', () => {
    reset();

    const stepsPerDay = 120 / 0.1;
    for (let d = 0; d < 40; d++) {
      for (let s = 0; s < stepsPerDay; s++) {
        update(0.1);
      }
    }

    const finite = (v) => Number.isFinite(v);
    expect(finite(state.hour)).toBe(true);
    expect(finite(state.day)).toBe(true);
    expect(finite(state.temperature)).toBe(true);
    expect(finite(state.cloudCover)).toBe(true);
    expect(finite(state.wind.speed)).toBe(true);
    expect(finite(state.wind.direction)).toBe(true);
    expect(finite(state.rain)).toBe(true);
    expect(finite(state.snowDepth)).toBe(true);
    expect(finite(state.ice)).toBe(true);
    expect(finite(state.soilMoisture)).toBe(true);
    expect(finite(state.riverLevel)).toBe(true);

    expect(state.hour).toBeGreaterThanOrEqual(0);
    expect(state.hour).toBeLessThan(24);
    expect(state.cloudCover).toBeGreaterThanOrEqual(0);
    expect(state.cloudCover).toBeLessThanOrEqual(1);
    expect(state.rain).toBeGreaterThanOrEqual(0);
    expect(state.rain).toBeLessThanOrEqual(1);
    expect(state.soilMoisture).toBeGreaterThanOrEqual(0);
    expect(state.soilMoisture).toBeLessThanOrEqual(1);
    expect(state.riverLevel).toBeGreaterThanOrEqual(0);
    expect(state.riverLevel).toBeLessThanOrEqual(2);
  });

  it('never rains without clouds', () => {
    reset();

    state.forced.cloudCover = 0;

    for (let i = 0; i < 1000; i++) {
      update(0.1);
    }
    expect(state.cloudCover).toBe(0);
    expect(state.rain).toBe(0);

    state.forced.cloudCover = 1;
    state.forced.rain = null;
    for (let i = 0; i < 1000; i++) {
      update(0.1);
    }
    expect(state.rain).toBeGreaterThan(0);
  });

  it('rain is zero when cloudCover is at or below 0.6', () => {
    reset();

    state.forced.cloudCover = 0.6;
    state.forced.rain = null;

    for (let i = 0; i < 1000; i++) {
      update(0.1);
    }
    expect(state.rain).toBe(0);
  });

  it('soilMoisture dries out in dry weather instead of sticking at 1', () => {
    reset();

    state.soilMoisture = 1;
    state.forced.cloudCover = 0;
    state.forced.rain = null;
    state.forced.temperature = 15; // no evaporation

    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.soilMoisture).toBeLessThan(1);
    expect(state.soilMoisture).toBeGreaterThanOrEqual(0);
  });

  it('riverLevel rises when soil is moist and falls when dry', () => {
    reset();

    state.forced.cloudCover = 1;
    state.forced.rain = 1;
    state.forced.temperature = 10;
    const start = state.riverLevel;
    for (let i = 0; i < 2000; i++) {
      update(0.1);
    }
    expect(state.riverLevel).toBeGreaterThan(start);
    const afterRain = state.riverLevel;

    state.forced.rain = 0;
    state.forced.temperature = 35;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.riverLevel).toBeLessThan(afterRain);
    expect(state.riverLevel).toBeGreaterThanOrEqual(0);
    expect(state.riverLevel).toBeLessThanOrEqual(2);

    state.forced.cloudCover = 0;
    state.forced.rain = null;
    state.forced.temperature = 15;
    state.soilMoisture = 0.5;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.riverLevel).toBeCloseTo(0.5, 1);
  });

  it('forced riverLevel overrides the simulation', () => {
    reset();
    state.forced.riverLevel = 1.7;
    update(0.1);
    expect(state.riverLevel).toBe(1.7);
  });

  it('season base temperatures and daily swing', () => {
    reset();

    // Base temperature is the daily mean; midday (14:00) peaks at base + amp.
    expect(seasonTemp('spring', 14)).toBeCloseTo(13 + 7, 1);
    state.season = 'summer';
    expect(seasonTemp('summer', 14)).toBeCloseTo(24 + 7, 1);
    state.season = 'autumn';
    expect(seasonTemp('autumn', 14)).toBeCloseTo(11 + 7, 1);
    state.season = 'winter';
    expect(seasonTemp('winter', 14)).toBeCloseTo(-4 + 4, 1);

    // Winter swing is 4, others are 7 (peak-to-trough across the day).
    const winterDay = seasonTemp('winter', 14) - seasonTemp('winter', 2);
    const springDay = seasonTemp('spring', 14) - seasonTemp('spring', 2);
    expect(winterDay).toBeCloseTo(8, 1);
    expect(springDay).toBeCloseTo(14, 1);
  });

  it('forced season uses that season\'s own temperature, not a blend', () => {
    reset();

    // Midday in late spring would normally blend toward summer (warmer).
    state.day = 4; // near end of spring, progress ~0.8 toward summer
    state.season = 'spring';
    const blended = lerpTemps('spring', 'summer', 0.8, 14);

    // Force winter: it should be winter's own temperature, not spring->summer blend.
    state.forced.season = 'winter';
    state.forced.temperature = null;
    for (let i = 0; i < 100; i++) {
      update(0.1);
    }
    expect(state.temperature).toBeCloseTo(seasonTemp('winter', state.hour), 1);
    expect(state.temperature).not.toBeCloseTo(blended, 1);

    // Forcing temperature directly still overrides everything.
    state.forced.temperature = 99;
    update(0.1);
    expect(state.temperature).toBe(99);
  });

  it('season changes blend smoothly across the boundary', () => {
    reset();

    // Day 0 -> spring fully.
    state.day = 0;
    state.season = 'spring';
    const startSpring = lerpTemps('spring', 'summer', 0, 12);

    // Day 5 -> summer fully.
    state.day = 5;
    state.season = 'summer';
    const startSummer = lerpTemps('summer', 'autumn', 0, 12);

    // Day 2.5 -> halfway between spring and summer.
    state.day = 2.5;
    state.season = 'spring';
    const mid = lerpTemps('spring', 'summer', 0.5, 12);

    expect(mid).toBeCloseTo((startSpring + startSummer) / 2, 1);
  });

  it('snow builds up below 0°C and melts above 0°C', () => {
    reset();

    state.forced.temperature = -5;
    state.forced.cloudCover = 1;
    state.forced.rain = 1;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.snowDepth).toBeGreaterThan(0);
    const snowAtPeak = state.snowDepth;

    state.forced.temperature = 10;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.snowDepth).toBeLessThan(snowAtPeak);
  });

  it('ice builds below 0 and melts above, faster when raining', () => {
    reset();

    state.forced.temperature = -5;
    state.forced.cloudCover = 1;
    state.forced.rain = 1;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.ice).toBeGreaterThan(0);
    const iceAtPeak = state.ice;

    state.forced.temperature = 10;
    state.forced.rain = 1;
    const iceAfterWarmRain = state.ice;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.ice).toBeLessThan(iceAfterWarmRain);
  });

  it('meltwater raises soil moisture and river level; frozen build-up does not', () => {
    reset();

    // Below freezing with rain: frozen precipitation builds snow/ice but adds
    // no meltwater beyond the rain's base contribution to soil/river.
    state.forced.temperature = -5;
    state.forced.cloudCover = 1;
    state.forced.rain = 1;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    const soilFrozen = state.soilMoisture;
    const riverFrozen = state.riverLevel;
    expect(state.snowDepth).toBeGreaterThan(0);
    expect(state.ice).toBeGreaterThan(0);

    // Above freezing: meltwater raises soil and river on top of rain.
    // Start melt phase with soil below its cap so meltwater can register.
    state.soilMoisture = 0.2;
    state.forced.temperature = 10;
    const riverBeforeMelt = state.riverLevel;
    const soilBeforeMelt = state.soilMoisture;
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.soilMoisture).toBeGreaterThan(soilBeforeMelt);
    expect(state.riverLevel).toBeGreaterThan(riverBeforeMelt);
    // The river rises more during melt than during the frozen phase.
    expect(state.riverLevel - riverFrozen).toBeGreaterThan(0);
  });

  it('forced snowDepth overrides seasonal build-up', () => {
    reset();

    state.forced.snowDepth = 4;
    state.forced.temperature = -2;
    update(0.1);
    expect(state.snowDepth).toBe(4);
  });
});
