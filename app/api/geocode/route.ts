import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export interface AddressSuggestion {
  label: string;
  lat: number;
  lon: number;
  zip?: string;
  stateCode?: string;
  city?: string;
}

const US_STATE_ABBR: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

function toStateCode(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^[A-Z]{2}$/.test(trimmed)) return trimmed;
  return US_STATE_ABBR[trimmed.toLowerCase()];
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const reverse = searchParams.get("reverse") === "1";
  const biasLat = parseFloat(searchParams.get("lat") ?? "40.82");
  const biasLon = parseFloat(searchParams.get("lon") ?? "-73.65");

  // Reverse geocode (lat, lon -> address + ZIP + state) for browser Geolocation
  if (reverse && Number.isFinite(biasLat) && Number.isFinite(biasLon)) {
    try {
      const url = new URL("https://nominatim.openstreetmap.org/reverse");
      url.searchParams.set("lat", biasLat.toFixed(6));
      url.searchParams.set("lon", biasLon.toFixed(6));
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("addressdetails", "1");
      url.searchParams.set("zoom", "18");
      const res = await fetch(url.toString(), {
        headers: { "User-Agent": "LawnBALANCE/0.1 (homeowner-nutrient-planner)" },
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const r = (await res.json()) as {
          display_name?: string;
          address?: {
            house_number?: string;
            road?: string;
            city?: string;
            town?: string;
            village?: string;
            state?: string;
            postcode?: string;
          };
        };
        const a = r.address;
        const street =
          a?.house_number && a?.road ? `${a.house_number} ${a.road}` : a?.road || "";
        const city = a?.city || a?.town || a?.village || "";
        const stateCode = toStateCode(a?.state);
        const zip = a?.postcode?.slice(0, 5);
        const label =
          [street, city, [stateCode || a?.state, zip].filter(Boolean).join(" ")]
            .filter(Boolean)
            .join(", ") || r.display_name || "Current location";

        return NextResponse.json({
          location: { label, lat: biasLat, lon: biasLon, zip, stateCode, city },
        });
      }
    } catch {
      // Fallback below
    }
    return NextResponse.json({
      location: { label: "Current location", lat: biasLat, lon: biasLon },
    });
  }

  if (q.length < 3) {
    return NextResponse.json({ suggestions: [] });
  }

  // 1. Primary: Photon (Komoot/OSM) — built for fast as-you-type autocomplete, zero API key
  try {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", q);
    url.searchParams.set("limit", "5");
    if (Number.isFinite(biasLat) && Number.isFinite(biasLon)) {
      url.searchParams.set("lat", biasLat.toFixed(4));
      url.searchParams.set("lon", biasLon.toFixed(4));
    }

    const res = await fetch(url.toString(), {
      headers: { "User-Agent": "LawnBALANCE/0.1" },
      signal: AbortSignal.timeout(4000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            housenumber?: string;
            street?: string;
            name?: string;
            city?: string;
            town?: string;
            village?: string;
            state?: string;
            postcode?: string;
            countrycode?: string;
          };
        }>;
      };

      const suggestions: AddressSuggestion[] = [];
      for (const f of data.features ?? []) {
        const coords = f.geometry?.coordinates;
        const p = f.properties;
        if (!coords || !p) continue;
        if (p.countrycode && p.countrycode.toUpperCase() !== "US") continue;

        const streetPart =
          p.housenumber && p.street
            ? `${p.housenumber} ${p.street}`
            : p.street || p.name || "";
        const city = p.city || p.town || p.village || "";
        const stateCode = toStateCode(p.state);
        const statePart = stateCode || p.state || "";
        const zip = p.postcode?.slice(0, 5);

        const parts = [streetPart, city, [statePart, zip].filter(Boolean).join(" ")].filter(
          Boolean
        );
        if (parts.length === 0) continue;

        suggestions.push({
          label: parts.join(", "),
          lat: coords[1],
          lon: coords[0],
          zip,
          stateCode,
          city,
        });
      }

      if (suggestions.length > 0) {
        return NextResponse.json({ suggestions });
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  // 2. Fallback: OpenStreetMap Nominatim
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", q);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("countrycodes", "us");
    url.searchParams.set("limit", "5");

    const res = await fetch(url.toString(), {
      headers: { "User-Agent": "LawnBALANCE/0.1 (homeowner-nutrient-planner)" },
      signal: AbortSignal.timeout(4500),
    });

    if (res.ok) {
      const rows = (await res.json()) as Array<{
        display_name: string;
        lat: string;
        lon: string;
        address?: {
          postcode?: string;
          state?: string;
          city?: string;
          town?: string;
          village?: string;
        };
      }>;
      const suggestions: AddressSuggestion[] = rows.map((r) => ({
        label: r.display_name,
        lat: parseFloat(r.lat),
        lon: parseFloat(r.lon),
        zip: r.address?.postcode?.slice(0, 5),
        stateCode: toStateCode(r.address?.state),
        city: r.address?.city || r.address?.town || r.address?.village,
      }));
      return NextResponse.json({ suggestions });
    }
  } catch {
    // Ignore
  }

  return NextResponse.json({ suggestions: [] });
}
