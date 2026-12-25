import { fetchFreshJson } from "./fresh-cache";

export interface GeoLocation {
  zip: string;
  lat: number;
  lon: number;
  city: string;
  stateCode: string;
  source: "zippopotam" | "map" | "fallback";
}

export interface DailyWeather {
  date: string; // YYYY-MM-DD
  etoInches: number;
  precipInches: number;
  tempMeanF?: number;
  soilTemp6cmF?: number;
}

export interface WeatherBundle {
  location: GeoLocation;
  todayDate: string; // YYYY-MM-DD
  pastDays: DailyWeather[]; // past 7 days (oldest -> yesterday)
  forecastDays: DailyWeather[]; // 7 days starting today (index 0 = today)
  weeklyEtoInches: number;
  weeklyEffectiveRainInches: number;
  rolling5dSoilTempF?: number;
  source: "open-meteo" | "fallback";
  warning?: string;
}

const KNOWN_ZIPS: Record<string, Omit<GeoLocation, "source">> = {
  "11743": { zip: "11743", lat: 40.8682, lon: -73.4257, city: "Huntington", stateCode: "NY" },
  "10580": { zip: "10580", lat: 40.9807, lon: -73.6837, city: "Rye", stateCode: "NY" },
  "11021": { zip: "11021", lat: 40.7889, lon: -73.726, city: "Great Neck", stateCode: "NY" },
  "10001": { zip: "10001", lat: 40.7506, lon: -73.9972, city: "New York", stateCode: "NY" },
  "11733": { zip: "11733", lat: 40.9257, lon: -73.1162, city: "Setauket", stateCode: "NY" },
  "06830": { zip: "06830", lat: 41.0262, lon: -73.6282, city: "Greenwich", stateCode: "CT" },
  "07030": { zip: "07030", lat: 40.744, lon: -74.0324, city: "Hoboken", stateCode: "NJ" },
};

const MM_PER_INCH = 25.4;
const PAST_DAYS = 7;

interface OpenMeteoResponse {
  utc_offset_seconds?: number;
  daily_units?: {
    et0_fao_evapotranspiration?: string;
    precipitation_sum?: string;
  };
  daily?: {
    time?: string[];
    et0_fao_evapotranspiration?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    temperature_2m_mean?: Array<number | null>;
  };
  hourly?: {
    time?: string[];
    soil_temperature_6cm?: Array<number | null>;
  };
}

/** Calendar date (YYYY-MM-DD) right now at the given offset from UTC. */
function localDateIso(utcOffsetSeconds: number): string {
  return new Date(Date.now() + utcOffsetSeconds * 1000).toISOString().slice(0, 10);
}

function toInches(value: number, unit?: string): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (unit && unit.toLowerCase().includes("inch")) {
    return value;
  }
  return value / MM_PER_INCH;
}

/** ETo and effective rain (80% of each day's rain, capped at 1.5 in/day) summed over the given days. */
export function sumWaterDemand(days: DailyWeather[]): {
  etoInches: number;
  effectiveRainInches: number;
} {
  return {
    etoInches: days.reduce((s, d) => s + d.etoInches, 0),
    effectiveRainInches: days.reduce((s, d) => s + Math.min(d.precipInches, 1.5) * 0.8, 0),
  };
}

export async function geocodeZip(zipRaw: string): Promise<GeoLocation> {
  const zip = zipRaw.trim().slice(0, 5);
  if (!/^\d{5}$/.test(zip)) {
    throw new Error(`Invalid US ZIP code: "${zipRaw}". Please enter a 5-digit ZIP.`);
  }

  try {
    const res = await fetch(`https://api.zippopotam.us/us/${zip}`, {
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 86400 },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        places?: Array<{
          latitude?: string;
          longitude?: string;
          "place name"?: string;
          "state abbreviation"?: string;
        }>;
      };
      const place = data.places?.[0];
      if (place?.latitude && place?.longitude) {
        return {
          zip,
          lat: parseFloat(place.latitude),
          lon: parseFloat(place.longitude),
          city: place["place name"] ?? "Unknown",
          stateCode: place["state abbreviation"] ?? "OT",
          source: "zippopotam",
        };
      }
    }
  } catch {
    // Fall through to built-in fallback table
  }

  const known = KNOWN_ZIPS[zip];
  if (known) {
    return { ...known, source: "fallback" };
  }

  // Never guess a location: the state (and its fertilizer law) is derived from it.
  throw new Error(`Couldn't find ZIP ${zip}. Check it, or search your address on the map.`);
}

