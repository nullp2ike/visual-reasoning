import { cellKey, computeSeriesMetrics, rankSeries } from "./metrics.js";
import type { LoadedTargets } from "./ground-truth.js";
import { libraryLabel } from "./plan.js";
import type {
  CallSummary,
  GradedCall,
  PackedCell,
  Scores,
  SeriesMetrics,
  Target,
} from "./types.js";

const MAX_REASON_CHARS = 280;

function truncate(text: string): string {
  const clean = text.replaceAll(/\s+/g, " ").trim();
  return clean.length <= MAX_REASON_CHARS ? clean : `${clean.slice(0, MAX_REASON_CHARS - 1)}…`;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(key(item)) ?? [];
    list.push(item);
    groups.set(key(item), list);
  }
  return groups;
}

/** Pack graded calls into one entry per (series, target, image), repeats in order. */
export function packCells(
  graded: readonly GradedCall[],
  series: readonly string[],
  loaded: LoadedTargets,
): PackedCell[] {
  const { bank } = loaded;
  const seriesIndex = new Map(series.map((s, i) => [s, i]));
  const targetIndex = new Map(bank.targets.map((t, i) => [t.id, i]));
  const fileIndex = new Map(bank.images.map((f, i) => [f, i]));
  const cells: PackedCell[] = [];
  const groups = groupBy(graded, (c) => `${c.series}\u0000${cellKey(c.filename, c.targetId)}`);
  for (const group of groups.values()) {
    const head = group[0];
    if (!head) continue;
    const s = seriesIndex.get(head.series);
    const t = targetIndex.get(head.targetId);
    const f = fileIndex.get(head.filename);
    if (s === undefined || t === undefined || f === undefined) continue;
    cells.push({
      s,
      t,
      f,
      reps: [...group]
        .sort((a, b) => a.rep - b.rep)
        .map((c) => ({
          n: c.rep,
          p: c.candidates.flatMap((m) => [m.x, m.y]),
          c: c.grade.correct ? (1 as const) : (0 as const),
          ...(c.grade.correct || c.reasoning === "" ? {} : { why: truncate(c.reasoning) }),
        })),
    });
  }
  return cells.sort((a, b) => a.s - b.s || a.f - b.f || a.t - b.t);
}

/** A packed cell with its indices resolved. */
export interface CellView {
  series: string;
  target: Target;
  filename: string;
  reps: { rep: number; points: { x: number; y: number }[]; correct: boolean; why?: string }[];
}

export function cellViews(scores: Scores): CellView[] {
  const views: CellView[] = [];
  for (const cell of scores.cells) {
    const series = scores.series[cell.s]?.series;
    const target = scores.bank.targets[cell.t];
    const filename = scores.bank.images[cell.f];
    if (series === undefined || !target || filename === undefined) continue;
    views.push({
      series,
      target,
      filename,
      reps: cell.reps.map((r) => {
        const points: { x: number; y: number }[] = [];
        for (let i = 0; i + 1 < r.p.length; i += 2) {
          points.push({ x: r.p[i] ?? 0, y: r.p[i + 1] ?? 0 });
        }
        return { rep: r.n, points, correct: r.c === 1, ...(r.why ? { why: r.why } : {}) };
      }),
    });
  }
  return views;
}

export interface ScoresInput {
  dataset: string;
  loaded: LoadedTargets;
  graded: readonly GradedCall[];
  calls: readonly CallSummary[];
  generatedAt: string;
}

/** Everything the reports need, from graded calls. Series with no usable call are left out. */
export function buildScores(input: ScoresInput): Scores {
  const { loaded } = input;
  const gradedBySeries = groupBy(input.graded, (c) => c.series);
  const usable = input.calls.filter((c) => c.outcome !== "stale");
  const metrics: SeriesMetrics[] = [];
  for (const [series, calls] of groupBy(usable, (c) => c.series)) {
    metrics.push(computeSeriesMetrics(loaded.bank, gradedBySeries.get(series) ?? [], calls));
  }
  const ranked = rankSeries(metrics);
  const imageSizes: Scores["imageSizes"] = {};
  for (const [file, size] of loaded.imageSizes) imageSizes[file] = size;
  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    dataset: input.dataset,
    libraryVersion: libraryLabel("normalized").libraryVersion,
    bank: loaded.bank,
    imageSizes,
    series: ranked,
    cells: packCells(
      input.graded,
      ranked.map((m) => m.series),
      loaded,
    ),
    staleCalls: input.calls.filter((c) => c.outcome === "stale").length,
  };
}
