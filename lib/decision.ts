import { DEFAULT_N_RATE_LB_PER_1000_SQFT, GRASS_SPECS, type GrassType } from "./calc";
import { checkProductCompliance, type ProductCompliance } from "./fertilizer-catalog";
import { getPlantSpecies } from "./plants";
import { DEFAULT_WHC_INCHES, simulateSoilDay } from "./soil";
import { getStateRule, isAdvisedStopMonth, isWithinLegalWindow } from "./state-rules";
import type { DailyWeather } from "./weather";

export type CheckId = "legal" | "growing" | "forecast" | "soil" | "nitrogenCap";

export interface DecisionCheck {
  id: CheckId;
  label: string;
  pass: boolean;
  status: "OK" | "Hold" | "Later"; // Later = date is past the weather forecast
  detail: string;
}

export interface DecisionResult {
  canApplyToday: boolean;
  verdict: string;
  nextEligibleDate: string | null;
  nextEligibleLabel: string | null;
  advisedStop: boolean;
  statePending: boolean;
  checks: DecisionCheck[];
  appliedAnnualN: number;
  annualCapN: number;
  ratePerAppN: number;
  productCompliance: ProductCompliance;
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function isTurfActive(
  date: Date,
  grass: GrassType | string,
  tempMeanF?: number,
  soilTemp6cmF?: number
): boolean {
  const month = date.getUTCMonth() + 1;
  const plant = getPlantSpecies(grass);
  const activeMonths =
    grass in GRASS_SPECS
      ? GRASS_SPECS[grass as GrassType].activeMonths
      : plant.activeMonths;

  if (!activeMonths.includes(month)) {
    return false;
  }

  // Prefer 6 cm soil temperature when available (more accurate than air temp)
  if (soilTemp6cmF !== undefined && Number.isFinite(soilTemp6cmF)) {
    return soilTemp6cmF >= plant.minSoilTempF;
  }

  if (tempMeanF !== undefined && Number.isFinite(tempMeanF)) {
    const minTemp = plant.seasonType === "warm" ? 60 : 45;
    if (tempMeanF < minTemp) return false;
  }

  return true;
}

export interface EvaluateDecisionInput {
  dateIso: string; // YYYY-MM-DD
  isFutureDate?: boolean; // dateIso is a planned date rather than today
  stateCode: string;
  grass: GrassType | string;
  currentStorageInches: number;
  whcInches?: number;
  top2InSaturated: boolean;
  forecastDays: DailyWeather[]; // index 0 = dateIso; empty when dateIso is past the forecast
  appliedAnnualNLbPer1000SqFt: number;
  turfActiveOverride?: boolean;
  rolling5dSoilTempF?: number;
  productId?: string;
  percentN?: number;
  percentP?: number;
  slowReleasePct?: number;
  hasSoilTestPNeed?: boolean;
  maxScanDays?: number;
}

export function evaluateFertilizerDecision(input: EvaluateDecisionInput): DecisionResult {
  const whcInches = input.whcInches ?? DEFAULT_WHC_INCHES;
  const maxScanDays = input.maxScanDays ?? 120;
  const rule = getStateRule(input.stateCode);
  const startDate = new Date(`${input.dateIso}T12:00:00Z`);
  const plant = getPlantSpecies(input.grass);
  const kl = plant.kl;

  const ratePerAppN = rule.maxRatePerAppLbPer1000SqFt ?? DEFAULT_N_RATE_LB_PER_1000_SQFT;
  const annualCapN = rule.annualCapLbPer1000SqFt;
  const appliedAnnualN = Math.max(0, input.appliedAnnualNLbPer1000SqFt);

  const todayWeather = input.forecastDays[0];
  const forecast72hRain = input.forecastDays
    .slice(0, 3)
    .reduce((sum, d) => sum + Math.max(0, d.precipInches), 0);
  const projected72h = input.currentStorageInches + forecast72hRain;

  const productCompliance = checkProductCompliance({
    stateRule: rule,
    productId: input.productId,
    percentN: input.percentN,
    percentP: input.percentP ?? 0,
    slowReleasePct: input.slowReleasePct ?? 30,
    hasSoilTestPNeed: input.hasSoilTestPNeed ?? false,
  });

  const dateLegalPass = isWithinLegalWindow(input.stateCode, startDate);
  const legalPass = dateLegalPass && productCompliance.ok;

  const soilTemp = input.rolling5dSoilTempF ?? todayWeather?.soilTemp6cmF;
  const growingPass =
    input.turfActiveOverride !== undefined
      ? input.turfActiveOverride
      : isTurfActive(startDate, input.grass, todayWeather?.tempMeanF, soilTemp);
  // With no weather for the date, soil and rain can't be judged yet
  const beyondForecast = input.forecastDays.length === 0;
  const forecastPass = beyondForecast || projected72h <= whcInches + 1e-6;
  const forecastPartial = forecastPass && input.forecastDays.length < 3;
  const soilPass = beyondForecast || !input.top2InSaturated;
  const nCapPass = appliedAnnualN + ratePerAppN <= annualCapN + 1e-4;

  let legalDetail: string;
  if (rule.status !== "active") {
    legalDetail = `${rule.name} rules are pending verification.`;
  } else if (!dateLegalPass) {
    legalDetail = `${rule.name} winter blackout window is active (${rule.citation}).`;
  } else if (!productCompliance.ok) {
    legalDetail = productCompliance.warnings[0] ?? `${rule.name} product restriction failed.`;
  } else {
    legalDetail = `${rule.name} legal window and product chemistry pass.`;
  }

  const growingDetail = growingPass
    ? soilTemp !== undefined
      ? `Turf is active (5-day 6 cm soil temp ${soilTemp.toFixed(0)}°F ≥ ${plant.minSoilTempF}°F).`
      : "Turf is actively growing and able to take up nitrogen."
    : soilTemp !== undefined
      ? `Soil too cool for uptake (6 cm soil temp ${soilTemp.toFixed(0)}°F < ${plant.minSoilTempF}°F).`
      : "Turf is dormant; unabsorbed nitrogen is at risk of leaching.";

  const checks: DecisionCheck[] = [
    {
      id: "legal",
      label: rule.status === "active" ? "State law" : "State law*",
      pass: legalPass,
      status: legalPass ? "OK" : "Hold",
      detail: legalDetail,
    },
    {
      id: "growing",
      label: "Growing",
      pass: growingPass,
      status: growingPass ? "OK" : "Hold",
      detail: growingDetail,
    },
    {
      id: "forecast",
      label: "Forecast",
      pass: forecastPass,
      status: forecastPartial ? "Later" : forecastPass ? "OK" : "Hold",
      detail: forecastPartial
        ? "Too far ahead for a full 72h rain forecast. Check again closer to the date."
        : forecastPass
        ? `72h projected root-zone water (${Math.round((projected72h / whcInches) * 100)}%) stays within WHC.`
        : `72h rain pushes root zone to ${Math.round((projected72h / whcInches) * 100)}% of WHC (>100% causes drainage).`,
    },
    {
      id: "soil",
      label: "Soil",
      pass: soilPass,
      status: beyondForecast ? "Later" : soilPass ? "OK" : "Hold",
      detail: beyondForecast
        ? "Too far ahead to know soil moisture. Check again closer to the date."
        : soilPass
        ? "Top 2 inches are not saturated."
        : "Top 2 inches are saturated from recent water input.",
    },
    {
      id: "nitrogenCap",
      label: "N cap",
      pass: nCapPass,
      status: nCapPass ? "OK" : "Hold",
      detail: nCapPass
        ? `${(appliedAnnualN + ratePerAppN).toFixed(1)} of ${annualCapN.toFixed(1)} lb N/1,000 ft² after this feeding.`
        : `Would exceed ${annualCapN.toFixed(1)} lb N/1,000 ft² annual ceiling.`,
    },
  ];

  const canApplyToday = checks.every((c) => c.pass);
  const advisedStop = isAdvisedStopMonth(input.stateCode, startDate);

  if (canApplyToday) {
    return {
      canApplyToday: true,
      verdict: !input.isFutureDate
        ? "Apply today"
        : checks.some((c) => c.status === "Later")
          ? `Plan for ${formatShortDate(input.dateIso)}`
          : `Apply ${formatShortDate(input.dateIso)}`,
      nextEligibleDate: input.dateIso,
      nextEligibleLabel: formatShortDate(input.dateIso),
      advisedStop,
      statePending: rule.status !== "active",
      checks,
      appliedAnnualN,
      annualCapN,
      ratePerAppN,
      productCompliance,
    };
  }

  // If the fertilizer product itself violates state law (e.g. >0% P without soil test, or <20% slow-release in NJ),
  // waiting for another date will not fix it.
  if (!productCompliance.ok) {
    return {
      canApplyToday: false,
      verdict: productCompliance.phosphorusViolation
        ? "Switch to 0% P product"
        : "Use ≥20% slow-release N",
      nextEligibleDate: null,
      nextEligibleLabel: null,
      advisedStop,
      statePending: rule.status !== "active",
      checks,
      appliedAnnualN,
      annualCapN,
      ratePerAppN,
      productCompliance,
    };
  }

  // Scan up to maxScanDays ahead to find the next date where all 5 checks pass
  let simStorage = input.currentStorageInches;
  let nextEligibleDate: string | null = null;

  for (let offset = 1; offset <= maxScanDays; offset++) {
    if (offset - 1 < input.forecastDays.length) {
      const prevDay = input.forecastDays[offset - 1];
      const nextSoil = simulateSoilDay(simStorage, prevDay, kl, whcInches);
      simStorage = nextSoil.storageInches;
    } else {
      simStorage = Math.max(whcInches * 0.5, simStorage - 0.12 * kl);
    }

    const candidateDate = new Date(startDate);
    candidateDate.setUTCDate(candidateDate.getUTCDate() + offset);
    const candidateIso = candidateDate.toISOString().slice(0, 10);

    if (!isWithinLegalWindow(input.stateCode, candidateDate)) continue;

    const candWeather = input.forecastDays[offset];
    if (
      !isTurfActive(
        candidateDate,
        input.grass,
        candWeather?.tempMeanF,
        candWeather?.soilTemp6cmF
      )
    ) {
      continue;
    }

    const candAppliedN =
      candidateDate.getUTCFullYear() > startDate.getUTCFullYear() ? 0 : appliedAnnualN;
    if (candAppliedN + ratePerAppN > annualCapN + 1e-4) continue;

    const cand72hRain =
      offset < input.forecastDays.length
        ? input.forecastDays
            .slice(offset, offset + 3)
            .reduce((sum, d) => sum + Math.max(0, d.precipInches), 0)
        : 0;
    const candProjected = simStorage + cand72hRain;
    if (candProjected > whcInches + 1e-6) continue;

    const prevRain =
      offset - 1 < input.forecastDays.length
        ? input.forecastDays[offset - 1]?.precipInches ?? 0
        : 0;
    const candSaturated =
      simStorage >= whcInches * 0.9 || (prevRain >= 0.5 && simStorage >= whcInches * 0.8);
    if (candSaturated) continue;

    nextEligibleDate = candidateIso;
    break;
  }

  const nextEligibleLabel = nextEligibleDate ? formatShortDate(nextEligibleDate) : null;

  let verdict: string;
  if (!nCapPass && !nextEligibleLabel) {
    verdict = "Annual N cap reached";
  } else if (!dateLegalPass && nextEligibleLabel) {
    verdict = `Wait until ${nextEligibleLabel}`;
  } else if (nextEligibleLabel) {
    verdict = `Hold until ${nextEligibleLabel}`;
  } else {
    verdict = "Hold application";
  }

  return {
    canApplyToday: false,
    verdict,
    nextEligibleDate,
    nextEligibleLabel,
    advisedStop,
    statePending: rule.status !== "active",
    checks,
    appliedAnnualN,
    annualCapN,
    ratePerAppN,
    productCompliance,
  };
}
