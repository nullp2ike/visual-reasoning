import { PRIMARY_EFFORT, PRIMARY_FIDELITY, seriesId } from "../../shared/util.js";
import { boxesFor, type LoadedTargets } from "./ground-truth.js";
import { callsFor, libraryLabel, type PlannedCall } from "./plan.js";
import type {
  Box,
  CallGrade,
  CallRecord,
  CallSummary,
  Convention,
  GradedCall,
  RunRecord,
} from "./types.js";

interface Point {
  x: number;
  y: number;
}

function contains(box: Box, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x < box.x + box.width &&
    point.y >= box.y &&
    point.y < box.y + box.height
  );
}

/** 0 at the centre of the box, 1 on its edge, measured on the axis the point is further out on. */
function centreOffset(box: Box, point: Point): number {
  const dx = Math.abs(point.x - (box.x + box.width / 2)) / (box.width / 2);
  const dy = Math.abs(point.y - (box.y + box.height / 2)) / (box.height / 2);
  return Math.max(dx, dy);
}

/** Pixels from a point outside the box to the nearest pixel inside it. */
function distanceTo(box: Box, point: Point): number {
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width - 1));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height - 1));
  return Math.hypot(dx, dy);
}

/**
 * Grade one call's ranked candidates against the regions matching its target
 * on that image. `boxes` is in expected candidate order, primaries first.
 */
export function gradeCall(points: readonly Point[], boxes: readonly Box[]): CallGrade {
  const hits = points.map((p) => boxes.findIndex((b) => contains(b, p)));
  const seen = new Set<number>();
  const sequence: number[] = [];
  let spurious = 0;
  for (const hit of hits) {
    if (hit === -1 || seen.has(hit)) spurious++;
    else {
      seen.add(hit);
      sequence.push(hit);
    }
  }
  const base = { expected: boxes.length, returned: points.length, hits, spurious };

  if (boxes.length === 0) {
    const empty = points.length === 0;
    return {
      ...base,
      correct: empty,
      centreOffset: null,
      missDistance: null,
      found: 0,
      ordered: null,
      exact: empty,
    };
  }

  // With primaries, only they satisfy the headline; without, the matches are ties.
  const primaries = boxes.filter((b) => b.primary === true);
  const allowed = primaries.length > 0 ? primaries : boxes;
  const first = points[0];
  const firstBox = first === undefined ? undefined : allowed.find((b) => contains(b, first));
  const ordered =
    sequence.length < 2
      ? null
      : sequence.every((hit, i) => hit > (sequence[i - 1] ?? Number.NEGATIVE_INFINITY));
  return {
    ...base,
    correct: firstBox !== undefined,
    centreOffset: first !== undefined && firstBox ? centreOffset(firstBox, first) : null,
    missDistance:
      first !== undefined && !firstBox
        ? Math.min(...allowed.map((b) => distanceTo(b, first)))
        : null,
    found: seen.size,
    ordered,
    exact: points.length === boxes.length && hits.every((hit, i) => hit === i),
  };
}

/**
 * Stable identity of a (model, effort, fidelity, convention) run configuration.
 * The convention is always part of it: which one is a provider's default can
 * change, and a series must not change meaning when it does.
 */
export function locateSeriesId(
  model: string,
  reasoningEffort: string = PRIMARY_EFFORT,
  imageFidelity: string = PRIMARY_FIDELITY,
  coordinates: Convention,
): string {
  return `${seriesId(model, reasoningEffort, imageFidelity)} · ${coordinates}`;
}

/**
 * - `current`: produced from the same target, image and `locate()` prompt as now.
 * - `outdated`: same target and image, but a different `locate()` prompt.
 *   Still graded; a library edit must not empty the leaderboard.
 * - `stale`: the target's wording or the image changed, or the plan no longer
 *   asks for this target on this image. Not graded, and re-run.
 */
export type CallState = "current" | "outdated" | "stale";

export function callState(
  call: CallRecord,
  planned: PlannedCall | undefined,
  imageMatches: boolean,
  coordinates: Convention,
): CallState {
  if (!planned || !imageMatches || call.targetHash !== planned.targetHash) return "stale";
  return call.libraryPromptHash === libraryLabel(coordinates).libraryPromptHash
    ? "current"
    : "outdated";
}

export interface GradeResult {
  /** One entry per usable call. */
  graded: GradedCall[];
  /** One entry per call on disk, whatever became of it. */
  calls: CallSummary[];
}

/**
 * Grade run records against the bank as it stands now. Regions are looked up
 * at grading time, never stored with a record, so redrawing a box or marking a
 * target absent regrades every existing run with no model call.
 */
export function gradeRecords(records: readonly RunRecord[], loaded: LoadedTargets): GradeResult {
  const { bank, imageSha256 } = loaded;
  const byId = new Map(bank.targets.map((t) => [t.id, t]));
  const graded: GradedCall[] = [];
  const calls: CallSummary[] = [];

  for (const record of records) {
    const series = locateSeriesId(
      record.model,
      record.reasoningEffort,
      record.imageFidelity,
      record.coordinates,
    );
    const currentSha = imageSha256.get(record.filename);
    const imageMatches = currentSha !== undefined && currentSha === record.imageSha256;
    const planned = currentSha === undefined ? [] : callsFor(bank, record.filename);

    for (const call of record.calls) {
      const plan = planned.find((p) => p.unit === call.unit);
      const state = callState(call, plan, imageMatches, record.coordinates);
      const summary: CallSummary = {
        series,
        model: record.model,
        provider: record.provider,
        reasoningEffort: record.reasoningEffort,
        imageFidelity: record.imageFidelity,
        coordinates: record.coordinates,
        filename: record.filename,
        rep: record.rep,
        unit: call.unit,
        outcome: "ok",
        outdated: state === "outdated",
        usage: call.usage,
      };
      calls.push(summary);

      const target = byId.get(call.unit);
      if (state === "stale" || !target) {
        summary.outcome = "stale";
        continue;
      }
      if (call.status === "error" || !call.matches) {
        summary.outcome = "error";
        continue;
      }
      graded.push({
        series,
        filename: record.filename,
        rep: record.rep,
        targetId: target.id,
        kind: target.kind,
        control: record.filename === bank.control,
        grade: gradeCall(call.matches, boxesFor(target, record.filename)),
        candidates: call.matches,
        reasoning: call.reasoning ?? "",
      });
    }
  }
  return { graded, calls };
}
