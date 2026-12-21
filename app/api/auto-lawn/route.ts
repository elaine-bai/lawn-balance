import { NextResponse } from "next/server";
import { calcPolygonAreaSqFt, type LatLon } from "@/lib/geometry";

export const dynamic = "force-dynamic";

function ringToLatLon(ring: number[][]): LatLon[] {
  // Drop closing duplicate vertex if present
  const pts = ring.map(([lon, lat]) => ({ lat, lon }));
  if (
    pts.length > 2 &&
    Math.abs(pts[0].lat - pts[pts.length - 1].lat) < 1e-8 &&
    Math.abs(pts[0].lon - pts[pts.length - 1].lon) < 1e-8
  ) {
    pts.pop();
  }
  return pts;
}

/**
 * Generates an editable rectangular yard polygon centered on (lat, lon)
 * with the target area in square feet (aspect ratio ~1.25:1).
 */
function buildYardBox(lat: number, lon: number, targetAreaSqFt: number): LatLon[] {
  const areaSqM = Math.max(50, targetAreaSqFt / 10.7639104);
  const widthM = Math.sqrt(areaSqM * 1.25);
  const heightM = areaSqM / widthM;

  const halfLatDeg = (heightM / 2) / 111195;
  const halfLonDeg = (widthM / 2) / (111195 * Math.cos((lat * Math.PI) / 180));

  return [
    { lat: lat - halfLatDeg, lon: lon - halfLonDeg },
    { lat: lat - halfLatDeg, lon: lon + halfLonDeg },
    { lat: lat + halfLatDeg, lon: lon + halfLonDeg },
    { lat: lat + halfLatDeg, lon: lon - halfLonDeg },
  ];
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const lat = parseFloat(searchParams.get("lat") ?? "");
  const lon = parseFloat(searchParams.get("lon") ?? "");

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return NextResponse.json({ error: "Valid lat and lon are required." }, { status: 400 });
  }

  let buildingPolygon: LatLon[] | null = null;
  let buildingSqFt = 0;
  let parcelPolygon: LatLon[] | null = null;
  let parcelSqFt = 0;

  // Query Nominatim (building footprint) and NYS Tax Parcels in parallel
  const [nomRes, nysRes] = await Promise.allSettled([
    fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&format=jsonv2&polygon_geojson=1&zoom=18`,
      {
        headers: { "User-Agent": "LawnBALANCE/0.1 (homeowner-nutrient-planner)" },
        signal: AbortSignal.timeout(4500),
      }
    ),
    fetch(
      `https://gisservices.its.ny.gov/arcgis/rest/services/NYS_Tax_Parcels_Public/FeatureServer/1/query?geometry=${lon.toFixed(6)},${lat.toFixed(6)}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=CALC_ACRES,MUNI_NAME&returnGeometry=true&outSR=4326&f=json`,
      {
        signal: AbortSignal.timeout(3500),
      }
    ),
  ]);

  if (nomRes.status === "fulfilled" && nomRes.value.ok) {
    try {
      const nom = (await nomRes.value.json()) as {
        geojson?: { type?: string; coordinates?: number[][][] | number[][][][] };
      };
      if (nom.geojson?.type === "Polygon" && Array.isArray(nom.geojson.coordinates?.[0])) {
        const pts = ringToLatLon(nom.geojson.coordinates[0] as number[][]);
        const area = calcPolygonAreaSqFt(pts);
        // Only treat as a residential building footprint if between 300 and 15,000 ft^2
        if (area >= 300 && area <= 15000) {
          buildingPolygon = pts;
          buildingSqFt = Math.round(area);
        }
      }
    } catch {
      // Ignore parse errors
    }
  }

  if (nysRes.status === "fulfilled" && nysRes.value.ok) {
    try {
      const nys = (await nysRes.value.json()) as {
        features?: Array<{
          geometry?: { rings?: number[][][] };
        }>;
      };
      const ring = nys.features?.[0]?.geometry?.rings?.[0];
      if (Array.isArray(ring) && ring.length >= 3) {
        const pts = ringToLatLon(ring);
        const area = calcPolygonAreaSqFt(pts);
        if (area >= 500 && area <= 500000) {
          parcelPolygon = pts;
          parcelSqFt = Math.round(area);
        }
      }
    } catch {
      // Ignore parse errors
    }
  }

  if (parcelPolygon && parcelSqFt > 0) {
    // Parcel minus house footprint minus 15% driveway/hardscape allowance
    const hardscape = Math.round(parcelSqFt * 0.15);
    const estimatedLawnSqFt = Math.max(400, parcelSqFt - buildingSqFt - hardscape);
    return NextResponse.json({
      estimatedLawnSqFt,
      buildingSqFt,
      parcelSqFt,
      lawnPolygon: parcelPolygon,
      buildingPolygon,
      method: "NYS Tax Parcel − house footprint − 15% hardscape",
    });
  }

  if (buildingPolygon && buildingSqFt > 0) {
    // Typical Northeast suburban lot lawn-to-footprint ratio (~2.2x house footprint)
    const estimatedLawnSqFt = Math.max(
      1000,
      Math.min(18000, Math.round(buildingSqFt * 2.2))
    );
    return NextResponse.json({
      estimatedLawnSqFt,
      buildingSqFt,
      parcelSqFt: null,
      lawnPolygon: buildYardBox(lat, lon, estimatedLawnSqFt),
      buildingPolygon,
      method: `OSM house footprint (${buildingSqFt.toLocaleString("en-US")} ft²) × suburban yard ratio — refine vertices on map`,
    });
  }

  const fallbackLawnSqFt = 5000;
  return NextResponse.json({
    estimatedLawnSqFt: fallbackLawnSqFt,
    buildingSqFt: 0,
    parcelSqFt: null,
    lawnPolygon: buildYardBox(lat, lon, fallbackLawnSqFt),
    buildingPolygon: null,
    method: "Default 5,000 ft² starter box — click corners on the map to trace your exact lawn",
  });
}
