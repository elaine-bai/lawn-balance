"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { calcPolygonAreaSqFt, calcPolygonCentroid, type LatLon } from "@/lib/geometry";

interface AddressSuggestion {
  label: string;
  lat: number;
  lon: number;
  zip?: string;
  stateCode?: string;
  city?: string;
}

interface AutoLawnResponse {
  estimatedLawnSqFt: number;
  buildingSqFt: number;
  parcelSqFt: number | null;
  lawnPolygon: LatLon[];
  buildingPolygon: LatLon[] | null;
  method: string;
}

export interface MapYard {
  id: string;
  name: string;
  points: LatLon[];
  areaSqFt: number;
  isEstimate: boolean;
}

export interface YardShapeChange {
  points: LatLon[];
  areaSqFt: number | null; // null = shape incomplete, keep the current area
  isEstimate: boolean;
  zip?: string;
  stateCode?: string;
}

export interface LawnMapCardProps {
  centerLat: number;
  centerLon: number;
  stateCode: string;
  yards: MapYard[];
  activeYardId: string;
  onSelectYard: (id: string) => void;
  onAddYard: (box: LatLon[], areaSqFt: number) => void;
  onRemoveYard: (id: string) => void;
  onShapeChange: (id: string, change: YardShapeChange) => void;
}

type TileLayerKind = "nys-ortho" | "esri-sat" | "osm";

const TILE_LAYERS: Record<
  TileLayerKind,
  {
    label: string;
    url: string;
    attribution: string;
    maxNativeZoom: number;
    maxZoom: number;
  }
> = {
  "nys-ortho": {
    label: "Aerial",
    url: "https://orthos.its.ny.gov/arcgis/rest/services/wms/2023/MapServer/tile/{z}/{y}/{x}",
    attribution: "NYS GIS (2023)",
    maxNativeZoom: 19,
    maxZoom: 20,
  },
  "esri-sat": {
    label: "Satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Esri",
    maxNativeZoom: 18,
    maxZoom: 20,
  },
  osm: {
    label: "Street Map",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "OSM",
    maxNativeZoom: 18,
    maxZoom: 20,
  },
};

