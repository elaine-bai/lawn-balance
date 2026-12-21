# LawnBALANCE

Homeowner lawn irrigation and nitrogen-budget planner built to prevent nitrogen leaching into watersheds like Long Island Sound, starting with New York State rules and extensible across the US.

## Running Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Tests & Production Build

```bash
npm test          # Vitest unit tests (calc, soil, decision)
npm run typecheck # TypeScript strict check
npm run build     # Next.js production build
```

## Environment Variables (Optional for POC)

The app runs with zero configuration. To persist timestamped query logs in Postgres / Supabase:

- **Option A (Postgres / Supabase direct connection):**
  ```env
  DATABASE_URL=postgresql://user:password@host:5432/postgres
  ```
  The `query_logs` table is created automatically on the first request.

- **Option B (Supabase REST API):**
  Run [`supabase/schema.sql`](./supabase/schema.sql) in your Supabase SQL Editor, then set:
  ```env
  SUPABASE_URL=https://<project>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
  ```

If neither is set, queries are appended to `data/query-log.jsonl` locally (and logged as structured JSON on Vercel).

## What's Live vs. Sample Data

| Capability | Status | Source |
|---|---|---|
| Irrigation & fertilizer math (`lib/calc.ts`) | **Live** | EPA WaterSense $K_L$, FAO-56 $ET_o$, NYSDEC 0.6 lb N / 1,000 ft² |
| 14-day weather & FAO $ET_o$ (`lib/weather.ts`) | **Live** | Zippopotam.us + Open-Meteo (`past_days=7`, `forecast_days=7`) |
| NWS point forecast (`lib/nws.ts`) | **Live** | National Weather Service `api.weather.gov` (alongside Open-Meteo) |
| Soil water-holding capacity (`lib/ssurgo.ts`) | **Live** | USDA NRCS Soil Data Access (SSURGO `aws025wta`), fallback `1.2 in` |
| State fertilizer rules (`data/state-rules.json`) | **NY, CT, NJ Live / Others Pending** | Verified NY (ECL § 17-2103), CT (CGS § 22-111yy), NJ (N.J.S.A. 58:10A-61) |
| Soil temperature dormancy (`lib/weather.ts`) | **Live** | Open-Meteo 5-day rolling 6 cm soil temperature (`soil_temperature_6cm`) |
| Lawn area drawing & parcel lookup (`LawnMapModal.tsx`) | **Live** | NYS GIS Orthoimagery + Esri World Imagery + OpenStreetMap Nominatim (no API keys) |
| Plant catalog (`data/plants.json`) | **Live** | 7 EPA WaterSense hydrozones + USDA PLANTS symbols & scientific names |
| Fertilizer product chemistry (`data/fertilizers.json`) | **Live** | Curated retail N-P-K catalog + slow-release %N + 0% P soil-test override |
| Seasonal demo pills (`Dec 20`, `Apr 15`, `May 12`, `Sep 8`) | **Sample** | Fixed scenarios from `design.html` for year-round demos |
| Annual application tracker | **Live (local)** | Browser `localStorage` feeding the annual N cap check |

## Architecture

Science/calculation logic is strictly separated from React UI:
- `lib/calc.ts` — pure irrigation (`ETL`, `D`, `V`, `T`) & fertilizer (`N`, `M`) formulas + container variants
- `lib/weather.ts` — ZIP geocoding + Open-Meteo 14-day daily weather
- `lib/nws.ts` — NWS point forecast supplement
- `lib/ssurgo.ts` — USDA Soil Data Access WHC lookup
- `lib/soil.ts` — daily root-zone bucket water balance & top-2-in saturation check
- `lib/decision.ts` — 5-check coupling rule & 120-day next-eligible-date search
- `lib/logger.ts` — timestamped query logging (Postgres / Supabase / JSONL fallback)
- `data/state-rules.json` — verified state fertilizer rules
- `app/api/recommend/route.ts` — server endpoint orchestrating all modules
- `components/LawnBalanceApp.tsx` — responsive UI matching `design.html`

## Open Questions for the Team

1. **State rules rollout:** Which states should be verified next after NY (CT and NJ around Long Island Sound)?
2. **Turf dormancy thresholds:** Should we refine active-growth checks using 5-day rolling soil temperature (`soil_temperature_6cm` from Open-Meteo) instead of air temperature + month?
3. **Soil test override:** Should homeowners with a soil test showing phosphorus deficiency be able to toggle off the `0% P` default?
4. **Slow-release vs. quick-release N:** How should fertilizer chemical composition (water-insoluble nitrogen / slow-release %) adjust the per-application rate or leaching risk?
5. **User accounts:** When moving past `localStorage` application tracking, should we add Supabase Auth so homeowners can sync lawn zones and annual feedings across devices?

## Disclaimer

LawnBALANCE provides science-based estimates for educational and planning purposes only — not legal or agronomic advice. Always follow your fertilizer product label and local/state ordinances.
