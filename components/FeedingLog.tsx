"use client";

import { useState } from "react";
import { formatShortDate } from "@/lib/decision";
import { isWithinLegalWindow, type StateRule } from "@/lib/state-rules";

export interface LoggedApplication {
  id: string;
  dateIso: string;
  rateLbPer1000SqFt: number;
  productMassLb: number;
  zoneId?: string;
}

interface FeedingLogProps {
  applications: LoggedApplication[]; // everything saved, across yards and years
  yardApplications: LoggedApplication[]; // the subset that counts toward this yard
  zoneId: string;
  year: string; // year being viewed, YYYY
  todayIso: string;
  stateRule: StateRule;
  productMassLb: number;
  holdToday: boolean;
  onChange: (next: LoggedApplication[]) => void;
}

const PILL = "cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold";

export default function FeedingLog({
  applications,
  yardApplications,
  zoneId,
  year,
  todayIso,
  stateRule,
  productMassLb,
  holdToday,
  onChange,
}: FeedingLogProps) {
  const [draftDate, setDraftDate] = useState<string | null>(null); // null = form closed
  const [undo, setUndo] = useState<{ label: string; previous: LoggedApplication[] } | null>(null);

  const rate = stateRule.maxRatePerAppLbPer1000SqFt;
  const shown = yardApplications.filter((a) => a.dateIso.startsWith(year));
  const validDate = draftDate !== null && draftDate !== "" && draftDate <= todayIso;

  let warning: string | null = null;
  if (validDate) {
    const usedThatYear = yardApplications
      .filter((a) => a.dateIso.startsWith(draftDate.slice(0, 4)))
      .reduce((sum, a) => sum + a.rateLbPer1000SqFt, 0);
    if (!isWithinLegalWindow(stateRule.code, new Date(`${draftDate}T12:00:00Z`))) {
      warning = `${stateRule.name} bans feeding on this date.`;
    } else if (usedThatYear + rate > stateRule.annualCapLbPer1000SqFt + 1e-4) {
      warning = `Goes over the ${stateRule.annualCapLbPer1000SqFt} lb yearly limit.`;
    } else if (draftDate === todayIso && holdToday) {
      warning = "Today is a hold day.";
    }
  }

  const change = (label: string, next: LoggedApplication[]) => {
    setUndo({ label, previous: applications });
    onChange(next);
  };

  const handleSave = () => {
    if (!validDate) return;
    change(`Logged ${formatShortDate(draftDate)}, ${draftDate.slice(0, 4)}`, [
      {
        id: `app_${Date.now().toString(36)}`,
        dateIso: draftDate,
        rateLbPer1000SqFt: rate,
        productMassLb: Number(productMassLb.toFixed(1)),
        zoneId,
      },
      ...applications,
    ]);
    setDraftDate(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {shown.map((app) => (
        <span
          key={app.id}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF4F2] px-3 py-1 font-medium text-[#0F2A33]"
        >
          {formatShortDate(app.dateIso)} · {app.rateLbPer1000SqFt.toFixed(1)} lb N/1k
          <button
            type="button"
            onClick={() =>
              change(
                `Removed ${formatShortDate(app.dateIso)}`,
                applications.filter((a) => a.id !== app.id)
              )
            }
            aria-label={`Remove feeding logged ${app.dateIso}`}
            className="ml-0.5 cursor-pointer text-[#4A5F66] hover:text-[#B83A0A]"
          >
            ×
          </button>
        </span>
      ))}

      {draftDate === null ? (
        <button
          type="button"
          onClick={() => {
            setUndo(null);
            setDraftDate(todayIso);
          }}
          className={`${PILL} border border-[#157A41] bg-[#E2F5EA] text-[#157A41] hover:bg-[#D4F0DF]`}
        >
          + Log feeding
        </button>
      ) : (
        <span className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#F7FAF9] p-1.5">
          <input
            type="date"
            aria-label="Feeding date"
            max={todayIso}
            value={draftDate}
            onChange={(e) => setDraftDate(e.target.value)}
            className="h-8 rounded-full border border-[#C9D6D4] bg-white px-3 text-[#0F2A33]"
          />
          {warning && (
            <span role="alert" className="font-medium text-[#B83A0A]">
              {warning}
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={!validDate}
            className={`${PILL} text-white disabled:opacity-40 ${warning ? "bg-[#B83A0A]" : "bg-[#157A41]"}`}
          >
            {warning ? "Log anyway" : "Log"}
          </button>
          <button
            type="button"
            onClick={() => setDraftDate(null)}
            className={`${PILL} border border-[#C9D6D4] text-[#4A5F66]`}
          >
            Cancel
          </button>
        </span>
      )}

      {undo && (
        <span role="status" className="flex items-center gap-1.5 text-[#4A5F66]">
          {undo.label}
          <button
            type="button"
            onClick={() => {
              onChange(undo.previous);
              setUndo(null);
            }}
            className="cursor-pointer font-semibold text-[#157A41] underline"
          >
            Undo
          </button>
        </span>
      )}
    </div>
  );
}
