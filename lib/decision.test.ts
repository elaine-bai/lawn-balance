import { describe, expect, it } from "vitest";
import { evaluateFertilizerDecision } from "./decision";
import type { DailyWeather } from "./weather";

function mkForecast(startIso: string, precips: number[], eto = 0.14): DailyWeather[] {
  const start = new Date(`${startIso}T12:00:00Z`);
  return precips.map((precipInches, i) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    return {
      date: d.toISOString().slice(0, 10),
      etoInches: eto,
      precipInches,
    };
  });
}

describe("lib/decision — 5-check coupling rule & next eligible date", () => {
  it("Dec 20 NY: fails legal, growing, and soil checks; waits until Apr 1", () => {
    const res = evaluateFertilizerDecision({
      dateIso: "2026-12-20",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 1.1,
      top2InSaturated: true,
      forecastDays: mkForecast("2026-12-20", [0.1, 0.5, 0, 0, 0.2, 0, 0], 0.04),
      appliedAnnualNLbPer1000SqFt: 1.2,
    });

    expect(res.canApplyToday).toBe(false);
    expect(res.checks.find((c) => c.id === "legal")?.pass).toBe(false);
    expect(res.checks.find((c) => c.id === "growing")?.pass).toBe(false);
    expect(res.checks.find((c) => c.id === "soil")?.pass).toBe(false);
    expect(res.nextEligibleDate).toBe("2027-04-01");
    expect(res.verdict).toBe("Wait until Apr 1");
  });

  it("Apr 15 storm: fails forecast check (>100% WHC) and holds until after storm drains", () => {
    const res = evaluateFertilizerDecision({
      dateIso: "2026-04-15",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 0.8,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-04-15", [0, 0.2, 0.9, 0.3, 0, 0, 0], 0.15),
      appliedAnnualNLbPer1000SqFt: 0,
    });

    expect(res.canApplyToday).toBe(false);
    expect(res.checks.find((c) => c.id === "legal")?.pass).toBe(true);
    expect(res.checks.find((c) => c.id === "growing")?.pass).toBe(true);
    expect(res.checks.find((c) => c.id === "forecast")?.pass).toBe(false);
    expect(res.checks.find((c) => c.id === "soil")?.pass).toBe(true);
    expect(res.checks.find((c) => c.id === "nitrogenCap")?.pass).toBe(true);
    expect(res.nextEligibleDate).not.toBeNull();
    expect(res.verdict.startsWith("Hold until Apr")).toBe(true);
  });

  it("May 12 pass: all 5 checks pass -> Apply today", () => {
    const res = evaluateFertilizerDecision({
      dateIso: "2026-05-12",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-05-12", [0, 0, 0.1, 0, 0.1, 0, 0], 0.17),
      appliedAnnualNLbPer1000SqFt: 0.6,
    });

    expect(res.canApplyToday).toBe(true);
    expect(res.checks.every((c) => c.pass)).toBe(true);
    expect(res.verdict).toBe("Apply today");
    expect(res.nextEligibleDate).toBe("2026-05-12");
  });

  it("Sep 8 saturated: fails soil saturation check and holds until soil dries", () => {
    const res = evaluateFertilizerDecision({
      dateIso: "2026-09-08",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 1.15,
      top2InSaturated: true,
      forecastDays: mkForecast("2026-09-08", [0, 0, 0, 0.1, 0, 0, 0], 0.16),
      appliedAnnualNLbPer1000SqFt: 1.2,
    });

    expect(res.canApplyToday).toBe(false);
    expect(res.checks.find((c) => c.id === "soil")?.pass).toBe(false);
    expect(res.checks.find((c) => c.id === "legal")?.pass).toBe(true);
    expect(res.nextEligibleDate).toBe("2026-09-09");
    expect(res.verdict).toBe("Hold until Sep 9");
  });

  it("fails N cap when 1.8 lb/1,000 ft^2 already applied in May", () => {
    const res = evaluateFertilizerDecision({
      dateIso: "2026-05-15",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-05-15", [0, 0, 0, 0, 0, 0, 0], 0.17),
      appliedAnnualNLbPer1000SqFt: 1.8,
    });

    expect(res.canApplyToday).toBe(false);
    expect(res.checks.find((c) => c.id === "nitrogenCap")?.pass).toBe(false);
    expect(res.verdict).toBe("Annual N cap reached");
  });

  it("enforces NJ Nov 15–Mar 1 homeowner blackout and ≥20% slow-release N rule", () => {
    const blackout = evaluateFertilizerDecision({
      dateIso: "2026-11-20",
      stateCode: "NJ",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-11-20", [0, 0, 0, 0, 0, 0, 0], 0.08),
      appliedAnnualNLbPer1000SqFt: 0,
      slowReleasePct: 25,
    });
    expect(blackout.checks.find((c) => c.id === "legal")?.pass).toBe(false);

    const quickRelease = evaluateFertilizerDecision({
      dateIso: "2026-05-12",
      stateCode: "NJ",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-05-12", [0, 0, 0, 0, 0, 0, 0], 0.17),
      appliedAnnualNLbPer1000SqFt: 0,
      slowReleasePct: 0,
    });
    expect(quickRelease.canApplyToday).toBe(false);
    expect(quickRelease.productCompliance.slowReleaseViolation).toBe(true);
    expect(quickRelease.verdict).toBe("Use ≥20% slow-release N");
  });

  it("blocks phosphorus >0% in NY unless soil test confirms need", () => {
    const blocked = evaluateFertilizerDecision({
      dateIso: "2026-05-12",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-05-12", [0, 0, 0, 0, 0, 0, 0], 0.17),
      appliedAnnualNLbPer1000SqFt: 0,
      percentP: 24,
      hasSoilTestPNeed: false,
    });
    expect(blocked.canApplyToday).toBe(false);
    expect(blocked.productCompliance.phosphorusViolation).toBe(true);
    expect(blocked.verdict).toBe("Switch to 0% P product");

    const allowedWithTest = evaluateFertilizerDecision({
      dateIso: "2026-05-12",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-05-12", [0, 0, 0, 0, 0, 0, 0], 0.17),
      appliedAnnualNLbPer1000SqFt: 0,
      percentP: 24,
      hasSoilTestPNeed: true,
    });
    expect(allowedWithTest.canApplyToday).toBe(true);
  });

  it("uses 6 cm soil temperature to detect turf dormancy in cool spring soil", () => {
    const coldSoil = evaluateFertilizerDecision({
      dateIso: "2026-04-05",
      stateCode: "NY",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-04-05", [0, 0, 0, 0, 0, 0, 0], 0.12),
      appliedAnnualNLbPer1000SqFt: 0,
      rolling5dSoilTempF: 44,
    });
    expect(coldSoil.checks.find((c) => c.id === "growing")?.pass).toBe(false);
  });

  it("marks Other US State as pending without inventing blackout dates", () => {
    const res = evaluateFertilizerDecision({
      dateIso: "2026-05-12",
      stateCode: "OT",
      grass: "cool",
      currentStorageInches: 0.5,
      top2InSaturated: false,
      forecastDays: mkForecast("2026-05-12", [0, 0, 0, 0, 0, 0, 0], 0.17),
      appliedAnnualNLbPer1000SqFt: 0,
    });

    expect(res.statePending).toBe(true);
    expect(res.checks.find((c) => c.id === "legal")?.label).toBe("State law*");
    expect(res.checks.find((c) => c.id === "legal")?.pass).toBe(true);
  });

  it("plans dates past the forecast without using today's weather", () => {
    const plan = (dateIso: string) =>
      evaluateFertilizerDecision({
        dateIso,
        isFutureDate: true,
        stateCode: "NY",
        grass: "cool",
        currentStorageInches: 0.66,
        top2InSaturated: false,
        forecastDays: [],
        appliedAnnualNLbPer1000SqFt: 0,
      });

    const may = plan("2027-05-20");
    expect(may.verdict).toBe("Plan for May 20");
    expect(may.checks.find((c) => c.id === "growing")?.pass).toBe(true);
    expect(may.checks.find((c) => c.id === "forecast")?.status).toBe("Later");
    expect(may.checks.find((c) => c.id === "soil")?.status).toBe("Later");

    expect(plan("2027-01-10").verdict).toBe("Wait until Apr 1");
  });
});
