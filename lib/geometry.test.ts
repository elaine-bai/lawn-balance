import { describe, expect, it } from "vitest";
import { calcPolygonAreaSqFt, calcPolygonCentroid } from "./geometry";

describe("lib/geometry — lawn polygon area & centroid", () => {
  it("computes realistic area in sq ft for a ~100m x 100m parcel near Long Island", () => {
    // At lat 40.87, 1 deg lat ≈ 111,195 m, 1 deg lon ≈ 84,085 m
    // 100 m ≈ 0.0008993 deg lat, 0.0011893 deg lon -> 10,000 m^2 ≈ 107,639 ft^2
    const pts = [
      { lat: 40.87, lon: -73.42 },
      { lat: 40.87, lon: -73.42 + 0.0011893 },
      { lat: 40.87 + 0.0008993, lon: -73.42 + 0.0011893 },
      { lat: 40.87 + 0.0008993, lon: -73.42 },
    ];
    const areaSqFt = calcPolygonAreaSqFt(pts);
    expect(areaSqFt).toBeGreaterThan(106500);
    expect(areaSqFt).toBeLessThan(108800);
  });

  it("returns 0 for fewer than 3 points", () => {
    expect(calcPolygonAreaSqFt([])).toBe(0);
    expect(calcPolygonAreaSqFt([{ lat: 40.8, lon: -73.4 }])).toBe(0);
    expect(
      calcPolygonAreaSqFt([
        { lat: 40.8, lon: -73.4 },
        { lat: 40.81, lon: -73.41 },
      ])
    ).toBe(0);
  });

  it("computes polygon centroid", () => {
    const c = calcPolygonCentroid([
      { lat: 40, lon: -74 },
      { lat: 42, lon: -72 },
    ]);
    expect(c).toEqual({ lat: 41, lon: -73 });
    expect(calcPolygonCentroid([])).toBeNull();
  });
});
