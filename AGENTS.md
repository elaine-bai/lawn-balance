# LawnBALANCE

Homeowner lawn irrigation and nitrogen-budget planner built to prevent nitrogen leaching (starting with New York / Long Island Sound rules, extensible to all US states).

## Stack
- Next.js (App Router), TypeScript, Tailwind CSS, deployed on Vercel
- Vitest for unit tests
- Open-Meteo API for daily FAO `ETo` and precipitation (past 7d + next 7d); ZIP geocoding for lat/lon

## Architecture
Keep science/calculation logic strictly separate from React UI:
- `lib/calc.ts` — pure irrigation (`ETL`, `D`, `V`, `T`) and fertilizer (`N`, `M`) formulas + container variants
- `lib/weather.ts` — ZIP → lat/lon + Open-Meteo 14-day daily weather (`et0_fao_evapotranspiration`, `precipitation_sum`)
- `lib/soil.ts` — daily bucket water balance (`WHC = 1.2 in` default), 72h projected storage, top-2-inch saturation check
- `lib/decision.ts` — 5-check coupling rule (state legal window, turf active, 72h forecast ≤ 100% WHC, not saturated, annual N ≤ 1.8 lb/1000 ft²) + next valid date finder
- `lib/logger.ts` — timestamped query logging (pluggable storage adapter)
- `data/state-rules.json` — state fertilizer blackout dates, 0% P default, annual N caps (NY implemented; other states `pending`)
- `app/api/recommend/route.ts` — server endpoint running weather + soil + calc + decision + logging
- `app/` — UI matching `design.html` (Sora + Figtree fonts, mobile-friendly)

## Conventions
- Pure functions in `lib/calc.ts`, `lib/soil.ts`, `lib/decision.ts` with Vitest unit tests.
- Never hardcode state rules in UI components; read from `data/state-rules.json`.
- Every recommendation query is logged with ISO timestamp, inputs, and outputs.