function buildFallbackWeather(location: GeoLocation, referenceDate = new Date()): WeatherBundle {
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const pastDays: DailyWeather[] = [];
  const forecastDays: DailyWeather[] = [];

  for (let i = -7; i < 0; i++) {
    const d = new Date(referenceDate);
    d.setUTCDate(d.getUTCDate() + i);
    pastDays.push({
      date: fmt(d),
      etoInches: 0.12,
      precipInches: i === -2 ? 0.25 : 0.02,
      tempMeanF: 62,
      soilTemp6cmF: 58,
    });
  }
  for (let i = 0; i < 7; i++) {
    const d = new Date(referenceDate);
    d.setUTCDate(d.getUTCDate() + i);
    forecastDays.push({
      date: fmt(d),
      etoInches: 0.13,
      precipInches: i === 2 ? 0.2 : 0,
      tempMeanF: 64,
      soilTemp6cmF: 59,
    });
  }

  return {
    location,
    todayDate: fmt(referenceDate),
    pastDays,
    forecastDays,
    weeklyEtoInches: forecastDays.reduce((s, d) => s + d.etoInches, 0),
    weeklyEffectiveRainInches: forecastDays.reduce((s, d) => s + d.precipInches * 0.8, 0),
    rolling5dSoilTempF: 58,
    source: "fallback",
    warning: "Live weather API unavailable; showing conservative fallback weather.",
  };
}

function computeDailySoilTempMap(
  hourlyTimes?: string[],
  hourlySoilTemps?: Array<number | null>
): Map<string, number> {
  const sums = new Map<string, { total: number; count: number }>();
  if (!hourlyTimes || !hourlySoilTemps) return new Map();

  for (let i = 0; i < hourlyTimes.length; i++) {
    const t = hourlySoilTemps[i];
    if (typeof t !== "number" || !Number.isFinite(t)) continue;
    const dayKey = hourlyTimes[i].slice(0, 10);
    const cur = sums.get(dayKey) ?? { total: 0, count: 0 };
    cur.total += t;
    cur.count += 1;
    sums.set(dayKey, cur);
  }

  const means = new Map<string, number>();
  for (const [dayKey, { total, count }] of sums.entries()) {
    if (count > 0) means.set(dayKey, Number((total / count).toFixed(1)));
  }
  return means;
}

export async function fetchWeatherForLocation(location: GeoLocation): Promise<WeatherBundle> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", location.lat.toFixed(4));
  url.searchParams.set("longitude", location.lon.toFixed(4));
  url.searchParams.set(
    "daily",
    "et0_fao_evapotranspiration,precipitation_sum,temperature_2m_mean"
  );
  url.searchParams.set("hourly", "soil_temperature_6cm");
  url.searchParams.set("past_days", String(PAST_DAYS));
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set("precipitation_unit", "inch");
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("timezone", "auto");

  try {
    const data = await fetchFreshJson<OpenMeteoResponse>(url.toString(), {
      timeoutMs: 7000,
      maxAgeMs: 30 * 60 * 1000,
      // Also refetch once the lawn's local date moves past the saved "today"
      isCurrent: (saved) =>
        saved.daily?.time?.[PAST_DAYS] === localDateIso(saved.utc_offset_seconds ?? 0),
    });
    if (!data) {
      return buildFallbackWeather(location);
    }

    const times = data.daily?.time ?? [];
    const etos = data.daily?.et0_fao_evapotranspiration ?? [];
    const precips = data.daily?.precipitation_sum ?? [];
    const temps = data.daily?.temperature_2m_mean ?? [];

    if (times.length < 10) {
      return buildFallbackWeather(location);
    }

    const soilTempByDay = computeDailySoilTempMap(
      data.hourly?.time,
      data.hourly?.soil_temperature_6cm
    );

    const etoUnit = data.daily_units?.et0_fao_evapotranspiration ?? "mm";
    const precipUnit = data.daily_units?.precipitation_sum ?? "inch";

    const allDays: DailyWeather[] = times.map((date, idx) => ({
      date,
      etoInches: toInches(etos[idx] ?? 0, etoUnit),
      precipInches: toInches(precips[idx] ?? 0, precipUnit),
      tempMeanF: temps[idx] ?? undefined,
      soilTemp6cmF: soilTempByDay.get(date),
    }));

    const pastDays = allDays.slice(0, PAST_DAYS);
    const forecastDays = allDays.slice(PAST_DAYS, PAST_DAYS + 7);
    const todayDate = forecastDays[0]?.date ?? new Date().toISOString().slice(0, 10);

    const recent5SoilTemps = pastDays
      .slice(-5)
      .map((d) => d.soilTemp6cmF)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

    const rolling5dSoilTempF =
      recent5SoilTemps.length > 0
        ? Number(
            (recent5SoilTemps.reduce((a, b) => a + b, 0) / recent5SoilTemps.length).toFixed(1)
          )
        : undefined;

    const { etoInches: weeklyEtoInches, effectiveRainInches: weeklyEffectiveRainInches } =
      sumWaterDemand(forecastDays);

    return {
      location,
      todayDate,
      pastDays,
      forecastDays,
      weeklyEtoInches,
      weeklyEffectiveRainInches,
      rolling5dSoilTempF,
      source: "open-meteo",
    };
  } catch {
    return buildFallbackWeather(location);
  }
}

export async function fetchWeatherByZip(zipRaw: string): Promise<WeatherBundle> {
  const location = await geocodeZip(zipRaw);
  return fetchWeatherForLocation(location);
}
