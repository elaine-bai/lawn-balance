import rawFertilizers from "@/data/fertilizers.json";
import type { StateRule } from "./state-rules";

export type FertilizerIconKind =
  | "bag-green"
  | "organic-leaf"
  | "liquid-bottle"
  | "bag-warning"
  | "bag-urea"
  | "custom-sliders";

export interface FertilizerProduct {
  id: string;
  name: string;
  shortName: string;
  brand: string;
  npk: string;
  percentN: number;
  percentP: number;
  percentK: number;
  nitrateN: number;
  ammoniacalN: number;
  ureaN: number;
  waterInsolubleN: number;
  slowReleasePct: number;
  form: "synthetic" | "organic" | "liquid";
  icon: FertilizerIconKind;
  notes: string;
}

export interface NitrogenChemistryBreakdown {
  nitratePctOfN: number;
  ammoniacalPctOfN: number;
  ureaPctOfN: number;
  slowReleasePctOfN: number;
  leachingScore: number; // 0 (lowest) .. 100 (highest)
  leachingRisk: "low" | "moderate" | "high";
}

export interface ProductCompliance {
  ok: boolean;
  phosphorusViolation: boolean;
  slowReleaseViolation: boolean;
  leachingRisk: "low" | "moderate" | "high";
  leachingScore: number;
  chemistry?: NitrogenChemistryBreakdown;
  warnings: string[];
}

const PRODUCTS = rawFertilizers as FertilizerProduct[];

export function listFertilizerProducts(): FertilizerProduct[] {
  return PRODUCTS;
}

export function getFertilizerProduct(id: string): FertilizerProduct {
  return PRODUCTS.find((p) => p.id === id) ?? PRODUCTS[0];
}

/**
 * Computes a soil-mobility weighted nitrogen leaching score (0-100) from N chemical forms:
 * - Nitrate N (NO3-): 1.00 (repelled by clay, leaches immediately with drainage)
 * - Urea N: 0.65 (hydrolyzes rapidly to ammonium -> nitrate)
 * - Ammoniacal N (NH4+): 0.40 (binds to soil CEC temporarily before nitrification)
 * - Water-insoluble / slow-release N (WIN): 0.15 (gradual microbial/osmotic release)
 */
export function computeNitrogenLeachingIndex(params: {
  percentN: number;
  nitrateN?: number;
  ammoniacalN?: number;
  ureaN?: number;
  waterInsolubleN?: number;
  slowReleasePct?: number;
}): NitrogenChemistryBreakdown {
  const totalN = Math.max(0.1, params.percentN);
  const hasExplicitForms =
    params.nitrateN !== undefined ||
    params.ammoniacalN !== undefined ||
    params.ureaN !== undefined ||
    params.waterInsolubleN !== undefined;

  let nitrate = Math.max(0, params.nitrateN ?? 0);
  let ammoniacal = Math.max(0, params.ammoniacalN ?? 0);
  let urea = Math.max(0, params.ureaN ?? 0);
  let win = Math.max(0, params.waterInsolubleN ?? 0);

  if (!hasExplicitForms) {
    const srFrac = Math.max(0, Math.min(1, (params.slowReleasePct ?? 30) / 100));
    win = totalN * srFrac;
    urea = totalN * (1 - srFrac);
  }

  const formSum = nitrate + ammoniacal + urea + win || totalN;
  const fNitrate = nitrate / formSum;
  const fAmmoniacal = ammoniacal / formSum;
  const fUrea = urea / formSum;
  const fWin = win / formSum;

  const weighted = fNitrate * 1.0 + fUrea * 0.65 + fAmmoniacal * 0.4 + fWin * 0.15;
  const leachingScore = Math.round(Math.max(0, Math.min(100, weighted * 100)));

  const leachingRisk: "low" | "moderate" | "high" =
    leachingScore <= 38 ? "low" : leachingScore <= 58 ? "moderate" : "high";

  return {
    nitratePctOfN: Math.round(fNitrate * 100),
    ammoniacalPctOfN: Math.round(fAmmoniacal * 100),
    ureaPctOfN: Math.round(fUrea * 100),
    slowReleasePctOfN: Math.round(fWin * 100),
    leachingScore,
    leachingRisk,
  };
}

/**
 * Checks fertilizer label chemistry (%P, slow-release %N, and N chemical forms)
 * against state law and classifies nitrogen leaching risk.
 */
export function checkProductCompliance(params: {
  stateRule: StateRule;
  percentN?: number;
  percentP: number;
  slowReleasePct: number;
  hasSoilTestPNeed: boolean;
  productId?: string;
}): ProductCompliance {
  const warnings: string[] = [];

  const phosphorusViolation =
    params.percentP > 0 &&
    params.stateRule.zeroPhosphorusDefault &&
    !params.hasSoilTestPNeed;

  if (phosphorusViolation) {
    warnings.push(
      `${params.stateRule.name} restricts phosphorus (${params.percentP}% P) on established lawns without a qualifying soil test.`
    );
  }

  const slowReleaseViolation =
    params.stateRule.status === "active" &&
    params.stateRule.minSlowReleasePct > 0 &&
    params.slowReleasePct < params.stateRule.minSlowReleasePct;

  if (slowReleaseViolation) {
    warnings.push(
      `${params.stateRule.name} requires at least ${params.stateRule.minSlowReleasePct}% slow-release N (product has ${params.slowReleasePct}%).`
    );
  }

  const prod =
    params.productId && params.productId !== "custom"
      ? PRODUCTS.find((p) => p.id === params.productId)
      : undefined;

  const chemistry = prod
    ? computeNitrogenLeachingIndex({
        percentN: prod.percentN,
        nitrateN: prod.nitrateN,
        ammoniacalN: prod.ammoniacalN,
        ureaN: prod.ureaN,
        waterInsolubleN: prod.waterInsolubleN,
      })
    : computeNitrogenLeachingIndex({
        percentN: params.percentN ?? 24,
        slowReleasePct: params.slowReleasePct,
      });

  if (chemistry.leachingRisk === "high") {
    warnings.push(
      chemistry.nitratePctOfN >= 50
        ? `High nitrate N (${chemistry.nitratePctOfN}% NO3-): leaches rapidly through soil water.`
        : "Mostly quick-release soluble N: higher nitrate leaching risk if heavy rain occurs."
    );
  }

  return {
    ok: !phosphorusViolation && !slowReleaseViolation,
    phosphorusViolation,
    slowReleaseViolation,
    leachingRisk: chemistry.leachingRisk,
    leachingScore: chemistry.leachingScore,
    chemistry,
    warnings,
  };
}
