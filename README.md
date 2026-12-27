# LawnBALANCE

**Smart lawn watering & fertilizing to keep nitrogen in your grass — not in Long Island Sound.**

🌐 **Live:** [lawn-balance.vercel.app](https://lawn-balance.vercel.app)

![LawnBALANCE Live Planner](docs/screenshots/planner-live.png)

### Watch the 57-second overview
[![Play the LawnBALANCE overview video](docs/screenshots/video-thumbnail.jpg)](https://lawn-balance.vercel.app/video/promo.mp4)

---

## How It Works

- **Trace your yard** — Aerial, Satellite, and Street Map with auto-measure and draggable front & back yard outlines.
- **5-check safety gate** — Checks state fertilizer law (15 verified US states), active turf growth (6 cm soil temp), 72-hour rain forecast, top-2-inch soil saturation, and annual nitrogen cap.
- **Exact amounts** — Calculates weekly sprinkler minutes, gallons, and zero-phosphorus product pounds from live Open-Meteo, NWS, and USDA SSURGO data.

### Green-Light Feeding View
![LawnBALANCE Apply Today](docs/screenshots/planner-apply.png)

### How It Works Tab (`/about`)
![LawnBALANCE How It Works](docs/screenshots/how-it-works.png)

---

## Quick Start

```bash
npm install
npm run dev       # or double-click dev.bat on Windows
```

```bash
npm test          # Vitest unit tests
npm run build     # Production build (or double-click prod.bat)
```

`dev.bat` and `prod.bat` open on the first free port (from 3100 and 3500) and never stop servers that are already running.

### Optional Environment Variables
- `DATABASE_URL` — Postgres / Supabase URL for persistent timestamped query logs (auto-creates `query_logs`).
- `NEXT_PUBLIC_PROMO_VIDEO_URL` — optional replacement for the `/about` video (default `/video/promo.mp4`); an MP4 path or YouTube/Vimeo embed URL.

---

*Data: Open-Meteo · NWS · USDA SSURGO · EPA WaterSense · USDA PLANTS · NYS GIS · State Nutrient Laws. Estimates only, not legal or agronomic advice.*
