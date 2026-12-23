"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FeedingLog, { type LoggedApplication } from "./FeedingLog";
import FertilizerPicker from "./FertilizerPicker";
import GrassPicker from "./GrassPicker";
import { calcFeedingCounts } from "@/lib/calc";
import { formatShortDate, type CheckId, type DecisionResult } from "@/lib/decision";
import type { FertilizerProduct } from "@/lib/fertilizer-catalog";
import { calcPolygonCentroid, type LatLon } from "@/lib/geometry";
import type { YardShapeChange } from "./LawnMapCard";
import type { PlantSpecies } from "@/lib/plants";
import type { ScenarioId } from "@/lib/scenarios";
import { getStateRule, listStateRules, type StateRule } from "@/lib/state-rules";

const LawnMapCard = dynamic(() => import("./LawnMapCard"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[460px] items-center justify-center rounded-3xl bg-white text-sm text-[#4A5F66]">
      Loading map…
    </div>
  ),
});

interface RecommendResponse {
  mode: ScenarioId;
  horizon: "today" | "forecast" | "beyond";
  dateIso: string;
  dateLabel: string;
  month: number;
  locationLabel: string;
  coords: LatLon;
  dataSource: string;
  warning?: string;
  plant: PlantSpecies;
  stateRule: StateRule;
  soil: {
    whcInches: number;
    soilName: string;
    whcSource: "ssurgo" | "default";
    currentStorageInches: number;
    projectedStorage72hInches: number;
    storagePct: number;
    projectedPct: number;
    top2InSaturated: boolean;
    rolling5dSoilTempF?: number;
  };
  irrigation: {
    kl: number;
    etoInches: number;
    effectiveRainInches: number;
    etlInches: number;
    deficitInches: number;
    needInches: number;
    volumeGallons: number;
    runTimeMin: number;
  };
  fertilizer: {
    rateLbPer1000SqFt: number;
    nitrogenLb: number;
    productMassLb: number;
  };
  container: {
    areaCm2: number;
    waterMl: number;
    nitrogenG: number;
    productMassG: number;
  };
  decision: DecisionResult;
  nws?: {
    office: string;
    periodName: string;
    shortForecast: string;
    precipChancePct: number | null;
    temperatureF: number | null;
  } | null;
  forecastDays: Array<{ date: string; etoInches: number; precipInches: number }>;
  rainTotalInches: number;
  logged: {
    id: string;
    timestamp: string;
    backend: string;
  };
  error?: string;
}

const CHECK_ICONS: Record<CheckId, string> = {
  legal: "M12 4v16M6 20h12M5 7h14M5 7l-2.5 6h5zM19 7l-2.5 6h5z",
  growing: "M5 20c0-8 5-14 14-15-1 9-7 14-15 14M5 20l7-7",
  forecast:
    "M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11.5 3.3 3.3 0 0 0 7 18zM9 21l1-2M14 21l1-2",
  soil: "M12 2c2 2.4 3 3.6 3 4.6a3 3 0 0 1-6 0c0-1 1-2.2 3-4.6zM3 13h18M3 17h18M3 21h18",
  nitrogenCap: "M8 18V6l8 12V6",
};

const MONTH_LETTERS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

const MODE_BUTTONS: Array<{ id: Exclude<ScenarioId, "live">; label: string }> = [
  { id: "dec", label: "Dec 20" },
  { id: "apr", label: "Apr 15" },
  { id: "may", label: "May 12" },
  { id: "sep", label: "Sep 8" },
];

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const SUPPORTED_STATE_CODES = new Set(listStateRules().map((r) => r.code));

/** Unlisted or unknown states become "OT" (rules pending), never another state's law. */
function toRuleCode(stateCode?: string): string {
  return stateCode && SUPPORTED_STATE_CODES.has(stateCode) ? stateCode : "OT";
}

function isFar(a: LatLon, b: LatLon): boolean {
  return Math.abs(a.lat - b.lat) > 0.01 || Math.abs(a.lon - b.lon) > 0.01;
}

async function reverseGeocode(coords: LatLon): Promise<{ zip?: string; stateCode?: string }> {
  try {
    const res = await fetch(
      `/api/geocode?reverse=1&lat=${coords.lat.toFixed(6)}&lon=${coords.lon.toFixed(6)}`
    );
    if (!res.ok) return {};
    const json = (await res.json()) as { location?: { zip?: string; stateCode?: string } };
    return { zip: json.location?.zip, stateCode: json.location?.stateCode };
  } catch {
    return {};
  }
}

interface LawnZone {
  id: string;
  name: string;
  grass: string;
  areaSqFt: string;
  precipRate: string;
  efficiency: string;
  parcelCoords: LatLon | null;
  points: LatLon[];
  isEstimate: boolean;
}

const DEFAULT_ZONES: LawnZone[] = [
  {
    id: "zone-front",
    name: "Front Yard",
    grass: "cool",
    areaSqFt: "5000",
    precipRate: "1.5",
    efficiency: "0.7",
    parcelCoords: null,
    points: [],
    isEstimate: true,
  },
];

const ZONES_STORAGE_KEY = "lawnbalance.zones.v1";
const LOC_STORAGE_KEY = "lawnbalance.location.v1";

const APPS_STORAGE_KEY = "lawnbalance.applications.v1";

function formatStamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function LawnBalanceApp() {
  const [todayIso] = useState<string>(() => getLocalTodayIso());
  const [mode, setMode] = useState<ScenarioId>("live");
  const [plannedDate, setPlannedDate] = useState<string>(() => getLocalTodayIso());
  const [unitMode, setUnitMode] = useState<"lawn" | "container">("lawn");
  const [zip, setZip] = useState("11743");
  const [zipDraft, setZipDraft] = useState<string | null>(null);
  const [zones, setZones] = useState<LawnZone[]>(DEFAULT_ZONES);
  const [activeZoneId, setActiveZoneId] = useState<string>(DEFAULT_ZONES[0].id);
  const [locationCoords, setLocationCoords] = useState<LatLon | null>(null);

  const activeZone = zones.find((z) => z.id === activeZoneId) ?? zones[0];
  const { grass, areaSqFt, precipRate, efficiency } = activeZone;
  const parcelCoords = activeZone.parcelCoords ?? locationCoords;

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedCheckId, setSelectedCheckId] = useState<CheckId | null>(null);
  const [showWaterDetail, setShowWaterDetail] = useState(false);

  const [containerCm2, setContainerCm2] = useState("1000");

  const [productId, setProductId] = useState("lesco-24-0-11");
  const [percentN, setPercentN] = useState("24");
  const [percentP, setPercentP] = useState("0");
  const [slowReleasePct, setSlowReleasePct] = useState("50");
  const [hasSoilTestPNeed, setHasSoilTestPNeed] = useState(false);

  const [stateCode, setStateCode] = useState("NY");
  const [applications, setApplications] = useState<LoggedApplication[]>([]);

  const saveSavedLocation = (next: { zip: string; stateCode: string; coords?: LatLon | null }) => {
    try {
      window.localStorage.setItem(LOC_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const requestCurrentLocation = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const found = await reverseGeocode(coords);
        const nextState = toRuleCode(found.stateCode);
        setLocationCoords(coords);
        setStateCode(nextState);
        if (found.zip) setZip(found.zip);
        if (found.zip) saveSavedLocation({ zip: found.zip, stateCode: nextState, coords });
      },
      () => {
        // Denied or unavailable: the address search and ZIP still work
      },
      { enableHighAccuracy: false, timeout: 7000 }
    );
  }, []);

  // Load saved localStorage data, or prompt for browser current location on first visit
  useEffect(() => {
    let hasSavedLoc = false;
    try {
      const raw = window.localStorage.getItem(APPS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LoggedApplication[];
        if (Array.isArray(parsed)) setApplications(parsed);
      }
      const rawZones = window.localStorage.getItem(ZONES_STORAGE_KEY);
      if (rawZones) {
        const parsedZones = JSON.parse(rawZones) as Array<Partial<LawnZone>>;
        if (Array.isArray(parsedZones) && parsedZones.length > 0) {
          // Fill in fields that older saved yards don't have
          const loaded = parsedZones.map((z) => ({ ...DEFAULT_ZONES[0], ...z }));
          setZones(loaded);
          setActiveZoneId(loaded[0].id);
        }
      }
      const rawLoc = window.localStorage.getItem(LOC_STORAGE_KEY);
      if (rawLoc) {
        const parsedLoc = JSON.parse(rawLoc) as {
          zip?: string;
          stateCode?: string;
          coords?: LatLon | null;
        };
        if (parsedLoc.zip) {
          setZip(parsedLoc.zip);
          hasSavedLoc = true;
        }
        if (parsedLoc.stateCode && SUPPORTED_STATE_CODES.has(parsedLoc.stateCode)) {
          setStateCode(parsedLoc.stateCode);
        }
        if (parsedLoc.coords) {
          const savedCoords = parsedLoc.coords;
          setLocationCoords(savedCoords);
          hasSavedLoc = true;
          // Older saves could pair a location with a hand-picked state; trust the location
          void reverseGeocode(savedCoords).then((found) => {
            if (found.stateCode) setStateCode(toRuleCode(found.stateCode));
          });
        }
      }
    } catch {
      // Ignore storage read errors
    }

    if (!hasSavedLoc) {
      requestCurrentLocation();
    }
  }, [requestCurrentLocation]);

  const updateZones = (fn: (prev: LawnZone[]) => LawnZone[]) => {
    setZones((prev) => {
      const next = fn(prev);
      try {
        window.localStorage.setItem(ZONES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  const updateZone = (id: string, patch: Partial<LawnZone>) =>
    updateZones((prev) => prev.map((z) => (z.id === id ? { ...z, ...patch } : z)));

  const updateActiveZone = (patch: Partial<LawnZone>) => updateZone(activeZone.id, patch);

  const handleAddZone = (points: LatLon[], boxAreaSqFt: number) => {
    const name =
      ["Front Yard", "Back Yard", "Side Yard"].find((n) => !zones.some((z) => z.name === n)) ??
      `Yard ${zones.length + 1}`;
    const newZone: LawnZone = {
      ...activeZone,
      id: `zone_${Date.now().toString(36)}`,
      name,
      areaSqFt: String(boxAreaSqFt),
      parcelCoords: calcPolygonCentroid(points),
      points,
      isEstimate: true,
    };
    updateZones((prev) => [...prev, newZone]);
    setActiveZoneId(newZone.id);
  };

  const handleRemoveZone = (id: string) => {
    if (zones.length <= 1) return;
    const nextZones = zones.filter((z) => z.id !== id);
    updateZones(() => nextZones);
    if (activeZone.id === id) setActiveZoneId(nextZones[0].id);
  };

  const handleShapeChange = async (id: string, change: YardShapeChange) => {
    const areaPatch =
      change.areaSqFt === null
        ? {}
        : { areaSqFt: String(change.areaSqFt), isEstimate: change.isEstimate };
    updateZone(id, { points: change.points, ...areaPatch });

    const centroid = calcPolygonCentroid(change.points);
    if (!centroid || change.areaSqFt === null) return;

    const prevCenter = parcelCoords ?? data?.coords;
    const moved = !prevCenter || isFar(centroid, prevCenter);
    const found =
      change.stateCode || !moved
        ? { zip: change.zip, stateCode: change.stateCode }
        : await reverseGeocode(centroid);
    const nextState = moved || found.stateCode ? toRuleCode(found.stateCode) : stateCode;
    const nextZip = found.zip ?? zip;

    updateZones((prev) =>
      prev.map((z) =>
        z.id === id
          ? { ...z, parcelCoords: centroid }
          : moved
            ? { ...z, points: [], parcelCoords: null } // outlines at the old address
            : z
      )
    );
    setLocationCoords(centroid);
    setStateCode(nextState);
    setZip(nextZip);
    setZipDraft(null);
    saveSavedLocation({ zip: nextZip, stateCode: nextState, coords: centroid });
  };

  // A new ZIP is a new location, so outlines traced at the old one no longer apply
  const handleZipChange = (raw: string) => {
    const next = raw.replace(/\D/g, "").slice(0, 5);
    if (next.length < 5) {
      setZipDraft(next);
      return;
    }
    setZipDraft(null);
    if (next === zip) return;
    setZip(next);
    setLocationCoords(null);
    updateZones((prev) => prev.map((z) => ({ ...z, points: [], parcelCoords: null })));
  };

  // Past dates can't be planned; anything before today is treated as today
  const planDate = plannedDate > todayIso ? plannedDate : todayIso;
  const planYear = planDate.slice(0, 4);
  // Older entries have no yard and count toward every yard
  const yardApps = applications.filter((a) => !a.zoneId || a.zoneId === activeZone.id);
  const trackedAnnualN = yardApps
    .filter((a) => a.dateIso.startsWith(planYear))
    .reduce((sum, a) => sum + a.rateLbPer1000SqFt, 0);

  const saveApps = (next: LoggedApplication[]) => {
    setApplications(next);
    try {
      window.localStorage.setItem(APPS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  };

  const handleProductSelect = (prod: FertilizerProduct) => {
    setProductId(prod.id);
    if (prod.id !== "custom") {
      setPercentN(String(prod.percentN));
      setPercentP(String(prod.percentP));
      setSlowReleasePct(String(prod.slowReleasePct));
    }
  };

  const [data, setData] = useState<RecommendResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);

  const parcelLat = parcelCoords?.lat;
  const parcelLon = parcelCoords?.lon;
  // By ZIP, the server works out the state; only mapped yards need to send it
  const sentStateCode = parcelCoords ? stateCode : undefined;

  const fetchRecommendation = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          ...(mode === "live" && planDate !== todayIso ? { plannedDate: planDate } : {}),
          zip,
          ...(parcelLat !== undefined ? { lat: parcelLat, lon: parcelLon } : {}),
          stateCode: sentStateCode,
          grass,
          areaSqFt: parseFloat(areaSqFt) || 0,
          containerAreaCm2: parseFloat(containerCm2) || 1000,
          productId,
          percentN: parseFloat(percentN) || 24,
          percentP: parseFloat(percentP) || 0,
          slowReleasePct: parseFloat(slowReleasePct) || 0,
          hasSoilTestPNeed,
          precipRateInPerHr: parseFloat(precipRate) || 1.5,
          efficiency: parseFloat(efficiency) || 0.7,
          ...(mode === "live" ? { appliedAnnualN: trackedAnnualN } : {}),
        }),
      });
      const json = (await res.json()) as RecommendResponse;
      if (requestId !== requestIdRef.current) return; // a newer request replaced this one
      if (!res.ok || json.error) {
        setError(json.error ?? "Could not calculate recommendation.");
      } else {
        setData(json);
        if (!sentStateCode) {
          setStateCode(json.stateRule.code);
          saveSavedLocation({ zip, stateCode: json.stateRule.code, coords: null });
        }
      }
    } catch {
      if (requestId === requestIdRef.current) {
        setError("Network error contacting recommendation service.");
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [
    mode,
    planDate,
    todayIso,
    zip,
    parcelLat,
    parcelLon,
    sentStateCode,
    grass,
    areaSqFt,
    containerCm2,
    productId,
    percentN,
    percentP,
    slowReleasePct,
    hasSoilTestPNeed,
    precipRate,
    efficiency,
    trackedAnnualN,
  ]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void fetchRecommendation();
    }, 220);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [fetchRecommendation]);

  const beyondForecast = data?.horizon === "beyond";
  const lastForecastDate = data?.forecastDays[data.forecastDays.length - 1]?.date;
  const forecastRange =
    data && lastForecastDate
      ? data.dateIso === lastForecastDate
        ? formatShortDate(data.dateIso)
        : `${formatShortDate(data.dateIso)}–${formatShortDate(lastForecastDate)}`
      : "";
  // Amounts only look like a "go" when feeding is allowed
  const canFeed = data?.decision.canApplyToday ?? false;
  const amountColor = canFeed ? "#1F9D55" : "#7C8E94";
  const holdLabel =
    !data || canFeed
      ? null
      : data.decision.nextEligibleLabel
        ? `Not before ${data.decision.nextEligibleLabel}`
        : "On hold";
  const feedings = data
    ? calcFeedingCounts(
        data.decision.appliedAnnualN,
        data.decision.annualCapN,
        data.decision.ratePerAppN
      )
    : null;
  const C = 2 * Math.PI * 84;
  const whc = data?.soil.whcInches ?? 1.2;
  const storFrac = beyondForecast ? 0 : Math.min(1, (data?.soil.currentStorageInches ?? 0) / whc);
  const projFrac = beyondForecast ? 0 : Math.min(1, (data?.soil.projectedStorage72hInches ?? 0) / whc);
  const exceedsWhc = (data?.soil.projectedStorage72hInches ?? 0) > whc;
  const storDash = `${(storFrac * C).toFixed(1)} ${C.toFixed(1)}`;
  const projDash = `${(projFrac * C).toFixed(1)} ${C.toFixed(1)}`;

  const isActiveState = data?.stateRule.status === "active";
  const currentMonth = data?.month ?? new Date().getMonth() + 1;
  const pVal = parseFloat(percentP) || 0;
  const selectedCheck =
    selectedCheckId && data
      ? data.decision.checks.find((c) => c.id === selectedCheckId) ?? null
      : null;

  // Stable reference so the map only redraws its handles when a yard changes
  const mapYards = useMemo(
    () =>
      zones.map((z) => ({
        id: z.id,
        name: z.name,
        points: z.points,
        areaSqFt: parseFloat(z.areaSqFt) || 0,
        isEstimate: z.isEstimate,
      })),
    [zones]
  );

  return (
    <div className="min-h-screen bg-[#EEF4F2] text-[#0F2A33]">
      <header className="flex flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-10">
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2.5">
            <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="15" fill="none" stroke="#157A41" strokeWidth="2" />
              <path
                d="M8 22c4-1 6-5 8-12 2 7 4 11 8 12"
                fill="none"
                stroke="#157A41"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M8 22h16"
                stroke="#1677C9"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-[family-name:var(--font-sora)] text-xl font-bold tracking-tight">
              Lawn<span className="text-[#157A41]">BALANCE</span>
            </span>
          </div>

          <nav className="flex items-center gap-1 rounded-full border border-[#C9D6D4] bg-white/70 p-1 text-xs font-semibold">
            <Link
              href="/"
              className="rounded-full bg-[#0F2A33] px-3.5 py-1.5 text-white no-underline"
            >
              Planner
            </Link>
            <Link
              href="/about"
              className="rounded-full px-3.5 py-1.5 text-[#4A5F66] no-underline hover:text-[#0F2A33]"
            >
              How it works
            </Link>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className={`flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              mode === "live"
                ? "border-[#0F2A33] bg-[#0F2A33] text-white"
                : "border-[#C9D6D4] bg-white text-[#0F2A33]"
            }`}
          >
            <input
              type="date"
              aria-label="Application date"
              min={todayIso}
              value={plannedDate}
              onBlur={() => {
                if (plannedDate < todayIso) setPlannedDate(todayIso);
              }}
              onChange={(e) => {
                setMode("live");
                setPlannedDate(e.target.value || todayIso);
              }}
              className={`cursor-pointer border-0 bg-transparent text-xs font-semibold focus:outline-none ${
                mode === "live" ? "text-white [color-scheme:dark]" : "text-[#0F2A33]"
              }`}
            />
            {(mode !== "live" || planDate !== todayIso) && (
              <button
                type="button"
                onClick={() => {
                  setMode("live");
                  setPlannedDate(todayIso);
                }}
                title="Jump to today"
                className={`cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  mode === "live"
                    ? "bg-white/20 text-white hover:bg-white/30"
                    : "bg-[#EEF4F2] text-[#0F2A33] hover:bg-[#DCE5E3]"
                }`}
              >
                Today
              </button>
            )}
          </div>
          {MODE_BUTTONS.map((btn) => {
            const active = mode === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setMode(btn.id)}
                className={`h-10 cursor-pointer rounded-full px-4 text-sm font-semibold transition-colors ${
                  active
                    ? "border border-[#0F2A33] bg-[#0F2A33] text-white"
                    : "border border-[#C9D6D4] bg-transparent text-[#0F2A33] hover:bg-white/60"
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto flex max-w-[1200px] flex-col gap-5 px-5 pb-14 pt-1 sm:px-10">
        {error && (
          <div className="rounded-2xl border border-[#F4A27E] bg-[#FDEDE6] px-5 py-3 text-sm font-medium text-[#B83A0A]">
            {error}
          </div>
        )}

        {data?.decision.productCompliance.warnings.map((w) => (
          <div
            key={w}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F4A27E] bg-[#FFF8F4] px-5 py-3 text-xs font-medium text-[#B83A0A]"
          >
            <span>{w}</span>
            {pVal > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-[#0F2A33]">
                <input
                  type="checkbox"
                  checked={hasSoilTestPNeed}
                  onChange={(e) => setHasSoilTestPNeed(e.target.checked)}
                  className="h-4 w-4 accent-[#157A41]"
                />
                Soil test confirms P need
              </label>
            )}
          </div>
        ))}

        {data?.warning && (
          <div className="rounded-2xl border border-[#F4A27E] bg-[#FFF8F4] px-5 py-3 text-xs font-medium text-[#B83A0A]">
            {data.warning}
          </div>
        )}

        {/* 1. Verdict & soil ring first (phones), with the map to its left on wide screens */}
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
          <section className="flex flex-wrap items-center justify-center gap-6 rounded-3xl bg-white p-6 sm:justify-start sm:gap-8 sm:p-7 lg:col-span-7">
            <button
              type="button"
              onClick={() => setShowWaterDetail((v) => !v)}
              title="Click for soil water details"
              className="relative order-last h-[180px] w-[180px] sm:order-none flex-none cursor-pointer bg-transparent p-0 text-left"
            >
              <svg
                width="180"
                height="180"
                viewBox="0 0 200 200"
                role="img"
                aria-label="Root-zone water level"
              >
                <circle cx="100" cy="100" r="84" fill="none" stroke="#E6F0F8" strokeWidth="16" />
                <circle
                  cx="100"
                  cy="100"
                  r="84"
                  fill="none"
                  stroke={exceedsWhc ? "#F4A27E" : "#9ECBEE"}
                  strokeWidth="16"
                  strokeLinecap={projFrac > 0 ? "round" : "butt"}
                  strokeDasharray={projDash}
                  transform="rotate(-90 100 100)"
                />
                <circle
                  cx="100"
                  cy="100"
                  r="84"
                  fill="none"
                  stroke="#1677C9"
                  strokeWidth="16"
                  strokeLinecap={storFrac > 0 ? "round" : "butt"}
                  strokeDasharray={storDash}
                  transform="rotate(-90 100 100)"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-[family-name:var(--font-sora)] text-[40px] font-semibold leading-none text-[#0F2A33]">
                  {data && !beyondForecast ? `${data.soil.storagePct}%` : "—"}
                </span>
                <span className="text-xs text-[#4A5F66]">soil water</span>
                <span
                  className="mt-1 text-xs font-semibold"
                  style={{ color: exceedsWhc && !beyondForecast ? "#B83A0A" : "#1677C9" }}
                >
                  {!data
                    ? "Loading…"
                    : beyondForecast
                      ? "no forecast yet"
                      : exceedsWhc
                        ? "Overflows after rain"
                        : `${data.soil.projectedPct}% after rain`}
                </span>
              </div>
            </button>

            <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-5">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
                  Fertilizer · {data?.dateLabel ?? "Loading…"}
                  {data ? ` · ${data.locationLabel}` : ""}
                </span>
                <h1
                  className="m-0 font-[family-name:var(--font-sora)] text-3xl font-semibold leading-[1.05] tracking-[-0.02em] sm:text-4xl"
                  style={{
                    color: data?.decision.canApplyToday ? "#157A41" : "#0F2A33",
                  }}
                >
                  {loading && !data ? "Calculating…" : data?.decision.verdict ?? "—"}
                </h1>
                {data?.decision.advisedStop && (
                  <span className="text-xs font-medium text-[#B83A0A]">
                    {data.stateRule.name} advises stopping late-fall fertilizer during November.
                  </span>
                )}
              </div>

              <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                {(data?.decision.checks ?? []).map((c) => {
                  const later = c.status === "Later";
                  const color = later ? "#4A5F66" : c.pass ? "#157A41" : "#B83A0A";
                  const isSelected = selectedCheckId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCheckId(isSelected ? null : c.id)}
                      aria-expanded={isSelected}
                      className="group flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl bg-transparent p-1 text-center transition-colors hover:bg-[#F7FAF9]"
                    >
                      <div
                        role="img"
                        aria-label={`${c.label}: ${later ? "not known yet" : c.pass ? "passes" : "fails"}`}
                        className="flex h-11 w-11 items-center justify-center rounded-full transition-transform group-hover:scale-105"
                        style={
                          c.pass
                            ? {
                                background: later ? "#EEF4F2" : "#E2F5EA",
                                boxShadow: isSelected ? `0 0 0 2px ${color}` : undefined,
                              }
                            : {
                                background: "#FDEDE6",
                                boxShadow: isSelected
                                  ? "inset 0 0 0 2px #B83A0A, 0 0 0 2px #F4A27E"
                                  : "inset 0 0 0 2px #F4A27E",
                              }
                        }
                      >
                        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            d={CHECK_ICONS[c.id]}
                            fill="none"
                            stroke={color}
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>
                      <span className="text-[11px] font-semibold leading-tight text-[#0F2A33] sm:text-xs">
                        {c.label}
                      </span>
                      <span className="text-[11px] font-semibold" style={{ color }}>
                        {c.status}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedCheck && (
                <div
                  className="flex items-start justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                  style={{
                    background: selectedCheck.pass ? "#F2FBF6" : "#FFF8F4",
                    color: "#0F2A33",
                  }}
                >
                  <div>
                    <strong style={{ color: selectedCheck.pass ? "#157A41" : "#B83A0A" }}>
                      {selectedCheck.label}:
                    </strong>{" "}
                    {selectedCheck.detail}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCheckId(null)}
                    aria-label="Close explanation"
                    className="cursor-pointer text-sm leading-none text-[#4A5F66] hover:text-[#0F2A33]"
                  >
                    ×
                  </button>
                </div>
              )}

              {showWaterDetail && data && !beyondForecast && (
                <div className="flex items-start justify-between gap-3 rounded-2xl bg-[#F4F9FD] px-3.5 py-2.5 text-xs leading-relaxed text-[#0F2A33]">
                  <div>
                    <strong className="text-[#1677C9]">Soil water:</strong>{" "}
                    {data.soil.currentStorageInches.toFixed(2)} / {data.soil.whcInches.toFixed(2)}{" "}
                    in ({data.soil.soilName}
                    {data.soil.whcSource === "ssurgo" ? " · SSURGO" : ""}),{" "}
                    {data.soil.projectedStorage72hInches.toFixed(2)} in after 72h rain. Need{" "}
                    {data.irrigation.etlInches.toFixed(2)} in minus{" "}
                    {data.irrigation.effectiveRainInches.toFixed(2)} in rain; soil water covers{" "}
                    {(data.irrigation.deficitInches - data.irrigation.needInches).toFixed(2)} in.
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWaterDetail(false)}
                    aria-label="Close soil water details"
                    className="cursor-pointer text-sm leading-none text-[#4A5F66] hover:text-[#0F2A33]"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>
          </section>

          <div className="lg:order-first lg:col-span-5">
            <LawnMapCard
              centerLat={parcelCoords?.lat ?? data?.coords.lat ?? 40.8682}
              centerLon={parcelCoords?.lon ?? data?.coords.lon ?? -73.4257}
              stateCode={stateCode}
              yards={mapYards}
              activeYardId={activeZone.id}
              onSelectYard={setActiveZoneId}
              onAddYard={handleAddZone}
              onRemoveYard={handleRemoveZone}
              onShapeChange={handleShapeChange}
            />
          </div>
        </div>

        {/* 2. Slim Lawn Controls Strip + collapsible Advanced options */}
        <section className="flex flex-col gap-3 rounded-2xl bg-white px-6 py-3.5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <GrassPicker
              selectedId={grass}
              onSelect={(plant) => {
                updateActiveZone({ grass: plant.id });
              }}
            />

            <label className="flex min-w-[100px] flex-[1_1_110px] flex-col text-xs font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
              {unitMode === "lawn" ? "Area ft²" : "Container cm²"}
              {unitMode === "lawn" ? (
                <input
                  type="number"
                  min={0}
                  value={areaSqFt}
                  onChange={(e) => {
                    updateActiveZone({ areaSqFt: e.target.value, isEstimate: false });
                  }}
                  className="h-9 min-w-0 border-0 border-b border-[#C9D6D4] bg-transparent text-sm font-medium normal-case tracking-normal text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              ) : (
                <input
                  type="number"
                  min={10}
                  value={containerCm2}
                  onChange={(e) => setContainerCm2(e.target.value)}
                  className="h-9 min-w-0 border-0 border-b border-[#C9D6D4] bg-transparent text-sm font-medium normal-case tracking-normal text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              )}
            </label>

            <FertilizerPicker selectedId={productId} onSelect={handleProductSelect} />

            <div className="flex min-w-[115px] flex-[1_1_125px] flex-col text-xs font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
              State
              <span
                title="Set from your address or ZIP"
                className="flex min-h-9 items-center text-sm font-medium normal-case tracking-normal text-[#0F2A33]"
              >
                {getStateRule(stateCode).name}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="mb-1 h-8 cursor-pointer whitespace-nowrap rounded-full border border-[#C9D6D4] px-3 text-xs font-semibold text-[#4A5F66] hover:bg-[#EEF4F2] hover:text-[#0F2A33]"
            >
              {showAdvanced ? "Advanced ▴" : "Advanced ▾"}
            </button>
          </div>

          {showAdvanced && (
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-t border-[#EEF4F2] pt-3">
              <div className="flex items-center rounded-full border border-[#C9D6D4] p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setUnitMode("lawn")}
                  className={`cursor-pointer rounded-full px-2.5 py-1 ${
                    unitMode === "lawn" ? "bg-[#0F2A33] text-white" : "text-[#4A5F66]"
                  }`}
                >
                  Lawn
                </button>
                <button
                  type="button"
                  onClick={() => setUnitMode("container")}
                  className={`cursor-pointer rounded-full px-2.5 py-1 ${
                    unitMode === "container" ? "bg-[#0F2A33] text-white" : "text-[#4A5F66]"
                  }`}
                >
                  Container
                </button>
              </div>

              <label className="flex w-20 flex-col text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
                ZIP
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={zipDraft ?? zip}
                  onChange={(e) => {
                    handleZipChange(e.target.value);
                  }}
                  onBlur={() => setZipDraft(null)}
                  className="h-8 border-0 border-b border-[#C9D6D4] bg-transparent text-xs font-medium text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              </label>

              <label className="flex w-24 flex-col text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
                Sprinkler in/h
                <input
                  type="number"
                  step="0.1"
                  min={0.1}
                  value={precipRate}
                  onChange={(e) => {
                    updateActiveZone({ precipRate: e.target.value });
                  }}
                  className="h-8 border-0 border-b border-[#C9D6D4] bg-transparent text-xs font-medium text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              </label>

              <label className="flex w-20 flex-col text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
                Efficiency
                <input
                  type="number"
                  step="0.05"
                  min={0.1}
                  max={1}
                  value={efficiency}
                  onChange={(e) => {
                    updateActiveZone({ efficiency: e.target.value });
                  }}
                  className="h-8 border-0 border-b border-[#C9D6D4] bg-transparent text-xs font-medium text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              </label>

              <label className="flex w-16 flex-col text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
                % N
                <input
                  type="number"
                  min={1}
                  max={46}
                  value={percentN}
                  onChange={(e) => {
                    setProductId("custom");
                    setPercentN(e.target.value);
                  }}
                  className="h-8 border-0 border-b border-[#C9D6D4] bg-transparent text-xs font-medium text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              </label>

              <label className="flex w-16 flex-col text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
                % P
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={percentP}
                  onChange={(e) => {
                    setProductId("custom");
                    setPercentP(e.target.value);
                  }}
                  className="h-8 border-0 border-b border-[#C9D6D4] bg-transparent text-xs font-medium text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              </label>

              <label className="flex w-20 flex-col text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
                Slow-Rel %
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={slowReleasePct}
                  onChange={(e) => {
                    setProductId("custom");
                    setSlowReleasePct(e.target.value);
                  }}
                  className="h-8 border-0 border-b border-[#C9D6D4] bg-transparent text-xs font-medium text-[#0F2A33] focus:border-[#157A41] focus:outline-none"
                />
              </label>

              {data?.decision.productCompliance.chemistry && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#4A5F66]">
                  <span className="font-semibold text-[#0F2A33]">N forms:</span>
                  <span>
                    Slow-rel {data.decision.productCompliance.chemistry.slowReleasePctOfN}%
                  </span>
                  <span>· Urea {data.decision.productCompliance.chemistry.ureaPctOfN}%</span>
                  <span>
                    · NH₄⁺ {data.decision.productCompliance.chemistry.ammoniacalPctOfN}%
                  </span>
                  <span>
                    · NO₃⁻ {data.decision.productCompliance.chemistry.nitratePctOfN}%
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      data.decision.productCompliance.leachingRisk === "low"
                        ? "bg-[#E2F5EA] text-[#157A41]"
                        : data.decision.productCompliance.leachingRisk === "moderate"
                          ? "bg-[#E6F0F8] text-[#1677C9]"
                          : "bg-[#FDEDE6] text-[#B83A0A]"
                    }`}
                  >
                    Leaching: {data.decision.productCompliance.leachingRisk} (
                    {data.decision.productCompliance.leachingScore}/100)
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 3. Three metric tiles (still visible above/at the fold!) */}
        <section className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <article className="flex flex-col gap-2 rounded-3xl bg-white p-7">
            <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"
                fill="#D6EAF8"
                stroke="#1677C9"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
            {unitMode === "lawn" ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="font-[family-name:var(--font-sora)] text-[64px] font-semibold leading-none text-[#1677C9]">
                    {data && !beyondForecast ? Math.round(data.irrigation.runTimeMin) : "—"}
                  </span>
                  <span className="text-lg text-[#4A5F66]">min</span>
                </div>
                <span className="text-sm text-[#4A5F66]">
                  {beyondForecast
                    ? "Water · no forecast yet"
                    : `${data?.horizon === "forecast" ? `Water ${forecastRange}` : "Water this week"} · ${
                        data ? Math.round(data.irrigation.volumeGallons).toLocaleString("en-US") : "—"
                      } gal`}
                  {zones.length > 1 ? ` · ${activeZone.name}` : ""}
                </span>
              </>
            ) : (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="font-[family-name:var(--font-sora)] text-[56px] font-semibold leading-none text-[#1677C9]">
                    {data && !beyondForecast
                      ? Math.round(data.container.waterMl).toLocaleString("en-US")
                      : "—"}
                  </span>
                  <span className="text-lg text-[#4A5F66]">mL</span>
                </div>
                <span className="text-sm text-[#4A5F66]">
                  Container water · deficit{" "}
                  {data && !beyondForecast ? data.irrigation.deficitInches.toFixed(2) : "—"}{" "}
                  in
                </span>
              </>
            )}
          </article>

          <article className="flex flex-col gap-2 rounded-3xl bg-white p-7">
            <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M5 20c0-8 5-14 14-15-1 9-7 14-15 14M5 20l7-7"
                fill={canFeed ? "#D4F0DF" : "#EEF4F2"}
                stroke={canFeed ? "#157A41" : amountColor}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {unitMode === "lawn" ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span
                    className="font-[family-name:var(--font-sora)] text-[64px] font-semibold leading-none"
                    style={{ color: amountColor }}
                  >
                    {data ? data.fertilizer.productMassLb.toFixed(1) : "—"}
                  </span>
                  <span className="text-lg text-[#4A5F66]">lb</span>
                </div>
                <span className="text-sm text-[#4A5F66]">
                  {holdLabel ?? "Product per feeding"} · {data ? data.fertilizer.nitrogenLb.toFixed(1) : "—"} lb N ·{" "}
                  {pVal}% P{zones.length > 1 ? ` · ${activeZone.name}` : ""}
                </span>
              </>
            ) : (
              <>
                <div className="flex items-baseline gap-2">
                  <span
                    className="font-[family-name:var(--font-sora)] text-[56px] font-semibold leading-none"
                    style={{ color: amountColor }}
                  >
                    {data ? data.container.productMassG.toFixed(1) : "—"}
                  </span>
                  <span className="text-lg text-[#4A5F66]">g</span>
                </div>
                <span className="text-sm text-[#4A5F66]">
                  {holdLabel ?? "Container product"} · {data ? data.container.nitrogenG.toFixed(2) : "—"} g N ·{" "}
                  {pVal}% P
                </span>
              </>
            )}
          </article>

          <article className="flex flex-col gap-3 rounded-3xl bg-white p-7">
            <span className="text-sm text-[#4A5F66]">{data?.horizon === "forecast" ? `Rain, ${forecastRange}` : "Rain, next 7 days"}</span>
            {beyondForecast && (
              <span className="flex h-[84px] items-center text-sm text-[#4A5F66]">
                No forecast yet for {data ? formatShortDate(data.dateIso) : ""}
              </span>
            )}
            <div
              className={`${beyondForecast ? "hidden" : "grid"} h-[84px] grid-cols-7 items-end gap-1.5`}
            >
              {(data?.forecastDays ?? []).slice(0, 7).map((d, idx) => {
                const dayIdx = new Date(`${d.date}T12:00:00Z`).getUTCDay();
                const heightPx = Math.max(6, Math.min(64, Math.round(d.precipInches * 64)));
                return (
                  <div
                    key={d.date}
                    title={`${d.date}: ${d.precipInches.toFixed(2)} in`}
                    className="flex h-full flex-col items-center justify-end gap-1.5"
                  >
                    <div
                      className="w-full max-w-[22px] rounded-full"
                      style={{
                        height: `${heightPx}px`,
                        background: idx < 3 ? "#1677C9" : "#9ECBEE",
                      }}
                    />
                    <span className="text-xs text-[#4A5F66]">
                      {idx === 0 && data?.horizon !== "forecast" ? "Now" : DAY_LETTERS[dayIdx]}
                    </span>
                  </div>
                );
              })}
            </div>
            <span className="text-[13px] text-[#4A5F66]">
              {data && !beyondForecast ? `${data.rainTotalInches.toFixed(2)} in total` : "—"}
              {data?.horizon === "today" && data.nws?.shortForecast
                ? ` · ${data.nws.shortForecast}${
                    data.nws.precipChancePct !== null ? ` (${data.nws.precipChancePct}%)` : ""
                  }`
                : ""}
            </span>
          </article>
        </section>

        {/* 4. Fertilizer year bar */}
        <section className="flex flex-col gap-3.5 rounded-3xl bg-white p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">
              Fertilizer year · {data?.stateRule.name ?? stateCode}
            </span>
            {data && feedings && (
              <span
                title={`${data.decision.appliedAnnualN.toFixed(1)} of ${data.decision.annualCapN.toFixed(1)} lb N per 1,000 ft²`}
                className="flex items-center gap-2 text-[13px] text-[#4A5F66]"
              >
                <span aria-hidden="true" className="flex items-center gap-1.5">
                  {Array.from({ length: feedings.allowed }, (_, i) => (
                    <span
                      key={i}
                      className="h-3.5 w-3.5 rounded-full border-2"
                      style={{
                        borderColor: feedings.over ? "#B83A0A" : "#157A41",
                        background:
                          i >= feedings.used
                            ? "transparent"
                            : feedings.over
                              ? "#B83A0A"
                              : "#157A41",
                      }}
                    />
                  ))}
                </span>
                <span className={feedings.over ? "font-semibold text-[#B83A0A]" : ""}>
                  {feedings.over
                    ? "Over yearly limit"
                    : `${feedings.used} of ${feedings.allowed} feedings`}
                  {mode === "live" ? ` · ${planYear}` : ""}
                </span>
              </span>
            )}
          </div>

          {mode === "live" && data && (
            <FeedingLog
              applications={applications}
              yardApplications={yardApps}
              zoneId={activeZone.id}
              year={planYear}
              todayIso={todayIso}
              stateRule={data.stateRule}
              productMassLb={data.fertilizer.productMassLb}
              holdToday={data.horizon === "today" && !data.decision.canApplyToday}
              onChange={saveApps}
            />
          )}

          <div className="grid grid-cols-12 gap-1">
            {MONTH_LETTERS.map((letter, i) => {
              const m = i + 1;
              const isBanned =
                isActiveState && (data?.stateRule.blackoutMonths.includes(m) ?? false);
              const isAdvised =
                isActiveState && (data?.stateRule.advisedStopMonths.includes(m) ?? false);
              const bg = !isActiveState
                ? "#DCE5E3"
                : isBanned
                  ? "#E8673A"
                  : isAdvised
                    ? "#FBD3BF"
                    : "#8FD8AC";
              const isCur = m === currentMonth;
              return (
                <div key={m} className="flex flex-col items-center gap-1.5">
                  <div
                    className="h-7 w-full rounded-md"
                    style={{
                      background: bg,
                      boxShadow: isCur ? "0 0 0 2px #FFFFFF, 0 0 0 4px #0F2A33" : undefined,
                    }}
                  />
                  <span
                    className="text-xs text-[#4A5F66]"
                    style={{ fontWeight: isCur ? 700 : 400 }}
                  >
                    {letter}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#4A5F66]">
            <div className="flex flex-wrap items-center gap-5">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-[#8FD8AC]" />
                Open
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-[#FBD3BF]" />
                Advised stop
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-[#E8673A]" />
                Banned by law
              </span>
              {!isActiveState && (
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-[3px] bg-[#DCE5E3]" />
                  Rules pending
                </span>
              )}
            </div>
            {data?.stateRule.citation && (
              <span className="text-[11px] opacity-80">{data.stateRule.citation}</span>
            )}
          </div>
        </section>

        {/* Footer & disclaimer */}
        <footer className="flex flex-col items-center gap-1 text-center text-xs text-[#4A5F66]">
          <p className="m-0">
            {data?.dataSource ?? "Open-Meteo"} · NWS · USDA SSURGO · EPA WaterSense · NYS
            Orthoimagery ·{" "}
            {data?.logged ? `saved ${formatStamp(data.logged.timestamp)}` : "not yet saved"}
          </p>
          <p className="m-0 text-[11px] opacity-80">
            Estimate only, not legal or agronomic advice. Always check your fertilizer label and
            local ordinances before applying.
          </p>
        </footer>
      </main>
    </div>
  );
}
