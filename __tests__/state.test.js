import { describe, it, expect } from 'vitest';
import { state, update } from '../state.js';

describe('world state', () => {
  it('keeps all numbers finite over many days', () => {
    // Reset state to defaults.
    Object.assign(state, {
      hour: 7, day: 0, season: 'spring', temperature: 12,
      cloudCover: 0, wind: { speed: 2, direction: 0 }, rain: 0,
      snowDepth: 0, ice: 0, soilMoisture: 0.3, riverLevel: 0.5,
      playing: true, auto: true,
      forced: { season: null, temperature: null, cloudCover: null,
        windSpeed: null, windDirection: null, rain: null },
    });

    // Simulate 40 days (~80 minutes of real time per day? no — one day = 120s,
    // we step by 0.1s => 1200 steps per day).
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

    // And nothing escapes its sane bounds.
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
    Object.assign(state, {
      hour: 7, day: 0, season: 'spring', temperature: 12,
      cloudCover: 0, wind: { speed: 2, direction: 0 }, rain: 0,
      soilMoisture: 0.3, riverLevel: 0.5, playing: true, auto: true,
      forced: { season: null, temperature: null, cloudCover: null,
        windSpeed: null, windDirection: null, rain: null },
    });

    // Force cloud cover to 0 and keep it there.
    state.forced.cloudCover = 0;

    // With cloudCover at 0, rain must stay 0 even after many updates.
    for (let i = 0; i < 1000; i++) {
      update(0.1);
    }
    expect(state.cloudCover).toBe(0);
    expect(state.rain).toBe(0);

    // If we force clouds but not rain, rain should appear gradually.
    state.forced.cloudCover = 1;
    state.forced.rain = null;
    for (let i = 0; i < 1000; i++) {
      update(0.1);
    }
    expect(state.rain).toBeGreaterThan(0);
  });

  it('riverLevel rises when soil is moist and falls when dry', () => {
    Object.assign(state, {
      hour: 7, day: 0, season: 'spring', temperature: 12,
      cloudCover: 1, wind: { speed: 2, direction: 0 }, rain: 0,
      snowDepth: 0, ice: 0, soilMoisture: 0.5, riverLevel: 0.5,
      playing: true, auto: true,
      forced: { season: null, temperature: null, cloudCover: null,
        windSpeed: null, windDirection: null, rain: null, riverLevel: null },
    });

    // Heavy rain raises soil moisture, which raises the river.
    state.forced.cloudCover = 1;
    state.forced.rain = 1;
    state.forced.temperature = 10; // suppress evaporation (computed temp is overwritten each frame)
    const start = state.riverLevel;
    for (let i = 0; i < 2000; i++) {
      update(0.1);
    }
    expect(state.riverLevel).toBeGreaterThan(start);
    const afterRain = state.riverLevel;

    // Dry heat lowers the river back toward 0.5.
    state.forced.rain = 0;
    state.forced.temperature = 35; // strong evaporation
    for (let i = 0; i < 4000; i++) {
      update(0.1);
    }
    expect(state.riverLevel).toBeLessThan(afterRain);
    expect(state.riverLevel).toBeGreaterThanOrEqual(0);
    expect(state.riverLevel).toBeLessThanOrEqual(2);

    // Settles around 0.5 with neutral soil moisture (no evaporation, no rain).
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
    Object.assign(state, {
      hour: 7, day: 0, season: 'spring', temperature: 12,
      cloudCover: 0, wind: { speed: 2, direction: 0 }, rain: 0,
      soilMoisture: 0.5, riverLevel: 0.5, playing: true,
      forced: { season: null, temperature: null, cloudCover: null,
        windSpeed: null, windDirection: null, rain: null, riverLevel: null },
    });
    state.forced.riverLevel = 1.7;
    update(0.1);
    expect(state.riverLevel).toBe(1.7);
  });
});
