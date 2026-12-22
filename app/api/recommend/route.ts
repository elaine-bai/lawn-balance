import { NextResponse } from "next/server";
import {
  calcContainerNitrogenG,
  calcContainerProductMassG,
  calcContainerWaterMl,
  calcDeficit,
  calcETL,
  calcFertilizerSummary,
  calcRunTimeMin,
  calcVolumeGallons,
} from "@/lib/calc";
import { evaluateFertilizerDecision, formatShortDate } from "@/lib/decision";
import { logRecommendationQuery } from "@/lib/logger";
import { fetchNwsForecast, type NwsForecastSummary } from "@/lib/nws";
import { getPlantSpecies } from "@/lib/plants";
import { DEMO_SCENARIOS, scenarioToForecastDays, type ScenarioId } from "@/lib/scenarios";
import {
  calcIrrigationNeed,
  computeSoilWaterBalance,
  DEFAULT_WHC_INCHES,
  simulateSoilDay,
} from "@/lib/soil";
import { fetchSsurgoWhc, type SsurgoSoilLookup } from "@/lib/ssurgo";
import { getStateRule } from "@/lib/state-rules";
import {
  fetchWeatherByZip,
  fetchWeatherForLocation,
  geocodeZip,
  sumWaterDemand,
} from "@/lib/weather";

export const dynamic = "force-dynamic";

