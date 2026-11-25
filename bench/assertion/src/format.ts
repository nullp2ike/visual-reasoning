import type { SeriesMetrics } from "./types.js";

/** Formatters shared by the Markdown and HTML reports, so the two never disagree. */

export function pct(value: number | null): string {
  return value === null ? "–" : `${(100 * value).toFixed(0)}%`;
}

/** A rate with its 95% interval, e.g. `82% (71–93)`. */
export function pctInterval(value: number | null, low: number | null, high: number | null): string {
  if (value === null) return "–";
  if (low === null || high === null) return pct(value);
  return `${pct(value)} (${(100 * low).toFixed(0)}–${(100 * high).toFixed(0)})`;
}

export function num(value: number | null, digits: number, suffix = ""): string {
  return value === null ? "–" : `${value.toFixed(digits)}${suffix}`;
}

export function money(value: number | null, digits = 4): string {
  return value === null ? "–" : `$${value.toFixed(digits)}`;
}

/** Difference between two rates in percentage points, signed. */
export function points(a: number | null, b: number | null): string {
  if (a === null || b === null) return "–";
  const diff = Math.round(100 * (a - b));
  return `${diff > 0 ? "+" : ""}${diff} pts`;
}

/** The page verdict: detection on defect images, then the control as a raw count. */
export function verdictText(m: SeriesMetrics): string {
  const control =
    m.verdictControlReps === 0
      ? "control –"
      : `control ${m.verdictControlPasses}/${m.verdictControlReps}`;
  return `${pct(m.verdictDetection)} · ${control}`;
}
