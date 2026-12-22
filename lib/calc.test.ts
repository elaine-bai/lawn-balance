import { describe, expect, it } from "vitest";
import {
  calcContainerNitrogenG,
  calcContainerProductMassG,
  calcContainerWaterMl,
  calcDeficit,
  calcETL,
  calcFeedingCounts,
  calcFertilizerSummary,
  calcIrrigationSummary,
  calcNitrogenLb,
  calcProductMassLb,
  calcRunTimeMin,
  calcVolumeGallons,
  getLandscapeCoefficient,
} from "./calc";

describe("lib/calc — irrigation formulas", () => {
  it("computes ETL = ETo * KL", () => {
    expect(calcETL(1.2, 0.8)).toBeCloseTo(0.96, 5);
    expect(calcETL(1.0, getLandscapeCoefficient("fescue"))).toBeCloseTo(0.5, 5);
    expect(calcETL(0, 0.8)).toBe(0);
  });

  it("computes deficit D = max(0, ETL - Pe)", () => {
    expect(calcDeficit(0.96, 0.2)).toBeCloseTo(0.76, 5);
    expect(calcDeficit(0.2, 0.6)).toBe(0);
  });

  it("computes volume V = D * A * 0.623 gallons", () => {
    expect(calcVolumeGallons(0.76, 5000)).toBeCloseTo(2367.4, 2);
    expect(calcVolumeGallons(0, 5000)).toBe(0);
  });

  it("computes sprinkler run time T = 60 * D / (PR * IE)", () => {
    expect(calcRunTimeMin(0.76, 1.5, 0.7)).toBeCloseTo(43.4286, 3);
    expect(calcRunTimeMin(0, 1.5, 0.7)).toBe(0);
    expect(() => calcRunTimeMin(0.5, 0, 0.7)).toThrow();
    expect(() => calcRunTimeMin(0.5, 1.5, 0)).toThrow();
  });

  it("computes container water (mL) = D * 2.54 * Ac (cm^2)", () => {
    // 1 inch over 1000 cm^2 = 2540 mL
    expect(calcContainerWaterMl(1.0, 1000)).toBeCloseTo(2540, 5);
    expect(calcContainerWaterMl(0.5, 400)).toBeCloseTo(508, 5);
    expect(calcContainerWaterMl(0, 400)).toBe(0);
  });

  it("computes full irrigation summary matching design.html May scenario", () => {
    const res = calcIrrigationSummary({
      etoInches: 1.2,
      effectiveRainInches: 0.2,
      grass: "cool",
      areaSqFt: 5000,
      precipRateInPerHr: 1.5,
      efficiency: 0.7,
    });
    expect(res.kl).toBe(0.8);
    expect(res.etlInches).toBeCloseTo(0.96, 5);
    expect(res.deficitInches).toBeCloseTo(0.76, 5);
    expect(Math.round(res.runTimeMin)).toBe(43);
    expect(Math.round(res.volumeGallons)).toBe(2367);
  });
});

describe("lib/calc — fertilizer formulas", () => {
  it("computes nitrogen allowed N = (A / 1000) * R with default R=0.6", () => {
    expect(calcNitrogenLb(5000)).toBeCloseTo(3.0, 5);
    expect(calcNitrogenLb(2500, 0.6)).toBeCloseTo(1.5, 5);
    expect(calcNitrogenLb(0)).toBe(0);
  });

  it("computes product mass M = N / (%N / 100)", () => {
    expect(calcProductMassLb(3.0, 24)).toBeCloseTo(12.5, 5);
    expect(calcProductMassLb(3.0, 30)).toBeCloseTo(10.0, 5);
    expect(() => calcProductMassLb(3.0, 0)).toThrow();
    expect(() => calcProductMassLb(3.0, 110)).toThrow();
  });

  it("computes container nitrogen Nc = 2.93 g/m^2 * Ac (m^2) and product mass", () => {
    expect(calcContainerNitrogenG(0.5)).toBeCloseTo(1.465, 5);
    expect(calcContainerProductMassG(2.93, 24)).toBeCloseTo(12.2083, 3);
  });

  it("computes full fertilizer summary matching design.html defaults", () => {
    const res = calcFertilizerSummary({ areaSqFt: 5000, percentN: 24 });
    expect(res.nitrogenLb).toBeCloseTo(3.0, 5);
    expect(res.productMassLb).toBeCloseTo(12.5, 5);
  });

  it("expresses the yearly N budget as whole feedings", () => {
    expect(calcFeedingCounts(0, 1.8, 0.6)).toEqual({ used: 0, allowed: 3, over: false });
    expect(calcFeedingCounts(0.6 + 0.6 + 0.6, 1.8, 0.6)).toEqual({ used: 3, allowed: 3, over: false });
    expect(calcFeedingCounts(2.4, 1.8, 0.6)).toEqual({ used: 3, allowed: 3, over: true });
    // NJ: 3.2 lb cap at 0.7 lb per feeding allows 4 full feedings; partial use rounds up
    expect(calcFeedingCounts(0.8, 3.2, 0.7)).toEqual({ used: 2, allowed: 4, over: false });
  });
});
