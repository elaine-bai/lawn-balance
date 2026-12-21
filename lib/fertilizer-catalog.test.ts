import { describe, expect, it } from "vitest";
import {
  checkProductCompliance,
  computeNitrogenLeachingIndex,
  getFertilizerProduct,
} from "./fertilizer-catalog";
import { getStateRule } from "./state-rules";

describe("lib/fertilizer-catalog — nitrogen chemistry & compliance", () => {
  it("scores high-nitrate calcium nitrate as high leaching risk and organic slow-release as low", () => {
    const calNit = getFertilizerProduct("calcium-nitrate-15-0-0");
    const espoma = getFertilizerProduct("espoma-organic-9-0-0");

    const calScore = computeNitrogenLeachingIndex(calNit);
    const orgScore = computeNitrogenLeachingIndex(espoma);

    expect(calScore.leachingRisk).toBe("high");
    expect(calScore.leachingScore).toBeGreaterThan(85);
    expect(orgScore.leachingRisk).toBe("low");
    expect(orgScore.leachingScore).toBeLessThan(35);
  });

  it("flags Milorganite 6-4-0 for phosphorus in NY unless soil test confirms need", () => {
    const ny = getStateRule("NY");
    const blocked = checkProductCompliance({
      stateRule: ny,
      productId: "milorganite-6-4-0",
      percentN: 6,
      percentP: 4,
      slowReleasePct: 85,
      hasSoilTestPNeed: false,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.phosphorusViolation).toBe(true);
    expect(blocked.leachingRisk).toBe("low");

    const allowed = checkProductCompliance({
      stateRule: ny,
      productId: "milorganite-6-4-0",
      percentN: 6,
      percentP: 4,
      slowReleasePct: 85,
      hasSoilTestPNeed: true,
    });
    expect(allowed.ok).toBe(true);
  });
});
