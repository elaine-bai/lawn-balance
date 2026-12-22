import { describe, expect, it } from "vitest";
import {
  calcIrrigationNeed,
  computeSoilWaterBalance,
  DEFAULT_WHC_INCHES,
  simulateSoilDay,
} from "./soil";
import type { DailyWeather } from "./weather";

describe("lib/soil — bucket water balance", () => {
  it("clamps storage to [0, WHC] and records drainage when rain exceeds WHC", () => {
    const wet = simulateSoilDay(
      1.0,
      { date: "2026-04-15", etoInches: 0.1, precipInches: 0.6 },
      0.8,
      DEFAULT_WHC_INCHES
    );
    expect(wet.storageInches).toBeCloseTo(1.2, 5);
    expect(wet.drainageInches).toBeCloseTo(0.32, 5);
    expect(wet.top2InSaturated).toBe(true);

    const dry = simulateSoilDay(
      0.05,
      { date: "2026-07-15", etoInches: 0.3, precipInches: 0 },
      0.8,
      DEFAULT_WHC_INCHES
    );
    expect(dry.storageInches).toBe(0);
    expect(dry.drainageInches).toBe(0);
    expect(dry.top2InSaturated).toBe(false);
  });

  it("computes current storage, 72h projected storage, and saturation flag", () => {
    const pastDays: DailyWeather[] = [
      { date: "2026-05-05", etoInches: 0.15, precipInches: 0 },
      { date: "2026-05-06", etoInches: 0.15, precipInches: 0 },
      { date: "2026-05-07", etoInches: 0.15, precipInches: 0.1 },
      { date: "2026-05-08", etoInches: 0.15, precipInches: 0 },
      { date: "2026-05-09", etoInches: 0.15, precipInches: 0 },
      { date: "2026-05-10", etoInches: 0.15, precipInches: 0 },
      { date: "2026-05-11", etoInches: 0.15, precipInches: 0 },
    ];
    const forecastDays: DailyWeather[] = [
      { date: "2026-05-12", etoInches: 0.16, precipInches: 0 },
      { date: "2026-05-13", etoInches: 0.16, precipInches: 0.05 },
      { date: "2026-05-14", etoInches: 0.16, precipInches: 0.1 },
      { date: "2026-05-15", etoInches: 0.16, precipInches: 0.4 },
    ];

    const state = computeSoilWaterBalance({ pastDays, forecastDays, kl: 0.8 });
    expect(state.whcInches).toBe(1.2);
    expect(state.currentStorageInches).toBeLessThan(0.5);
    expect(state.forecast72hRainInches).toBeCloseTo(0.15, 5);
    expect(state.projectedStorage72hInches).toBeLessThan(DEFAULT_WHC_INCHES);
    expect(state.top2InSaturated).toBe(false);
  });

  it("never waters saturated soil, and uses stored water before irrigating", () => {
    const base = { deficitInches: 0.3, whcInches: 1.2, top2InSaturated: false };
    expect(calcIrrigationNeed({ ...base, storageInches: 1.15, top2InSaturated: true })).toBe(0);
    expect(calcIrrigationNeed({ ...base, storageInches: 1.0 })).toBe(0);
    expect(calcIrrigationNeed({ ...base, storageInches: 0.7 })).toBeCloseTo(0.2, 5);
    expect(calcIrrigationNeed({ ...base, storageInches: 0.3 })).toBeCloseTo(0.3, 5);
  });

  it("flags top 2 inches saturated after heavy recent rain", () => {
    const pastDays: DailyWeather[] = [
      { date: "2026-09-01", etoInches: 0.1, precipInches: 0.2 },
      { date: "2026-09-02", etoInches: 0.1, precipInches: 0.1 },
      { date: "2026-09-03", etoInches: 0.1, precipInches: 0.2 },
      { date: "2026-09-04", etoInches: 0.1, precipInches: 0.1 },
      { date: "2026-09-05", etoInches: 0.1, precipInches: 0.2 },
      { date: "2026-09-06", etoInches: 0.1, precipInches: 0.4 },
      { date: "2026-09-07", etoInches: 0.1, precipInches: 0.6 },
    ];
    const forecastDays: DailyWeather[] = [
      { date: "2026-09-08", etoInches: 0.14, precipInches: 0 },
      { date: "2026-09-09", etoInches: 0.14, precipInches: 0 },
      { date: "2026-09-10", etoInches: 0.14, precipInches: 0 },
    ];
    const state = computeSoilWaterBalance({ pastDays, forecastDays, kl: 0.8 });
    expect(state.top2InSaturated).toBe(true);
    expect(state.currentStorageInches).toBeCloseTo(1.2, 5);
  });
});
