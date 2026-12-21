export interface NwsForecastSummary {
  office: string;
  periodName: string;
  shortForecast: string;
  precipChancePct: number | null;
  temperatureF: number | null;
  source: "nws";
}

const NWS_HEADERS = {
  "User-Agent": "LawnBALANCE/0.1 (homeowner-nutrient-planner)",
  Accept: "application/geo+json",
};

/**
 * Fetches National Weather Service (api.weather.gov) point forecast alongside Open-Meteo.
 * Returns null gracefully if NWS is unavailable or outside US coverage.
 */
export async function fetchNwsForecast(
  lat: number,
  lon: number
): Promise<NwsForecastSummary | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  try {
    const pointsRes = await fetch(
      `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
      {
        headers: NWS_HEADERS,
        signal: AbortSignal.timeout(3500),
        next: { revalidate: 3600 },
      }
    );
    if (!pointsRes.ok) return null;

    const pointsJson = (await pointsRes.json()) as {
      properties?: {
        cwa?: string;
        forecast?: string;
      };
    };

    const forecastUrl = pointsJson.properties?.forecast;
    if (!forecastUrl) return null;

    const forecastRes = await fetch(forecastUrl, {
      headers: NWS_HEADERS,
      signal: AbortSignal.timeout(3500),
      next: { revalidate: 1800 },
    });
    if (!forecastRes.ok) return null;

    const forecastJson = (await forecastRes.json()) as {
      properties?: {
        periods?: Array<{
          name?: string;
          shortForecast?: string;
          temperature?: number;
          probabilityOfPrecipitation?: { value?: number | null };
        }>;
      };
    };

    const first = forecastJson.properties?.periods?.[0];
    if (!first) return null;

    return {
      office: pointsJson.properties?.cwa ?? "NWS",
      periodName: first.name ?? "Today",
      shortForecast: first.shortForecast ?? "",
      precipChancePct: first.probabilityOfPrecipitation?.value ?? null,
      temperatureF: first.temperature ?? null,
      source: "nws",
    };
  } catch {
    return null;
  }
}
