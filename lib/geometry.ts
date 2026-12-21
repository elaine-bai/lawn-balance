export interface LatLon {
  lat: number;
  lon: number;
}

const EARTH_RADIUS_M = 6371008.8;
const SQFT_PER_SQM = 10.7639104167;

/**
 * Computes the area of a lat/lon polygon in square feet using a local
 * tangent-plane equirectangular projection centered at the polygon's mean latitude
 * (accurate to <0.1% for residential parcels and neighborhoods).
 */
export function calcPolygonAreaSqFt(points: LatLon[]): number {
  if (points.length < 3) return 0;

  const meanLatRad =
    (points.reduce((sum, p) => sum + p.lat, 0) / points.length) * (Math.PI / 180);
  const cosLat = Math.cos(meanLatRad);
  const degToRad = Math.PI / 180;

  const projected = points.map((p) => ({
    x: p.lon * degToRad * EARTH_RADIUS_M * cosLat,
    y: p.lat * degToRad * EARTH_RADIUS_M,
  }));

  let twiceArea = 0;
  for (let i = 0; i < projected.length; i++) {
    const a = projected[i];
    const b = projected[(i + 1) % projected.length];
    twiceArea += a.x * b.y - b.x * a.y;
  }

  const areaSqM = Math.abs(twiceArea) / 2;
  return areaSqM * SQFT_PER_SQM;
}

export function calcPolygonCentroid(points: LatLon[]): LatLon | null {
  if (points.length === 0) return null;
  const lat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const lon = points.reduce((sum, p) => sum + p.lon, 0) / points.length;
  return { lat, lon };
}