interface RecommendRequestBody {
  mode?: ScenarioId;
  plannedDate?: string; // optional YYYY-MM-DD scheduled application date
  zip?: string;
  lat?: number;
  lon?: number;
  stateCode?: string;
  grass?: string;
  areaSqFt?: number;
  productId?: string;
  percentN?: number;
  percentP?: number;
  slowReleasePct?: number;
  hasSoilTestPNeed?: boolean;
  precipRateInPerHr?: number;
  efficiency?: number;
  appliedAnnualN?: number;
  whcInches?: number;
  containerAreaCm2?: number;
}

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === "number" ? val : parseFloat(String(val ?? ""));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as RecommendRequestBody;

    const mode: ScenarioId =
      body.mode && ["live", "dec", "apr", "may", "sep"].includes(body.mode)
        ? body.mode
        : "live";
    const zip = (body.zip ?? "11743").toString().trim().slice(0, 5) || "11743";
    const plant = getPlantSpecies(body.grass ?? "cool");
    const areaSqFt = clampNum(body.areaSqFt, 5000, 0, 500000);
    const percentN = clampNum(body.percentN, 24, 1, 46);
    const percentP = clampNum(body.percentP, 0, 0, 50);
    const slowReleasePct = clampNum(body.slowReleasePct, 30, 0, 100);
    const hasSoilTestPNeed = Boolean(body.hasSoilTestPNeed);
    const precipRateInPerHr = clampNum(body.precipRateInPerHr, 1.5, 0.1, 10);
    const efficiency = clampNum(body.efficiency, 0.7, 0.1, 1.0);
    const containerAreaCm2 = clampNum(body.containerAreaCm2, 1000, 10, 500000);
    const kl = plant.kl;

    const hasParcelCoords =
      typeof body.lat === "number" &&
      typeof body.lon === "number" &&
      Number.isFinite(body.lat) &&
      Number.isFinite(body.lon);

    // How the date relates to the weather data: today, inside the 7-day forecast, or past it
    let horizon: "today" | "forecast" | "beyond" = "today";
    let dateIso: string;
    let dateLabel: string;
    let locationLabel: string;
    let stateCode = (body.stateCode ?? "NY").toUpperCase();
    let coords = { lat: 40.8682, lon: -73.4257 };
    let weeklyEtoInches: number;
    let weeklyEffectiveRainInches: number;
    let rolling5dSoilTempF: number | undefined;
    let forecastDays: Array<{
      date: string;
      etoInches: number;
      precipInches: number;
      tempMeanF?: number;
      soilTemp6cmF?: number;
    }>;
    let whcInches = clampNum(body.whcInches, DEFAULT_WHC_INCHES, 0.4, 4.0);
    let currentStorageInches: number;
    let projectedStorage72hInches: number;
    let top2InSaturated: boolean;
    let appliedAnnualN: number;
    let turfActiveOverride: boolean | undefined;
    let dataSource: string;
    let warning: string | undefined;
    let ssurgo: SsurgoSoilLookup | null = null;
    let nws: NwsForecastSummary | null = null;

    if (mode === "live") {
      const weather = hasParcelCoords
        ? await fetchWeatherForLocation({
            zip,
            lat: body.lat!,
            lon: body.lon!,
            city: "Mapped parcel",
            stateCode,
            source: "map",
          })
        : await fetchWeatherByZip(zip);

      coords = { lat: weather.location.lat, lon: weather.location.lon };

      const [ssurgoRes, nwsRes] = await Promise.all([
        fetchSsurgoWhc(weather.location.lat, weather.location.lon),
        fetchNwsForecast(weather.location.lat, weather.location.lon),
      ]);
      ssurgo = ssurgoRes;
      nws = nwsRes;
      if (body.whcInches === undefined) {
        whcInches = ssurgoRes.whcInches;
      }

      dateIso = weather.todayDate;
      dateLabel = `Today · ${formatShortDate(weather.todayDate)}`;
      locationLabel = hasParcelCoords
        ? `Mapped parcel (${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)})`
        : `${weather.location.city}, ${weather.location.stateCode} (${weather.location.zip})`;
      // The ZIP decides the state, so weather and law can't disagree
      if (!hasParcelCoords) {
        stateCode = weather.location.stateCode;
      }
      weeklyEtoInches = weather.weeklyEtoInches;
      weeklyEffectiveRainInches = weather.weeklyEffectiveRainInches;
      rolling5dSoilTempF = weather.rolling5dSoilTempF;
      forecastDays = weather.forecastDays;

      const soil = computeSoilWaterBalance({
        pastDays: weather.pastDays,
        forecastDays: weather.forecastDays,
        kl,
        whcInches,
      });
      whcInches = soil.whcInches;
      currentStorageInches = soil.currentStorageInches;
      projectedStorage72hInches = soil.projectedStorage72hInches;
      top2InSaturated = soil.top2InSaturated;

      // Support optional planned/scheduled application date (YYYY-MM-DD)
      const plannedRaw =
        typeof body.plannedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.plannedDate)
          ? body.plannedDate
          : null;
      if (plannedRaw && plannedRaw > weather.todayDate) {
        const idx = weather.forecastDays.findIndex((d) => d.date === plannedRaw);
        dateIso = plannedRaw;
        dateLabel = `Planned · ${formatShortDate(plannedRaw)}`;
        if (idx > 0) {
          horizon = "forecast";
          // Simulate soil bucket forward to the planned forecast day
          let simStor = soil.currentStorageInches;
          let sat = soil.top2InSaturated;
          for (let i = 0; i < idx; i++) {
            const next = simulateSoilDay(simStor, weather.forecastDays[i], kl, whcInches);
            simStor = next.storageInches;
            sat = next.top2InSaturated;
          }
          currentStorageInches = simStor;
          top2InSaturated = sat;
          forecastDays = weather.forecastDays.slice(idx);
          const rain72h = forecastDays.slice(0, 3).reduce((s, d) => s + d.precipInches, 0);
          projectedStorage72hInches = currentStorageInches + rain72h;
          rolling5dSoilTempF = weather.forecastDays[idx]?.soilTemp6cmF ?? rolling5dSoilTempF;
          const demand = sumWaterDemand(forecastDays);
          weeklyEtoInches = demand.etoInches;
          weeklyEffectiveRainInches = demand.effectiveRainInches;
        } else {
          // Beyond the forecast: neutral soil baseline, and drop today's weather entirely
          horizon = "beyond";
          forecastDays = [];
          weeklyEtoInches = 0;
          weeklyEffectiveRainInches = 0;
          nws = null;
          currentStorageInches = Number((whcInches * 0.55).toFixed(2));
          projectedStorage72hInches = currentStorageInches;
          top2InSaturated = false;
          rolling5dSoilTempF = undefined;
        }
      }

      appliedAnnualN = clampNum(body.appliedAnnualN, 0, 0, 10);
      dataSource = weather.source === "open-meteo" ? "Open-Meteo live" : "Fallback weather";
      warning = weather.warning;
    } else {
      const geo = await geocodeZip(zip).catch(() => null);
      if (geo) coords = { lat: geo.lat, lon: geo.lon };
      if (geo && !hasParcelCoords) stateCode = geo.stateCode;
      const sc = DEMO_SCENARIOS[mode];
      dateIso = sc.dateIso;
      dateLabel = sc.label;
      locationLabel = `Sample · ${stateCode}`;
      weeklyEtoInches = sc.weeklyEtoInches;
      weeklyEffectiveRainInches = sc.weeklyEffectiveRainInches;
      forecastDays = scenarioToForecastDays(sc);
      currentStorageInches = sc.currentStorageInches;
      const rain72h = sc.rain7d.slice(0, 3).reduce((a, b) => a + b, 0);
      projectedStorage72hInches = currentStorageInches + rain72h;
      top2InSaturated = sc.top2InSaturated;
      appliedAnnualN =
        body.appliedAnnualN !== undefined
          ? clampNum(body.appliedAnnualN, sc.appliedAnnualN, 0, 10)
          : sc.appliedAnnualN;
      turfActiveOverride = sc.active;
      dataSource = "Sample scenario";
    }

    const stateRule = getStateRule(stateCode);

    const etlInches = calcETL(weeklyEtoInches, kl);
    const deficitInches = calcDeficit(etlInches, weeklyEffectiveRainInches);
    const needInches = calcIrrigationNeed({
      deficitInches,
      storageInches: currentStorageInches,
      whcInches,
      top2InSaturated,
    });
    const volumeGallons = calcVolumeGallons(needInches, areaSqFt);
    const runTimeMin = calcRunTimeMin(needInches, precipRateInPerHr, efficiency);
    const irrigation = {
      kl,
      etoInches: weeklyEtoInches,
      effectiveRainInches: weeklyEffectiveRainInches,
      etlInches,
      deficitInches,
      needInches,
      volumeGallons,
      runTimeMin,
    };

    const fertilizer = calcFertilizerSummary({
      areaSqFt,
      percentN,
      rateLbPer1000SqFt: stateRule.maxRatePerAppLbPer1000SqFt,
    });

    const containerAreaM2 = containerAreaCm2 / 10000;
    const containerNitrogenG = calcContainerNitrogenG(containerAreaM2);
    const container = {
      areaCm2: containerAreaCm2,
      waterMl: calcContainerWaterMl(irrigation.deficitInches, containerAreaCm2),
      nitrogenG: containerNitrogenG,
      productMassG: calcContainerProductMassG(containerNitrogenG, percentN),
    };

    const decision = evaluateFertilizerDecision({
      dateIso,
      isFutureDate: horizon !== "today",
      stateCode,
      grass: plant.id,
      currentStorageInches,
      whcInches,
      top2InSaturated,
      forecastDays,
      appliedAnnualNLbPer1000SqFt: appliedAnnualN,
      turfActiveOverride,
      rolling5dSoilTempF,
      productId: body.productId,
      percentN,
      percentP,
      slowReleasePct,
      hasSoilTestPNeed,
    });

    const soilSummary = {
      whcInches,
      soilName: ssurgo?.soilName ?? "Default loam",
      whcSource: ssurgo?.source ?? "default",
      currentStorageInches,
      projectedStorage72hInches,
      storagePct: Math.round((currentStorageInches / whcInches) * 100),
      projectedPct: Math.round((projectedStorage72hInches / whcInches) * 100),
      top2InSaturated,
      rolling5dSoilTempF,
    };

    const logResult = await logRecommendationQuery({
      inputs: {
        mode,
        zip,
        coords,
        stateCode,
        plantId: plant.id,
        areaSqFt,
        percentN,
        percentP,
        slowReleasePct,
        hasSoilTestPNeed,
        precipRateInPerHr,
        efficiency,
        appliedAnnualN,
      },
      dataPulled: {
        dataSource,
        dateIso,
        locationLabel,
        weeklyEtoInches: Number(weeklyEtoInches.toFixed(3)),
        weeklyEffectiveRainInches: Number(weeklyEffectiveRainInches.toFixed(3)),
        rolling5dSoilTempF,
        whcInches,
      },
      outputs: {
        verdict: decision.verdict,
        canApplyToday: decision.canApplyToday,
        nextEligibleDate: decision.nextEligibleDate,
        runTimeMin: Math.round(irrigation.runTimeMin),
        volumeGallons: Math.round(irrigation.volumeGallons),
        productMassLb: Number(fertilizer.productMassLb.toFixed(2)),
      },
    });

    return NextResponse.json({
      mode,
      horizon,
      dateIso,
      dateLabel,
      month: new Date(`${dateIso}T12:00:00Z`).getUTCMonth() + 1,
      locationLabel,
      coords,
      dataSource,
      warning,
      plant,
      stateRule,
      soil: soilSummary,
      irrigation,
      fertilizer,
      container,
      decision,
      nws,
      forecastDays,
      rainTotalInches: forecastDays.reduce((s, d) => s + d.precipInches, 0),
      logged: logResult,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to compute recommendation.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
