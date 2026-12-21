import { boxesFor, plannedCells } from "./ground-truth.js";
import { cellKey } from "./metrics.js";
import { cellViews, type CellView } from "./scores.js";
import type { Box, Kind, Scores } from "./types.js";

export interface GridCell {
  correct: number;
  total: number;
  reps: CellView["reps"];
}

/** One target on one image, with every series' repeats. */
export interface GridRow {
  targetId: string;
  description: string;
  kind: Kind;
  filename: string;
  /** Matching regions on this image, in expected candidate order; empty where the element is absent. */
  boxes: readonly Box[];
  /** Why this image's truth differs from the control's; null on the control. */
  note: string | null;
  cells: Record<string, GridCell>;
}

/** Every planned (target, image) pair, control first, with each series' result. */
export function buildGrid(scores: Scores): GridRow[] {
  const views = new Map<string, CellView[]>();
  for (const view of cellViews(scores)) {
    const key = cellKey(view.filename, view.target.id);
    const list = views.get(key) ?? [];
    list.push(view);
    views.set(key, list);
  }
  // Grouped by image, the control first: the report reads one screenshot at a time.
  const { bank } = scores;
  const imageOrder = [bank.control, ...bank.images.filter((file) => file !== bank.control)];
  const ordered = [...plannedCells(bank)].sort(
    (a, b) => imageOrder.indexOf(a.file) - imageOrder.indexOf(b.file),
  );
  return ordered.map((planned) => {
    const cells: Record<string, GridCell> = {};
    for (const view of views.get(cellKey(planned.file, planned.target.id)) ?? []) {
      cells[view.series] = {
        correct: view.reps.filter((r) => r.correct).length,
        total: view.reps.length,
        reps: view.reps,
      };
    }
    return {
      targetId: planned.target.id,
      description: planned.target.description,
      kind: planned.target.kind,
      filename: planned.file,
      boxes: planned.boxes,
      note: planned.note,
      cells,
    };
  });
}

/** One run configuration measured under both coordinate conventions, on the pairs both answered. */
export interface ConventionRow {
  /** The model with its effort and fidelity, without the convention. */
  label: string;
  /** (target, image) pairs both conventions have graded calls for. */
  cells: number;
  normalizedHitRate: number | null;
  pixelsHitRate: number | null;
  normalizedFalseClickRate: number | null;
  pixelsFalseClickRate: number | null;
}

function meanOrNull(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;
}

/**
 * Compare the two conventions per run configuration. Only pairs both answered
 * count, so a pilot on the control is not compared against a full sweep's
 * harder defect images.
 */
export function buildConventionComparison(scores: Scores): ConventionRow[] {
  const accuracy = new Map<string, Map<string, { share: number; absent: boolean }>>();
  for (const view of cellViews(scores)) {
    const cells =
      accuracy.get(view.series) ?? new Map<string, { share: number; absent: boolean }>();
    cells.set(cellKey(view.filename, view.target.id), {
      share: view.reps.filter((r) => r.correct).length / view.reps.length,
      absent: boxesFor(view.target, view.filename).length === 0,
    });
    accuracy.set(view.series, cells);
  }

  const groups = new Map<string, { normalized?: string; pixels?: string }>();
  for (const m of scores.series) {
    const label = m.series.slice(0, m.series.lastIndexOf(" · "));
    const group = groups.get(label) ?? {};
    group[m.coordinates] = m.series;
    groups.set(label, group);
  }

  const rows: ConventionRow[] = [];
  for (const [label, group] of groups) {
    const normalized = group.normalized === undefined ? undefined : accuracy.get(group.normalized);
    const pixels = group.pixels === undefined ? undefined : accuracy.get(group.pixels);
    if (!normalized || !pixels) continue;
    const shared = [...normalized.keys()].filter((key) => pixels.has(key));
    const pick = (cells: typeof normalized, absent: boolean): number[] =>
      shared.flatMap((key) => {
        const cell = cells.get(key);
        return cell && cell.absent === absent ? [cell.share] : [];
      });
    const falseClicks = (cells: typeof normalized): number | null => {
      const correct = meanOrNull(pick(cells, true));
      return correct === null ? null : 1 - correct;
    };
    rows.push({
      label,
      cells: shared.length,
      normalizedHitRate: meanOrNull(pick(normalized, false)),
      pixelsHitRate: meanOrNull(pick(pixels, false)),
      normalizedFalseClickRate: falseClicks(normalized),
      pixelsFalseClickRate: falseClicks(pixels),
    });
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}
