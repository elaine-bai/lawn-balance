# LawnBALANCE — Architecture & POC Decisions

Recorded during initial build to document assumptions, trade-offs, and items for team review.

## 1. Weather & Evapotranspiration
- **Primary source:** Open-Meteo (`et0_fao_evapotranspiration`, `precipitation_sum`, `temperature_2m_mean`) for past 7 days + next 7 days, because a single unauthenticated endpoint provides both historical rain and FAO-56 reference evapotranspiration (`ETo`).
- **Freshness:** Forecasts are kept in memory for 30 minutes (`lib/fresh-cache.ts`) and dropped when they expire or the lawn's local date changes, so an expired forecast is never shown as today's.
- **Unit safety:** Open-Meteo returns `et0_fao_evapotranspiration` in `mm` even when `precipitation_unit=inch`. `lib/weather.ts` inspects `daily_units` and converts `mm -> in` (`÷ 25.4`).
- **Effective rainfall ($P_e$):** Weekly effective rainfall is estimated as $\sum \min(P_i, 1.5\text{ in}) \times 0.8$ to discount storm runoff/deep percolation.
- **NWS alongside Open-Meteo (stretch 8b):** `lib/nws.ts` queries `api.weather.gov` in parallel during Live mode to display the official NWS short forecast and precipitation probability alongside Open-Meteo's quantitative daily rainfall. If NWS is slow or unavailable, the request still succeeds cleanly.

## 2. Soil Water Balance & USDA SSURGO
- **Bucket model:** `lib/soil.ts` runs a daily root-zone bucket (`storage = clamp(storage + precip - ETo * KL, 0, WHC)`) across the past 7 days starting from `0.65 * WHC`.
- **WHC lookup (stretch 8a):** Default `WHC = 1.2 in` (loam, 6-inch turf root zone). In Live mode, `lib/ssurgo.ts` queries USDA NRCS Soil Data Access (`aws025wta`, available water storage 0–25 cm in cm) and scales to a 6-inch (15.24 cm) root zone, clamped to `[0.5, 2.5]` in. Falls back to `1.2 in` on timeout (>3.5s) or missing data.
- **Top-2-inch saturation:** Flagged when root-zone storage $\ge 90\%$ of WHC, OR when recent 24–48h rainfall is heavy ($\ge 0.5\text{ in}$ in 24h or $\ge 0.75\text{ in}$ in 48h) while storage $\ge 80\%$ of WHC.

- **Irrigation need:** The weather deficit is reduced by water already stored above 50% of WHC (FAO-56 allowed depletion), and is always 0 when the top 2 inches are saturated (`calcIrrigationNeed`).
- **Dates past the 7-day forecast:** No weather is used. Law, active months and the N cap are checked; soil and rain report `Later`, and the verdict is "Plan for …".

## 3. Fertilizer Rules & Coupling Decision
- **State rules (`data/state-rules.json`):** Verified rules active for the Long Island Sound / Tri-State region:
  - **NY** (ECL § 17-2103): Dec 1–Apr 1 legal ban, Nov 1 advised stop, 0% P default, `0.6 lb N/1,000 ft²` per feeding, `1.8 lb N/yr`, 20 ft water buffer.
  - **CT** (CGS § 22-111yy): Dec 1–Mar 15 winter phosphorus blackout, 0% P on established lawns without <2-yr soil test, 20 ft water buffer, conservative Long Island Sound N cap (`0.6` / `1.8`).
  - **NJ** (N.J.S.A. 58:10A-61): Nov 15–Mar 1 homeowner blackout for N & P, 0% P without <3-yr soil test, **≥20% slow-release N required**, `0.7 lb` water-soluble N / `3.2 lb N/yr` homeowner cap, 25 ft water buffer.
  - **Other states (`OT`)** remain `"pending"` — no laws are invented.
- **Fertilizer chemistry (`data/fertilizers.json`):** Curated N-P-K catalog with slow-release %N, leaching risk badge, and a `"Soil test confirms P need"` legal override checkbox when `%P > 0`.
- **Turf activity:** Prefers Open-Meteo 5-day rolling 6 cm soil temperature (`soil_temperature_6cm`, ≥50°F cool-season, ≥65°F warm-season); falls back to air temperature + active months when unavailable.
- **Interactive orthoimagery map (`components/LawnMapModal.tsx`):** Uses zero-key NYS GIS Orthoimagery tiles (`orthos.its.ny.gov`), Esri World Imagery, OpenStreetMap, and Nominatim address search. Drawn polygons compute geodesic `ft²` (`lib/geometry.ts`) and pass the parcel centroid `lat/lon` to `/api/recommend` for exact USDA SSURGO WHC lookup.
- **Next eligible date search:** `lib/decision.ts` scans up to 120 days ahead (sufficient to jump from Dec 1 to Apr 1). Within the 7-day forecast window it simulates the soil bucket day-by-day; beyond 7 days it assumes gradual drying toward `50% WHC`. Crossing into a new calendar year resets the annual N counter.

## 4. Query Logging
- **Storage adapter (`lib/logger.ts`):** Every `/api/recommend` call logs `{ id, timestamp, inputs, dataPulled, outputs }`.
  1. Uses Postgres (`DATABASE_URL`, auto-creating `query_logs`) when configured.
  2. Uses Supabase REST (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) when configured (schema in `supabase/schema.sql`).
  3. Falls back to appending JSON lines to `data/query-log.jsonl` locally (or `/tmp/lawnbalance-query-log.jsonl` on read-only serverless filesystems) plus structured stdout logs for Vercel Runtime Logs.

## 5. UI & Demo Modes
- **Live + Seasonal Scenarios:** Because NY bans lawn fertilizer Dec 1–Apr 1, the header includes both **Live** (by ZIP, default `11743` Huntington, NY) and the 4 seasonal presets from `design.html` (`Dec 20`, `Apr 15`, `May 12`, `Sep 8`) so the team can demo every coupling-rule state year-round.
- **Lawn / Container toggle:** Exposes both standard lawn units (`min`, `gal`, `lb`) and container units (`mL`, `g`) from `lib/calc.ts`.
- **State follows location:** The state is derived from the ZIP or mapped yard, never picked by hand. Unlisted states use the pending `OT` rule.
- **One set of yards:** Yards on the map are the planning zones; the form and tiles show the selected yard. Auto-measured areas are marked as estimates until the outline or area is edited.
- **Application tracker (stretch 8c):** Feedings are logged per yard and count toward the year of the date being planned. Logged feedings persist in browser `localStorage` (`lawnbalance.applications.v1`) and sum into `appliedAnnualN` in Live mode.
