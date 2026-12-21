import { median, percentile } from "../../shared/util.js";
import { gradeCall } from "./grade.js";
import { buildGrid, type GridRow } from "./pivot.js";
import type { CellView } from "./scores.js";
import type { Box, Scores } from "./types.js";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Size {
  width: number;
  height: number;
}

/** Margin left around the element, as a share of its longer side, within these pixel limits. */
const PAD_SHARE = 0.35;
const PAD_MIN = 40;
const PAD_MAX = 120;
/** Widest a view may be relative to its height. Wider elements get headroom above and below. */
const MAX_ASPECT = 2.5;

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/** Grow `length` to `target` around its middle, kept inside `0..limit` where it fits. */
function grow(start: number, length: number, target: number, limit: number): number {
  const centred = start - (target - length) / 2;
  return target >= limit ? (limit - target) / 2 : clamp(centred, 0, limit - target);
}

/**
 * The part of a screenshot to show for a target: its regions with a margin, so
 * a point a few pixels off the edge is still in view and the element fills the
 * frame. An absent target has no region to zoom on and gets the whole image.
 *
 * The view is never taller in proportion than the image nor wider than
 * `MAX_ASPECT`, so one row of the page can hold very different elements.
 */
export function viewFor(boxes: readonly Box[], image: Size): Rect {
  if (boxes.length === 0) return { x: 0, y: 0, width: image.width, height: image.height };
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  const pad = clamp(PAD_SHARE * Math.max(right - left, bottom - top), PAD_MIN, PAD_MAX);

  const x = Math.max(0, left - pad);
  const y = Math.max(0, top - pad);
  let width = Math.min(image.width, right + pad) - x;
  let height = Math.min(image.height, bottom + pad) - y;
  const aspect = clamp(width / height, image.width / image.height, MAX_ASPECT);
  if (width / height > aspect) height = width / aspect;
  else width = height * aspect;
  return {
    x: Math.round(grow(x, Math.min(image.width, right + pad) - x, width, image.width)),
    y: Math.round(grow(y, Math.min(image.height, bottom + pad) - y, height, image.height)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function inside(view: Rect, point: { x: number; y: number }): boolean {
  return (
    point.x >= view.x &&
    point.x <= view.x + view.width &&
    point.y >= view.y &&
    point.y <= view.y + view.height
  );
}

/** One model's repeats for one target on one image, with how precise they were. */
export interface PointsCell {
  reps: CellView["reps"];
  correct: number;
  total: number;
  /** Pixels from each hitting first candidate to the centre of the element it hit. */
  centrePx: number[];
  /** Pixels by which each missing first candidate missed. */
  missPx: number[];
  /** Candidates that fall outside the row's view. */
  outside: number;
}

export interface PointsRow extends Omit<GridRow, "cells"> {
  view: Rect;
  image: Size;
  /** Aligned with `PointsModel.series`; null where a series has no graded call. */
  cells: (PointsCell | null)[];
}

export interface SeriesPrecision {
  series: string;
  /** Hits of calls for an element that is on screen. */
  hits: number;
  calls: number;
  /** Median and 90th percentile of hits' distance from the element's centre, in pixels. */
  medianCentrePx: number | null;
  p90CentrePx: number | null;
  medianMissPx: number | null;
}

export interface PointsModel {
  series: SeriesPrecision[];
  rows: PointsRow[];
}

function cellOf(reps: CellView["reps"], boxes: readonly Box[], view: Rect): PointsCell {
  const centrePx: number[] = [];
  const missPx: number[] = [];
  let outside = 0;
  for (const rep of reps) {
    outside += rep.points.filter((p) => !inside(view, p)).length;
    const first = rep.points[0];
    if (!first || boxes.length === 0) continue;
    const grade = gradeCall(rep.points, boxes);
    const hit = grade.correct ? boxes[grade.hits[0] ?? -1] : undefined;
    if (hit) {
      centrePx.push(
        Math.hypot(first.x - (hit.x + hit.width / 2), first.y - (hit.y + hit.height / 2)),
      );
    } else if (grade.missDistance !== null) {
      missPx.push(grade.missDistance);
    }
  }
  return {
    reps,
    correct: reps.filter((r) => r.correct).length,
    total: reps.length,
    centrePx,
    missPx,
    outside,
  };
}

/** Everything the points page draws: one row per (target, image), one cell per series. */
export function buildPointsModel(scores: Scores): PointsModel {
  const names = scores.series.map((m) => m.series);
  const rows: PointsRow[] = buildGrid(scores).map((row) => {
    const image = scores.imageSizes[row.filename] ?? { width: 1000, height: 1000 };
    const view = viewFor(row.boxes, image);
    const { cells, ...rest } = row;
    return {
      ...rest,
      view,
      image,
      cells: names.map((name) => {
        const cell = cells[name];
        return cell ? cellOf(cell.reps, row.boxes, view) : null;
      }),
    };
  });

  const series = names.map((name, index) => {
    const present = rows.flatMap((row) => {
      const cell = row.cells[index];
      return cell && row.boxes.length > 0 ? [cell] : [];
    });
    const centre = present.flatMap((c) => c.centrePx);
    return {
      series: name,
      hits: present.reduce((sum, c) => sum + c.correct, 0),
      calls: present.reduce((sum, c) => sum + c.total, 0),
      medianCentrePx: median(centre),
      p90CentrePx: percentile(centre, 90),
      medianMissPx: median(present.flatMap((c) => c.missPx)),
    };
  });
  return { series, rows };
}
