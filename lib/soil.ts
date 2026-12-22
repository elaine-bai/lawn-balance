import type { DailyWeather } from "./weather";

export const DEFAULT_WHC_INCHES = 1.2;

export interface SoilDayState {
  date: string;
  storageInches: number;
  drainageInches: number;
  top2InSaturated: boolean;
}

export interface SoilWaterState {
  whcInches: number;
  currentStorageInches: number;
  forecast72hRainInches: number;
  projectedStorage72hInches: number;
  top2InSaturated: boolean;
  storagePct: number;
  projectedPct: number;
  history: SoilDayState[];
}

/**
 * Advances the root-zone bucket water balance by one day.
 * Storage is clamped to [0, whcInches]; excess above WHC drains (leaching risk).
 */
export function simulateSoilDay(
  prevStorageInches: number,
  day: Pick<DailyWeather, "date" | "etoInches" | "precipInches">,
  kl: number,
  whcInches: number = DEFAULT_WHC_INCHES
): SoilDayState {
  const etl = Math.max(0, day.etoInches * kl);
  const precip = Math.max(0, day.precipInches);
  const raw = prevStorageInches + precip - etl;
  const drainageInches = Math.max(0, raw - whcInches);
  const storageInches = Math.max(0, Math.min(whcInches, raw));

  // Top 2 inches saturated if root zone >= 90% WHC or heavy recent rain (>0.5 in) on moist soil (>=80% WHC)
  const top2InSaturated =
    storageInches >= whcInches * 0.9 ||
    (precip >= 0.5 && storageInches >= whcInches * 0.8);

  return {
    date: day.date,
    storageInches,
    drainageInches,
    top2InSaturated,
  };
}

/** Share of WHC turf can use before it needs irrigation (management allowed depletion, FAO-56). */
export const ALLOWED_DEPLETION = 0.5;

/**
 * Irrigation actually needed (inches): the weather deficit, less water already
 * stored above the allowed-depletion level. Never irrigates saturated soil.
 */
export function calcIrrigationNeed(params: {
  deficitInches: number;
  storageInches: number;
  whcInches: number;
  top2InSaturated: boolean;
}): number {
  if (params.top2InSaturated || params.deficitInches <= 0) return 0;
  const usable = Math.max(0, params.storageInches - params.whcInches * ALLOWED_DEPLETION);
  return Math.max(0, params.deficitInches - usable);
}

/**
 * Computes root-zone water balance over the past 7 days and projects 72h forecast rain.
 */
export function computeSoilWaterBalance(params: {
  pastDays: DailyWeather[];
  forecastDays: DailyWeather[];
  kl: number;
  whcInches?: number;
  initialStorageFraction?: number;
}): SoilWaterState {
  const whcInches = params.whcInches ?? DEFAULT_WHC_INCHES;
  const initialFraction = params.initialStorageFraction ?? 0.65;
  let storage = whcInches * initialFraction;
  const history: SoilDayState[] = [];

  for (const day of params.pastDays) {
    const next = simulateSoilDay(storage, day, params.kl, whcInches);
    history.push(next);
    storage = next.storageInches;
  }

  const lastDay = history[history.length - 1];
  const recent48hRain = params.pastDays
    .slice(-2)
    .reduce((sum, d) => sum + Math.max(0, d.precipInches), 0);

  const top2InSaturated =
    (lastDay?.top2InSaturated ?? false) ||
    storage >= whcInches * 0.9 ||
    (recent48hRain >= 0.75 && storage >= whcInches * 0.8);

  const forecast72hRainInches = params.forecastDays
    .slice(0, 3)
    .reduce((sum, d) => sum + Math.max(0, d.precipInches), 0);

  const projectedStorage72hInches = storage + forecast72hRainInches;

  return {
    whcInches,
    currentStorageInches: storage,
    forecast72hRainInches,
    projectedStorage72hInches,
    top2InSaturated,
    storagePct: Math.round((storage / whcInches) * 100),
    projectedPct: Math.round((projectedStorage72hInches / whcInches) * 100),
    history,
  };
}
