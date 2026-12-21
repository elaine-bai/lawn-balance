import type { DailyWeather } from "./weather";

export type ScenarioId = "live" | "dec" | "apr" | "may" | "sep";

export interface DemoScenario {
  id: Exclude<ScenarioId, "live">;
  label: string;
  dateIso: string;
  active: boolean;
  weeklyEtoInches: number;
  weeklyEffectiveRainInches: number;
  currentStorageInches: number;
  top2InSaturated: boolean;
  rain7d: number[];
  appliedAnnualN: number;
}

export const DEMO_SCENARIOS: Record<Exclude<ScenarioId, "live">, DemoScenario> = {
  dec: {
    id: "dec",
    label: "Dec 20",
    dateIso: "2026-12-20",
    active: false,
    weeklyEtoInches: 0.25,
    weeklyEffectiveRainInches: 0.6,
    currentStorageInches: 1.1,
    top2InSaturated: true,
    rain7d: [0.1, 0.5, 0, 0, 0.2, 0, 0],
    appliedAnnualN: 1.2,
  },
  apr: {
    id: "apr",
    label: "Apr 15",
    dateIso: "2026-04-15",
    active: true,
    weeklyEtoInches: 0.9,
    weeklyEffectiveRainInches: 0.4,
    currentStorageInches: 0.8,
    top2InSaturated: false,
    rain7d: [0, 0.2, 0.9, 0.3, 0, 0, 0],
    appliedAnnualN: 0,
  },
  may: {
    id: "may",
    label: "May 12",
    dateIso: "2026-05-12",
    active: true,
    weeklyEtoInches: 1.2,
    weeklyEffectiveRainInches: 0.2,
    currentStorageInches: 0.5,
    top2InSaturated: false,
    rain7d: [0, 0, 0.1, 0, 0.1, 0, 0],
    appliedAnnualN: 0.6,
  },
  sep: {
    id: "sep",
    label: "Sep 8",
    dateIso: "2026-09-08",
    active: true,
    weeklyEtoInches: 1.0,
    weeklyEffectiveRainInches: 0.5,
    currentStorageInches: 1.15,
    top2InSaturated: true,
    rain7d: [0, 0, 0, 0.1, 0, 0, 0],
    appliedAnnualN: 1.2,
  },
};

export function scenarioToForecastDays(sc: DemoScenario): DailyWeather[] {
  const start = new Date(`${sc.dateIso}T12:00:00Z`);
  const dailyEto = sc.weeklyEtoInches / 7;
  return sc.rain7d.map((precipInches, idx) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + idx);
    return {
      date: d.toISOString().slice(0, 10),
      etoInches: dailyEto,
      precipInches,
    };
  });
}
