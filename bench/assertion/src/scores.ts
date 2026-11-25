import type { Confidence } from "../../../src/types.js";
import { truthFor } from "./ground-truth.js";
import { computeSeriesMetrics, rankSeries, referenceRows, type SeriesIdentity } from "./metrics.js";
import type { LibraryLabel } from "./plan.js";
import type {
  CallSummary,
  FlipRole,
  GradedAnswer,
  PackedCell,
  Scores,
  StatementBank,
  Track,
} from "./types.js";

const TRACK_CODE = { batched: "b", verdict: "v", single: "s" } as const;
const TRACK_BY_CODE: Readonly<Record<PackedCell["t"], Track>> = {
  b: "batched",
  v: "verdict",
  s: "single",
};
const CONFIDENCE_CODE = { high: "h", medium: "m", low: "l" } as const;
const CONFIDENCE_BY_CODE: Readonly<Record<string, Confidence>> = {
  h: "high",
  m: "medium",
  l: "low",
};

/** Reasoning is kept for wrong answers only: it is what an audit reads, and it is most of the bytes. */
const MAX_REASONS_PER_CELL = 2;
const MAX_REASON_CHARS = 280;

function truncate(text: string): string {
  return text.length <= MAX_REASON_CHARS ? text : `${text.slice(0, MAX_REASON_CHARS - 1)}…`;
}

/**
 * Pack graded answers into one cell per (series, image, statement, track).
 * Ungraded answers are kept too, so the report can show how models answered a
 * skipped statement without it counting anywhere.
 */
export function packCells(
  bank: StatementBank,
  seriesOrder: readonly string[],
  answers: readonly GradedAnswer[],
): PackedCell[] {
  const seriesIndex = new Map(seriesOrder.map((s, i) => [s, i]));
  const fileIndex = new Map(bank.images.map((f, i) => [f, i]));
  const statementIndex = new Map(bank.statements.map((s, i) => [s.id, i]));

  const groups = new Map<string, { cell: PackedCell; answers: GradedAnswer[] }>();
  for (const answer of answers) {
    const s = seriesIndex.get(answer.series);
    const f = fileIndex.get(answer.filename);
    const q = statementIndex.get(answer.statementId);
    if (s === undefined || f === undefined || q === undefined) continue;
    const t = TRACK_CODE[answer.track];
    const key = `${s}|${f}|${q}|${t}`;
    const group = groups.get(key) ?? { cell: { s, f, q, t, a: "", c: "" }, answers: [] };
    group.answers.push(answer);
    groups.set(key, group);
  }

  return [...groups.values()]
    .map(({ cell, answers: cellAnswers }) => {
      const reps = Math.max(...cellAnswers.map((a) => a.rep));
      const verdicts: string[] = Array.from({ length: reps }, () => "-");
      const confidences: string[] = Array.from({ length: reps }, () => "?");
      for (const answer of cellAnswers) {
        verdicts[answer.rep - 1] = answer.answer ? "P" : "F";
        if (answer.confidence) confidences[answer.rep - 1] = CONFIDENCE_CODE[answer.confidence];
      }
      const wrong = cellAnswers
        .filter((a) => a.graded && !a.correct)
        .sort((a, b) => a.rep - b.rep)
        .slice(0, MAX_REASONS_PER_CELL)
        .map((a) => ({ r: a.rep, why: truncate(a.reasoning) }));
      return {
        ...cell,
        a: verdicts.join(""),
        c: confidences.join(""),
        ...(wrong.length > 0 ? { w: wrong } : {}),
      };
    })
    .sort((x, y) => x.s - y.s || x.f - y.f || x.q - y.q || x.t.localeCompare(y.t));
}

/** A packed cell, unpacked and joined with the bank's truth for it. */
export interface CellView {
  series: string;
  filename: string;
  statementId: string;
  track: Track;
  expected: boolean;
  graded: boolean;
  role: FlipRole | null;
  /** One entry per rep: the model's verdict, or null where that rep has no answer. */
  answers: (boolean | null)[];
  confidence: (Confidence | null)[];
  wrong: { rep: number; why: string }[];
}

/** How many reps answered, and how many of those were correct. */
export function tally(view: CellView): { correct: number; total: number; passes: number } {
  const given = view.answers.filter((a): a is boolean => a !== null);
  return {
    correct: given.filter((a) => a === view.expected).length,
    total: given.length,
    passes: given.filter((a) => a).length,
  };
}

/** Unpack every cell of a scores file. Truth comes from the bank stored in the same file. */
export function cellViews(scores: Scores): CellView[] {
  const views: CellView[] = [];
  for (const cell of scores.cells) {
    const series = scores.series[cell.s]?.series;
    const filename = scores.bank.images[cell.f];
    const statement = scores.bank.statements[cell.q];
    if (series === undefined || filename === undefined || !statement) continue;
    const truth = truthFor(statement, filename);
    views.push({
      series,
      filename,
      statementId: statement.id,
      track: TRACK_BY_CODE[cell.t],
      ...truth,
      answers: Array.from(cell.a, (ch) => (ch === "P" ? true : ch === "F" ? false : null)),
      confidence: Array.from(cell.c, (ch) => CONFIDENCE_BY_CODE[ch] ?? null),
      wrong: (cell.w ?? []).map((w) => ({ rep: w.r, why: w.why })),
    });
  }
  return views;
}

export interface ScoresInput {
  dataset: string;
  bank: StatementBank;
  library: LibraryLabel;
  answers: readonly GradedAnswer[];
  calls: readonly CallSummary[];
  generatedAt: string;
}

/** Everything the reports need, in one file small enough to commit. */
export function buildScores(input: ScoresInput): Scores {
  const identities = new Map<string, SeriesIdentity>();
  for (const call of input.calls) {
    if (call.outcome === "stale" || identities.has(call.series)) continue;
    identities.set(call.series, {
      series: call.series,
      model: call.model,
      provider: call.provider,
      reasoningEffort: call.reasoningEffort,
      imageFidelity: call.imageFidelity,
    });
  }
  const series = rankSeries(
    [...identities.values()].map((identity) =>
      computeSeriesMetrics(identity, input.bank, input.answers, input.calls),
    ),
  );
  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    dataset: input.dataset,
    libraryVersion: input.library.libraryVersion,
    libraryPromptHash: input.library.libraryPromptHash,
    bank: input.bank,
    series,
    references: referenceRows(input.bank),
    cells: packCells(
      input.bank,
      series.map((m) => m.series),
      input.answers,
    ),
    staleCalls: input.calls.filter((c) => c.outcome === "stale").length,
  };
}