export default function LawnMapCard({
  centerLat,
  centerLon,
  stateCode,
  yards,
  activeYardId,
  onSelectYard,
  onAddYard,
  onRemoveYard,
  onShapeChange,
}: LawnMapCardProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const shapesLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const buildingRef = useRef<L.Polygon | null>(null);
  const userLocMarkerRef = useRef<L.CircleMarker | null>(null);
  const suggestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextSuggestRef = useRef(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const activeYard = yards.find((y) => y.id === activeYardId) ?? yards[0];

  // Report a new outline for one yard; its area is always recomputed from the outline
  const reportShape = (id: string, points: LatLon[]) => {
    onShapeChange(id, {
      points,
      areaSqFt: points.length >= 3 ? Math.round(calcPolygonAreaSqFt(points)) : null,
      isEstimate: false,
    });
  };

  // Latest values for the Leaflet click handler, which is bound once on mount
  const latestRef = useRef({ activeYard, reportShape });
  latestRef.current = { activeYard, reportShape };

  const [expanded, setExpanded] = useState(false);
  const [layerKind, setLayerKind] = useState<TileLayerKind>(
    stateCode === "NY" ? "nys-ortho" : "esri-sat"
  );
  const [buildingPoly, setBuildingPoly] = useState<LatLon[] | null>(null);
  const [userLocation, setUserLocation] = useState<LatLon | null>(null);
  const [liveDragArea, setLiveDragArea] = useState<number | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [locating, setLocating] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Mount Leaflet map once (tile layer is managed cleanly in its own effect below)
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [centerLat, centerLon],
      zoom: 18,
      maxZoom: 20,
      zoomControl: true,
    });

    const shapesGroup = L.layerGroup().addTo(map);
    shapesLayerGroupRef.current = shapesGroup;

    map.on("click", (e: L.LeafletMouseEvent) => {
      setShowSuggestions(false);
      const { activeYard: yard, reportShape: report } = latestRef.current;
      report(yard.id, [...yard.points, { lat: e.latlng.lat, lon: e.latlng.lng }]);
    });

    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 100);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      shapesLayerGroupRef.current = null;
      buildingRef.current = null;
      userLocMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-measure Leaflet cleanly whenever expanded/collapsed toggles
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const map = mapRef.current;
      if (!map) return;
      map.invalidateSize({ animate: false });
      tileRef.current?.redraw();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [expanded]);

  // Close autocomplete dropdown on outside click or Escape
  useEffect(() => {
    if (!showSuggestions) return;
    const onDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowSuggestions(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [showSuggestions]);

  // Re-center zoomed in when the location changes (tracing keeps the center nearby, so it won't jump)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cur = map.getCenter();
    if (Math.abs(cur.lat - centerLat) > 0.002 || Math.abs(cur.lng - centerLon) > 0.002) {
      map.setView([centerLat, centerLon], 18);
    }
  }, [centerLat, centerLon]);

  // NYS aerial tiles are blank outside New York
  useEffect(() => {
    if (stateCode !== "NY") setLayerKind((k) => (k === "nys-ortho" ? "esri-sat" : k));
  }, [stateCode]);

  // Single authoritative effect for basemap tile layer switching
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
      tileRef.current = null;
    }

    const cfg = TILE_LAYERS[layerKind];
    const nextTile = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxNativeZoom: cfg.maxNativeZoom,
      maxZoom: cfg.maxZoom,
    });
    nextTile.addTo(map);
    nextTile.bringToBack();
    tileRef.current = nextTile;

    // Ensure zoom stays within crisp imagery range and force repaint
    if (map.getZoom() > cfg.maxZoom) {
      map.setZoom(cfg.maxZoom);
    }
    map.invalidateSize();
  }, [layerKind]);

  // Render all yard polygons (Front Yard, Back Yard, etc.) with draggable handles on active yard
  useEffect(() => {
    const map = mapRef.current;
    const group = shapesLayerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (buildingRef.current) {
      map.removeLayer(buildingRef.current);
      buildingRef.current = null;
    }

    if (buildingPoly && buildingPoly.length >= 3) {
      buildingRef.current = L.polygon(
        buildingPoly.map((p) => [p.lat, p.lon] as [number, number]),
        {
          color: "#0F2A33",
          fillColor: "#4A5F66",
          fillOpacity: 0.4,
          weight: 1.5,
          dashArray: "4 3",
          interactive: false,
        }
      ).addTo(map);
    }

    const cornerIcon = L.divIcon({
      className: "",
      iconSize: [14, 14],
      iconAnchor: [7, 7],
      html: `<div style="width:14px;height:14px;border-radius:999px;background:#FFFFFF;border:2.5px solid #0F2A33;box-shadow:0 1px 4px rgba(0,0,0,0.35);cursor:grab;"></div>`,
    });

    const moveIcon = L.divIcon({
      className: "",
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      html: `<div title="Drag to move yard" style="width:24px;height:24px;border-radius:999px;background:#0F2A33;border:2px solid #FFFFFF;color:#FFFFFF;display:flex;align-items:center;justify-content:center;font-size:13px;line-height:1;box-shadow:0 2px 6px rgba(0,0,0,0.35);cursor:move;">✥</div>`,
    });

    yards.forEach((shape) => {
      const isActive = shape.id === activeYardId;
      const workingPts: LatLon[] = shape.points.map((p) => ({ ...p }));

      let poly: L.Polygon | null = null;
      if (shape.points.length >= 2) {
        poly = L.polygon(
          shape.points.map((p) => [p.lat, p.lon] as [number, number]),
          {
            color: isActive ? "#157A41" : "#1677C9",
            fillColor: isActive ? "#1F9D55" : "#4A9CE2",
            fillOpacity: isActive ? 0.3 : 0.2,
            weight: isActive ? 2.5 : 2,
            dashArray: shape.isEstimate ? "7 6" : undefined,
          }
        ).addTo(group);

        if (!isActive) {
          poly.on("click", (e) => {
            L.DomEvent.stopPropagation(e);
            onSelectYard(shape.id);
          });
          poly.bindTooltip(`${shape.name} (click to edit)`);
        }
      }

      if (!isActive) return;

      const cornerMarkers: L.Marker[] = [];
      let moveHandle: L.Marker | null = null;

      shape.points.forEach((pt, idx) => {
        const marker = L.marker([pt.lat, pt.lon], {
          draggable: true,
          icon: cornerIcon,
          zIndexOffset: 300,
        }).addTo(group);

        marker.on("click", (e) => L.DomEvent.stopPropagation(e));

        marker.on("drag", (e) => {
          const ll = (e.target as L.Marker).getLatLng();
          workingPts[idx] = { lat: ll.lat, lon: ll.lng };
          poly?.setLatLngs(workingPts.map((p) => [p.lat, p.lon] as [number, number]));
          const c = calcPolygonCentroid(workingPts);
          if (c && moveHandle) moveHandle.setLatLng([c.lat, c.lon]);
          setLiveDragArea(Math.round(calcPolygonAreaSqFt(workingPts)));
        });

        marker.on("dragend", () => {
          const updatedPts = workingPts.map((p) => ({ ...p }));
          setLiveDragArea(null);
          reportShape(shape.id, updatedPts);
        });

        cornerMarkers.push(marker);
      });

      const centroid = calcPolygonCentroid(shape.points);
      if (shape.points.length >= 3 && centroid) {
        moveHandle = L.marker([centroid.lat, centroid.lon], {
          draggable: true,
          icon: moveIcon,
          zIndexOffset: 250,
        }).addTo(group);

        let startCenter = { ...centroid };
        let startPts: LatLon[] = shape.points.map((p) => ({ ...p }));

        moveHandle.on("click", (e) => L.DomEvent.stopPropagation(e));

        moveHandle.on("dragstart", () => {
          if (!moveHandle) return;
          const ll = moveHandle.getLatLng();
          startCenter = { lat: ll.lat, lon: ll.lng };
          startPts = workingPts.map((p) => ({ ...p }));
        });

        moveHandle.on("drag", () => {
          if (!moveHandle) return;
          const ll = moveHandle.getLatLng();
          const dLat = ll.lat - startCenter.lat;
          const dLon = ll.lng - startCenter.lon;
          for (let i = 0; i < startPts.length; i++) {
            workingPts[i] = { lat: startPts[i].lat + dLat, lon: startPts[i].lon + dLon };
            cornerMarkers[i]?.setLatLng([workingPts[i].lat, workingPts[i].lon]);
          }
          poly?.setLatLngs(workingPts.map((p) => [p.lat, p.lon] as [number, number]));
        });

        moveHandle.on("dragend", () => {
          const updatedPts = workingPts.map((p) => ({ ...p }));
          reportShape(shape.id, updatedPts);
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yards, activeYardId, buildingPoly]);

  // Blue current-location dot
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (userLocMarkerRef.current) {
      map.removeLayer(userLocMarkerRef.current);
      userLocMarkerRef.current = null;
    }
    if (userLocation) {
      userLocMarkerRef.current = L.circleMarker([userLocation.lat, userLocation.lon], {
        radius: 6.5,
        color: "#FFFFFF",
        fillColor: "#1677C9",
        fillOpacity: 1,
        weight: 2.5,
      })
        .bindTooltip("Your current location")
        .addTo(map);
    }
  }, [userLocation]);

  // Debounced live address autocomplete
  useEffect(() => {
    if (skipNextSuggestRef.current) {
      skipNextSuggestRef.current = false;
      return;
    }
    const q = searchQuery.trim();
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    if (q.length < 3) {
      setSuggestions([]);
      return;
    }

    suggestTimerRef.current = setTimeout(async () => {
      try {
        const center = mapRef.current?.getCenter();
        const lat = center?.lat ?? centerLat;
        const lon = center?.lng ?? centerLon;
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(q)}&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: AddressSuggestion[] };
        setSuggestions(data.suggestions ?? []);
        setShowSuggestions(true);
      } catch {
        // Ignore transient autocomplete errors
      }
    }, 240);

    return () => {
      if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    };
    // Only typing should trigger a lookup; a location change must not reopen the list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  const runAutoEstimate = async (
    lat: number,
    lon: number,
    meta?: { zip?: string; stateCode?: string }
  ) => {
    setEstimating(true);
    try {
      const res = await fetch(
        `/api/auto-lawn?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as AutoLawnResponse;
      if (Array.isArray(data.lawnPolygon) && data.lawnPolygon.length >= 3) {
        setBuildingPoly(data.buildingPolygon ?? null);
        mapRef.current?.fitBounds(
          L.latLngBounds(data.lawnPolygon.map((p) => [p.lat, p.lon] as [number, number])),
          { padding: [24, 24], maxZoom: 19 }
        );
        onShapeChange(activeYard.id, {
          points: data.lawnPolygon,
          areaSqFt: data.estimatedLawnSqFt,
          isEstimate: true,
          ...meta,
        });
      }
    } finally {
      setEstimating(false);
    }
  };

  const selectSuggestion = (s: AddressSuggestion) => {
    skipNextSuggestRef.current = true;
    setSearchQuery(s.label);
    setSuggestions([]);
    setShowSuggestions(false);
    setSearchError(null);
    if (s.stateCode && s.stateCode !== "NY" && layerKind === "nys-ortho") {
      setLayerKind("esri-sat");
    }
    mapRef.current?.setView([s.lat, s.lon], 19);
    void runAutoEstimate(s.lat, s.lon, { zip: s.zip, stateCode: s.stateCode });
  };

  const handleAddressSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    if (suggestions.length > 0) {
      selectSuggestion(suggestions[0]);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const center = mapRef.current?.getCenter();
      const lat = center?.lat ?? centerLat;
      const lon = center?.lng ?? centerLon;
      const res = await fetch(
        `/api/geocode?q=${encodeURIComponent(q)}&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`
      );
      const data = (await res.json()) as { suggestions?: AddressSuggestion[] };
      const first = data.suggestions?.[0];
      if (!first) {
        setSearchError("Address not found — try adding city or ZIP.");
      } else {
        selectSuggestion(first);
      }
    } catch {
      setSearchError("Address search unavailable right now.");
    } finally {
      setSearching(false);
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setSearchError("Browser geolocation is not supported on this device.");
      return;
    }
    setLocating(true);
    setSearchError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setUserLocation({ lat, lon });
        mapRef.current?.setView([lat, lon], 19);
        let meta: { zip?: string; stateCode?: string } = {};
        try {
          const res = await fetch(
            `/api/geocode?reverse=1&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`
          );
          if (res.ok) {
            const data = (await res.json()) as { location?: AddressSuggestion };
            if (data.location) {
              skipNextSuggestRef.current = true;
              setSearchQuery(data.location.label);
              setShowSuggestions(false);
              meta = { zip: data.location.zip, stateCode: data.location.stateCode };
              if (meta.stateCode && meta.stateCode !== "NY" && layerKind === "nys-ortho") {
                setLayerKind("esri-sat");
              }
            }
          }
        } catch {
          // Non-fatal
        }
        setLocating(false);
        void runAutoEstimate(lat, lon, meta);
      },
      (err) => {
        setLocating(false);
        setSearchError(
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied — type your address above."
            : "Could not get your current location."
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleAddYard = () => {
    // Drop a small starter box at the map center so it's immediately draggable
    const center = mapRef.current?.getCenter() ?? { lat: centerLat, lng: centerLon };
    const offsetLat = 0.00009;
    const offsetLon = 0.00012;
    const box: LatLon[] = [
      { lat: center.lat - offsetLat / 2, lon: center.lng - offsetLon / 2 },
      { lat: center.lat - offsetLat / 2, lon: center.lng + offsetLon / 2 },
      { lat: center.lat + offsetLat / 2, lon: center.lng + offsetLon / 2 },
      { lat: center.lat + offsetLat / 2, lon: center.lng - offsetLon / 2 },
    ];
    onAddYard(box, Math.round(calcPolygonAreaSqFt(box)));
  };

  const handleUndo = () => reportShape(activeYard.id, activeYard.points.slice(0, -1));

  const handleClearActive = () => {
    reportShape(activeYard.id, []);
    if (yards.length === 1) setBuildingPoly(null);
  };

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-3xl bg-white">
      {/* Compact top address search bar */}
      <div ref={searchBoxRef} className="relative z-[1100] border-b border-[#EEF4F2] px-4 py-3">
        <form onSubmit={handleAddressSearch} className="flex items-center gap-1.5">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSuggestions(true);
            }}
            onFocus={() => {
              if (suggestions.length > 0) setShowSuggestions(true);
            }}
            placeholder="Enter your address or ZIP…"
            className="h-9 min-w-0 flex-1 rounded-full border border-[#C9D6D4] bg-[#F7FAF9] px-3.5 text-sm text-[#0F2A33] focus:border-[#157A41] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={searching}
            className="h-9 shrink-0 cursor-pointer rounded-full bg-[#0F2A33] px-3.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {searching ? "…" : "Go"}
          </button>
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={locating}
            title="Use my current location"
            aria-label="Use my current location"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#1677C9] bg-[#E6F0F8] text-[#1677C9] hover:bg-[#D6EAF8] disabled:opacity-50"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" fill="currentColor" />
              <path
                d="M12 2v3m0 14v3M2 12h3m14 0h3"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
        </form>

        {showSuggestions && suggestions.length > 0 && (
          <ul className="absolute left-4 right-4 top-13 z-[1200] m-0 list-none overflow-hidden rounded-2xl border border-[#C9D6D4] bg-white p-1 shadow-xl">
            {suggestions.map((s) => (
              <li key={`${s.lat}-${s.lon}-${s.label}`}>
                <button
                  type="button"
                  onClick={() => selectSuggestion(s)}
                  className="w-full cursor-pointer rounded-xl px-3 py-2 text-left text-xs font-medium text-[#0F2A33] hover:bg-[#EEF4F2]"
                >
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {searchError && (
        <div className="bg-[#FDEDE6] px-4 py-1 text-[11px] font-medium text-[#B83A0A]">
          {searchError}
        </div>
      )}

      {/* Compact zoomed-in house map widget (expandable for tracing) */}
      <div className={`relative w-full ${expanded ? "h-[420px]" : "h-[210px]"}`}>
        {/* Keep this className constant: Leaflet adds its own classes here, and React would wipe them */}
        <div ref={mapContainerRef} className="h-full w-full bg-[#DCE5E3]" />

        {/* Floating layer switcher in top-right corner of map */}
        <div className="absolute right-2.5 top-2.5 z-[500] flex items-center gap-0.5 rounded-full border border-white/60 bg-white/95 p-0.5 text-[11px] font-semibold shadow-sm">
          {(Object.keys(TILE_LAYERS) as TileLayerKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setLayerKind(k)}
              className={`cursor-pointer rounded-full px-2 py-0.5 transition-colors ${
                layerKind === k ? "bg-[#157A41] text-white" : "text-[#4A5F66]"
              }`}
            >
              {TILE_LAYERS[k].label}
            </button>
          ))}
        </div>
      </div>

      {/* Multi-yard strip (Front Yard / + Back Yard) + area & actions */}
      <div className="flex flex-col gap-2 border-t border-[#EEF4F2] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {yards.map((s) => {
              const isCur = s.id === activeYardId;
              return (
                <span
                  key={s.id}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    isCur
                      ? "bg-[#157A41] text-white"
                      : "border border-[#C9D6D4] bg-[#F7FAF9] text-[#0F2A33]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectYard(s.id)}
                    className="cursor-pointer bg-transparent text-inherit"
                  >
                    {s.name}
                  </button>
                  {yards.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemoveYard(s.id)}
                      aria-label={`Remove ${s.name}`}
                      className="cursor-pointer opacity-75 hover:opacity-100"
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })}
            <button
              type="button"
              onClick={handleAddYard}
              className="cursor-pointer rounded-full border border-dashed border-[#157A41] px-2 py-0.5 text-[11px] font-semibold text-[#157A41] hover:bg-[#E2F5EA]"
            >
              + Yard
            </button>
          </div>

          <span className="flex items-center gap-1.5 font-[family-name:var(--font-sora)] text-sm font-semibold text-[#157A41]">
            {activeYard.isEstimate && liveDragArea === null && (
              <span
                title="Rough guess, not measured. Drag the corners to fit your lawn."
                className="rounded-full bg-[#FDEDE6] px-2 py-0.5 font-sans text-[11px] text-[#B83A0A]"
              >
                Estimate
              </span>
            )}
            {activeYard.isEstimate && liveDragArea === null ? "~" : ""}
            {(liveDragArea ?? activeYard.areaSqFt).toLocaleString("en-US")} ft²
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[11px] text-[#4A5F66]">
            {activeYard.isEstimate && activeYard.points.length > 0
              ? "Drag corners to fit your lawn"
              : "Drag ✥ to move · drag corners · click map to trace"}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const c = mapRef.current?.getCenter();
                if (c) void runAutoEstimate(c.lat, c.lng);
              }}
              disabled={estimating}
              className="cursor-pointer rounded-full border border-[#157A41] bg-[#E2F5EA] px-2.5 py-0.5 text-[11px] font-semibold text-[#157A41] hover:bg-[#D4F0DF] disabled:opacity-50"
            >
              {estimating ? "…" : "Auto"}
            </button>
            {activeYard.points.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleUndo}
                  className="cursor-pointer rounded-full border border-[#C9D6D4] px-2 py-0.5 text-[11px] font-semibold text-[#0F2A33]"
                >
                  Undo
                </button>
                <button
                  type="button"
                  onClick={handleClearActive}
                  className="cursor-pointer rounded-full border border-[#C9D6D4] px-2 py-0.5 text-[11px] font-semibold text-[#0F2A33]"
                >
                  Clear
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="cursor-pointer rounded-full border border-[#C9D6D4] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F2A33] hover:bg-[#EEF4F2]"
            >
              {expanded ? "Shrink" : "Expand"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
