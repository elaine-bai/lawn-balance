"use client";

import { useEffect, useRef, useState } from "react";
import {
  listFertilizerProducts,
  type FertilizerIconKind,
  type FertilizerProduct,
} from "@/lib/fertilizer-catalog";

const PRODUCTS = listFertilizerProducts();

export function FertilizerIcon({
  kind,
  size = 24,
}: {
  kind: FertilizerIconKind;
  size?: number;
}) {
  return (
    <img
      src={`/icons/fertilizer/${kind}.jpg`}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-lg object-cover ring-1 ring-black/10"
      style={{ width: size, height: size }}
    />
  );
}

interface FertilizerPickerProps {
  selectedId: string;
  onSelect: (product: FertilizerProduct) => void;
}

export default function FertilizerPicker({ selectedId, onSelect }: FertilizerPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const selected = PRODUCTS.find((p) => p.id === selectedId) ?? PRODUCTS[0];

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

  const filtered = PRODUCTS.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.npk.toLowerCase().includes(q) ||
      p.form.toLowerCase().includes(q)
    );
  });

  return (
    <div ref={wrapperRef} className="relative flex min-w-[220px] flex-[2.2_1_240px] flex-col">
      <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#4A5F66]">
        Fertilizer Bag
      </span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-9 cursor-pointer items-center justify-between gap-2 border-0 border-b border-[#C9D6D4] bg-transparent px-0 py-1 text-left text-sm font-medium text-[#0F2A33] hover:border-[#157A41]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <FertilizerIcon kind={selected.icon} size={22} />
          <span className="leading-snug">{selected.shortName}</span>
        </span>
        <span className="shrink-0 text-xs text-[#4A5F66]">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 top-[58px] z-[1200] flex max-h-[360px] w-[min(360px,90vw)] flex-col overflow-hidden rounded-2xl border border-[#C9D6D4] bg-white shadow-xl">
          <div className="border-b border-[#EEF4F2] p-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search brand, organic, 24-0-11…"
              autoFocus
              className="h-8 w-full rounded-full border border-[#C9D6D4] bg-[#F7FAF9] px-3 text-xs text-[#0F2A33] focus:border-[#157A41] focus:bg-white focus:outline-none"
            />
          </div>
          <ul className="m-0 flex list-none flex-col overflow-y-auto p-1">
            {filtered.map((p) => {
              const isCur = p.id === selected.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(p);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      isCur ? "bg-[#E2F5EA]" : "hover:bg-[#F7FAF9]"
                    }`}
                  >
                    <FertilizerIcon kind={p.icon} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold leading-snug text-[#0F2A33]">
                          {p.shortName}
                        </span>
                        <span className="shrink-0 rounded-full bg-[#EEF4F2] px-2 py-0.5 text-[10px] font-semibold text-[#4A5F66]">
                          {p.npk}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#4A5F66]">
                        <span className="capitalize">{p.form}</span>
                        <span>·</span>
                        <span>{p.slowReleasePct}% slow-rel</span>
                        {p.percentP > 0 && (
                          <span className="font-semibold text-[#B83A0A]">· {p.percentP}% P</span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="px-3 py-4 text-center text-xs text-[#4A5F66]">
                No matching products — choose Custom label to enter any bag.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
