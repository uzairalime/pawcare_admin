"use client";
// The one global date-range control. Every stats module reads the same
// half-open [start, end) range — exactly what the admin_stats_* RPCs take —
// so Overview, Analytics, Subscriptions, Support, Privacy, Trust,
// Operations and Content can never disagree about what "last 30 days" means.
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { DateRange, RangePreset } from "./types";

const iso = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(isoDate: string, n: number): string {
  const d = new Date(isoDate + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d);
}
export function today(): string { return iso(new Date()); }
export function rangeDays(r: DateRange): number {
  return Math.max(1, Math.round((Date.parse(r.end) - Date.parse(r.start)) / 86400000));
}
export function previousRange(r: DateRange): DateRange {
  const n = rangeDays(r); return { start: addDays(r.start, -n), end: r.start };
}
export function granularity(r: DateRange): "hour"|"day"|"week"|"month" {
  const n = rangeDays(r); return n <= 1 ? "hour" : n <= 45 ? "day" : n <= 200 ? "week" : "month";
}

export function presetRange(p: RangePreset, custom?: DateRange): DateRange {
  const t = today(); const tomorrow = addDays(t, 1);
  switch (p) {
    case "today": return { start: t, end: tomorrow };
    case "7d": return { start: addDays(t, -6), end: tomorrow };
    case "30d": return { start: addDays(t, -29), end: tomorrow };
    case "90d": return { start: addDays(t, -89), end: tomorrow };
    case "this_month": return { start: t.slice(0, 8) + "01", end: tomorrow };
    case "monthly": { // last 12 months, charted by month
      const d = new Date(t + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 11); d.setUTCDate(1);
      return { start: iso(d), end: tomorrow };
    }
    case "yearly": return { start: t.slice(0, 4) + "-01-01", end: tomorrow };
    case "all": return { start: "2025-01-01", end: tomorrow };
    case "custom": return custom ?? { start: addDays(t, -29), end: tomorrow };
  }
}

export const PRESETS: { key: RangePreset; label: string }[] = [
  { key: "today", label: "Today" }, { key: "7d", label: "7 days" }, { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" }, { key: "this_month", label: "This month" },
  { key: "monthly", label: "Monthly · 12 mo" }, { key: "yearly", label: "Yearly · this year" },
  { key: "all", label: "All time" }, { key: "custom", label: "Custom…" },
];

interface RangeCtx {
  preset: RangePreset; range: DateRange; label: string;
  setPreset: (p: RangePreset) => void; setCustom: (r: DateRange) => void;
}
const Ctx = createContext<RangeCtx | null>(null);

export function RangeProvider({ children }: { children: ReactNode }) {
  const [preset, setPreset] = useState<RangePreset>("30d");
  const [custom, setCustomState] = useState<DateRange>(() => presetRange("30d"));
  const value = useMemo<RangeCtx>(() => {
    const range = presetRange(preset, custom);
    return {
      preset, range,
      label: `${range.start} → ${addDays(range.end, -1)}`,
      setPreset,
      setCustom: (r) => { if (r.start < r.end) { setCustomState(r); setPreset("custom"); } },
    };
  }, [preset, custom]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useRange(): RangeCtx {
  const c = useContext(Ctx); if (!c) throw new Error("useRange outside RangeProvider"); return c;
}
