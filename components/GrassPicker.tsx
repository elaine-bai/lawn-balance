"use client";

import { useEffect, useRef, useState } from "react";
import { listPlantSpecies, type PlantSpecies } from "@/lib/plants";

const PLANTS = listPlantSpecies();

interface GrassPickerProps {
  selectedId: string;
  onSelect: (plant: PlantSpecies) => void;
}

export default function GrassPicker({ selectedId, onSelect }: GrassPickerProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const selected = PLANTS.find((p) => p.id === selectedId) ?? PLANTS[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative flex min-w-[240px] flex-[2.4_1_260px] flex-col">
      <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
        Grass Type
      </span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-9 cursor-pointer items-center justify-between gap-2 border-0 border-b border-[#C9D6D4] bg-transparent px-0 py-1 text-left text-sm font-medium text-[#0F2A33] hover:border-[#157A41]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <img
            src={`/icons/grass/${selected.id}.jpg`}
            alt={selected.commonName}
            width={24}
            height={24}
            className="h-6 w-6 shrink-0 rounded-md object-cover ring-1 ring-black/10"
          />
          <span className="leading-snug">{selected.commonName}</span>
        </span>
        <span className="shrink-0 text-xs text-[#4A5F66]">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 top-[58px] z-[1200] flex max-h-[360px] w-[min(360px,90vw)] flex-col overflow-hidden rounded-2xl border border-[#C9D6D4] bg-white shadow-xl">
          <ul className="m-0 flex list-none flex-col overflow-y-auto p-1.5">
            {PLANTS.map((p) => {
              const isCur = p.id === selected.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(p);
                      setOpen(false);
                    }}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      isCur ? "bg-[#E2F5EA]" : "hover:bg-[#F7FAF9]"
                    }`}
                  >
                    <img
                      src={`/icons/grass/${p.id}.jpg`}
                      alt={p.commonName}
                      width={36}
                      height={36}
                      className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-black/10"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold leading-snug text-[#0F2A33]">
                        {p.commonName}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#4A5F66]">
                        <span>{p.hydrozone}</span>
                        <span>·</span>
                        <span className="italic">{p.scientificName}</span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
