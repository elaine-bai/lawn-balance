import { DEFAULT_WHC_INCHES } from "./soil";

export interface SsurgoSoilLookup {
  whcInches: number;
  soilName: string;
  source: "ssurgo" | "default";
}

/**
 * Queries USDA NRCS Soil Data Access (SSURGO) for available water storage
 * in the top 25 cm (aws025wta, in cm) and scales to a 6-inch (15.24 cm) turf root zone.
 * Falls back cleanly to DEFAULT_WHC_INCHES (1.2 in) on timeout or error.
 */
export async function fetchSsurgoWhc(lat: number, lon: number): Promise<SsurgoSoilLookup> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { whcInches: DEFAULT_WHC_INCHES, soilName: "Default loam", source: "default" };
  }

  const query = `
    SELECT TOP 1 mu.muname, ma.aws025wta
    FROM mapunit mu
    INNER JOIN muaggatt ma ON mu.mukey = ma.mukey
    WHERE mu.mukey IN (
      SELECT * FROM SDA_Get_Mukey_from_intersection_with_WktWgs84('point(${lon.toFixed(5)} ${lat.toFixed(5)})')
    )
  `.trim();

  try {
    const res = await fetch("https://SDMDataAccess.sc.egov.usda.gov/Tabular/post.rest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, format: "JSON" }),
      signal: AbortSignal.timeout(3500),
      next: { revalidate: 86400 },
    });

    if (!res.ok) {
      return { whcInches: DEFAULT_WHC_INCHES, soilName: "Default loam", source: "default" };
    }

    const json = (await res.json()) as { Table?: Array<[string | null, string | null]> };
    const row = json.Table?.[0];
    if (!row) {
      return { whcInches: DEFAULT_WHC_INCHES, soilName: "Default loam", source: "default" };
    }

    const soilName = (row[0] ?? "USDA SSURGO soil").trim();
    const aws025Cm = parseFloat(row[1] ?? "");

    if (!Number.isFinite(aws025Cm) || aws025Cm <= 0) {
      return { whcInches: DEFAULT_WHC_INCHES, soilName, source: "default" };
    }

    // Scale 0-25 cm available water storage to 6 in (15.24 cm) turf root zone and convert cm -> in
    const scaledInches = (aws025Cm * (15.24 / 25)) / 2.54;
    const clamped = Math.max(0.5, Math.min(2.5, Number(scaledInches.toFixed(2))));

    return {
      whcInches: clamped,
      soilName,
      source: "ssurgo",
    };
  } catch {
    return { whcInches: DEFAULT_WHC_INCHES, soilName: "Default loam", source: "default" };
  }
}
