export type GrassType = "cool" | "fescue" | "warm";

export interface GrassSpec {
  id: GrassType;
  label: string;
  kl: number;
  /** Months (1-12) when turf is typically actively growing in Northeast US */
  activeMonths: number[];
}

/**
 * EPA WaterSense hydrozone landscape coefficients (KL) and active growing windows.
 */
export const GRASS_SPECS: Record<GrassType, GrassSpec> = {
  cool: {
    id: "cool",
    label: "Cool-season · KL 0.8",
    kl: 0.8,
    activeMonths: [4, 5, 6, 7, 8, 9, 10, 11],
  },
  fescue: {
    id: "fescue",
    label: "Fescue, low-input · KL 0.5",
    kl: 0.5,
    activeMonths: [4, 5, 6, 7, 8, 9, 10, 11],
  },
  warm: {
    id: "warm",
    label: "Warm-season · KL 0.6",
    kl: 0.6,
    activeMonths: [5, 6, 7, 8, 9],
  },
};

export const GALLONS_PER_INCH_SQFT = 0.623;
export const CM_PER_INCH = 2.54;
export const DEFAULT_N_RATE_LB_PER_1000_SQFT = 0.6;
export const CONTAINER_N_RATE_G_PER_SQM = 2.93;

export function getLandscapeCoefficient(grass: GrassType): number {
  return GRASS_SPECS[grass].kl;
}

/**
 * Water the planting requires: ETL = ETo * KL (inches).
 * Allen et al., 1998.
 */
export function calcETL(etoInches: number, kl: number): number {
  if (etoInches <= 0 || kl <= 0) return 0;
  return etoInches * kl;
}

/**
 * Irrigation deficit after effective rainfall (Pe): D = max(0, ETL - Pe) (inches).
 * Allen et al., 1998.
 */
export function calcDeficit(etlInches: number, effectiveRainInches: number): number {
  return Math.max(0, etlInches - Math.max(0, effectiveRainInches));
}

/**
 * Gallons of water over mapped area A (ft^2): V = D * A * 0.623.
 * Thompson & Taylor, 2008 (1 inch over 1 ft^2 = 0.623 gal).
 */
export function calcVolumeGallons(deficitInches: number, areaSqFt: number): number {
  if (deficitInches <= 0 || areaSqFt <= 0) return 0;
  return deficitInches * areaSqFt * GALLONS_PER_INCH_SQFT;
}

/**
 * Sprinkler run time (minutes): T = 60 * D / (PR * IE).
 * PR = precipitation rate (in/h), IE = irrigation efficiency (0..1).
 * Allen et al., 1998; Davis & Dukes, 2010.
 */
export function calcRunTimeMin(
  deficitInches: number,
  precipRateInPerHr: number,
  efficiency: number
): number {
  if (deficitInches <= 0) return 0;
  if (precipRateInPerHr <= 0 || efficiency <= 0) {
    throw new Error("Precipitation rate and irrigation efficiency must be positive.");
  }
  return (60 * deficitInches) / (precipRateInPerHr * efficiency);
}

/**
 * Container water to add (mL): D (inches) * 2.54 * Ac (cm^2).
 * Thompson & Taylor, 2008.
 */
export function calcContainerWaterMl(deficitInches: number, containerAreaCm2: number): number {
  if (deficitInches <= 0 || containerAreaCm2 <= 0) return 0;
  return deficitInches * CM_PER_INCH * containerAreaCm2;
}

/**
 * Nitrogen allowed per application (lb): N = (A / 1,000) * R.
 * Default R = 0.6 lb N per 1,000 ft^2 (NYSDEC, 2019).
 */
export function calcNitrogenLb(
  areaSqFt: number,
  rateLbPer1000SqFt: number = DEFAULT_N_RATE_LB_PER_1000_SQFT
): number {
  if (areaSqFt <= 0 || rateLbPer1000SqFt <= 0) return 0;
  return (areaSqFt / 1000) * rateLbPer1000SqFt;
}

/**
 * Fertilizer product mass (lb) from label nitrogen percentage (%N):
 * M = N / (%N / 100). Pettinelli, 2015.
 */
export function calcProductMassLb(nitrogenLb: number, percentN: number): number {
  if (nitrogenLb <= 0) return 0;
  if (percentN <= 0 || percentN > 100) {
    throw new Error("Percent nitrogen (%N) must be between 0 (exclusive) and 100.");
  }
  return nitrogenLb / (percentN / 100);
}

/**
 * Container nitrogen allowed (g): Nc = 2.93 g/m^2 * Ac (m^2).
 * Equivalent to 0.6 lb N per 1,000 ft^2 in metric units (Thompson & Taylor, 2008).
 */
export function calcContainerNitrogenG(
  containerAreaM2: number,
  rateGPerM2: number = CONTAINER_N_RATE_G_PER_SQM
): number {
  if (containerAreaM2 <= 0 || rateGPerM2 <= 0) return 0;
  return rateGPerM2 * containerAreaM2;
}

/**
 * Container fertilizer product mass (g) from label %N: Mc = Nc / (%N / 100).
 */
export function calcContainerProductMassG(nitrogenG: number, percentN: number): number {
  if (nitrogenG <= 0) return 0;
  if (percentN <= 0 || percentN > 100) {
    throw new Error("Percent nitrogen (%N) must be between 0 (exclusive) and 100.");
  }
  return nitrogenG / (percentN / 100);
}

export interface IrrigationSummary {
  kl: number;
  etlInches: number;
  deficitInches: number;
  volumeGallons: number;
  runTimeMin: number;
}

export function calcIrrigationSummary(params: {
  etoInches: number;
  effectiveRainInches: number;
  grass: GrassType;
  areaSqFt: number;
  precipRateInPerHr: number;
  efficiency: number;
}): IrrigationSummary {
  const kl = getLandscapeCoefficient(params.grass);
  const etlInches = calcETL(params.etoInches, kl);
  const deficitInches = calcDeficit(etlInches, params.effectiveRainInches);
  const volumeGallons = calcVolumeGallons(deficitInches, params.areaSqFt);
  const runTimeMin = calcRunTimeMin(deficitInches, params.precipRateInPerHr, params.efficiency);
  return { kl, etlInches, deficitInches, volumeGallons, runTimeMin };
}

export interface FertilizerSummary {
  rateLbPer1000SqFt: number;
  nitrogenLb: number;
  productMassLb: number;
}

export function calcFertilizerSummary(params: {
  areaSqFt: number;
  percentN: number;
  rateLbPer1000SqFt?: number;
}): FertilizerSummary {
  const rate = params.rateLbPer1000SqFt ?? DEFAULT_N_RATE_LB_PER_1000_SQFT;
  const nitrogenLb = calcNitrogenLb(params.areaSqFt, rate);
  const productMassLb = calcProductMassLb(nitrogenLb, params.percentN);
  return { rateLbPer1000SqFt: rate, nitrogenLb, productMassLb };
}

/**
 * Yearly nitrogen budget as whole feedings. Allowed rounds down and used rounds
 * up, so a partial feeding never makes the remaining budget look larger.
 */
export function calcFeedingCounts(
  appliedN: number,
  annualCapN: number,
  ratePerAppN: number
): { used: number; allowed: number; over: boolean } {
  if (ratePerAppN <= 0) return { used: 0, allowed: 0, over: false };
  const eps = 1e-4;
  const allowed = Math.floor(annualCapN / ratePerAppN + eps);
  const used = Math.min(allowed, Math.max(0, Math.ceil(appliedN / ratePerAppN - eps)));
  return { used, allowed, over: appliedN > annualCapN + eps };
}
