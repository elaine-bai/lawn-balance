import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchWeatherForLocation, type GeoLocation } from "./weather";

const NY_OFFSET = -5 * 3600;

/** Fake Open-Meteo: 7 past + 7 forecast days around the current (faked) New York date. */
function mockOpenMeteo() {
  const mock = vi.fn(async () => {
    const localNow = Date.now() + NY_OFFSET * 1000;
    const time = Array.from({ length: 14 }, (_, i) =>
      new Date(localNow + (i - 7) * 86_400_000).toISOString().slice(0, 10)
    );
    const zeros = time.map(() => 0);
    return Response.json({
      utc_offset_seconds: NY_OFFSET,
      daily_units: { et0_fao_evapotranspiration: "mm", precipitation_sum: "inch" },
      daily: {
        time,
        et0_fao_evapotranspiration: zeros,
        precipitation_sum: zeros,
        temperature_2m_mean: zeros,
      },
    });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

let nextLat = 40; // a new place per test, so saved copies don't carry over
let place: GeoLocation;

describe("lib/weather — freshness", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    place = { zip: "11743", lat: nextLat++, lon: -73, city: "", stateCode: "NY", source: "map" };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reuses a forecast within 30 minutes, then waits for a new one", async () => {
    const mock = mockOpenMeteo();
    vi.setSystemTime("2026-12-21T17:00:00Z");
    await fetchWeatherForLocation(place);
    vi.setSystemTime("2026-12-21T17:29:00Z");
    await fetchWeatherForLocation(place);
    expect(mock).toHaveBeenCalledTimes(1);

    vi.setSystemTime("2026-12-23T17:00:00Z");
    const later = await fetchWeatherForLocation(place);
    expect(mock).toHaveBeenCalledTimes(2);
    expect(later.todayDate).toBe("2026-12-23");
  });

  it("refetches after local midnight even when the copy is recent", async () => {
    const mock = mockOpenMeteo();
    vi.setSystemTime("2026-12-22T04:50:00Z"); // 11:50 pm Dec 21 in New York
    expect((await fetchWeatherForLocation(place)).todayDate).toBe("2026-12-21");
    vi.setSystemTime("2026-12-22T05:10:00Z"); // 12:10 am Dec 22
    expect((await fetchWeatherForLocation(place)).todayDate).toBe("2026-12-22");
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("warns instead of showing an expired forecast when the weather service is down", async () => {
    mockOpenMeteo();
    vi.setSystemTime("2026-12-21T17:00:00Z");
    await fetchWeatherForLocation(place);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    vi.setSystemTime("2026-12-23T17:00:00Z");
    const res = await fetchWeatherForLocation(place);
    expect(res.source).toBe("fallback");
    expect(res.warning).toBeTruthy();
  });
});
