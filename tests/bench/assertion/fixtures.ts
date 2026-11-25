import { gradeRecords } from "../../../bench/assertion/src/grade.js";
import { truthFor, type LoadedBank } from "../../../bench/assertion/src/ground-truth.js";
import { planCells, type LibraryLabel } from "../../../bench/assertion/src/plan.js";
import { buildScores } from "../../../bench/assertion/src/scores.js";
import type {
  BankStatement,
  CallAnswer,
  RunRecord,
  Scores,
  StatementBank,
  Track,
} from "../../../bench/assertion/src/types.js";

export const LIBRARY: LibraryLabel = { libraryVersion: "1.0.0", libraryPromptHash: "prompt-v1" };

/** Wrap a bank with made-up image hashes, as `loadBank` would return it. */
export function loaded(bank: StatementBank): LoadedBank {
  return { bank, imageSha256: new Map(bank.images.map((file) => [file, `sha-${file}`])) };
}

/** How a synthetic model answers one statement on one image, for one rep. */
export type Policy = (
  statement: BankStatement,
  filename: string,
  rep: number,
  track: Track,
) => boolean;

/** Answers every statement correctly. */
export const oracle: Policy = (statement, filename) => truthFor(statement, filename).expected;
/** Answers every image as if it were the clean control. */
export const ignoresDefect: Policy = (statement) => statement.default;
export const alwaysPass: Policy = () => true;
export const alwaysFail: Policy = () => false;

export interface SynthOptions {
  model?: string;
  tracks?: readonly Track[];
  reps?: Partial<Record<Track, number>>;
  confidence?: (
    statement: BankStatement,
    filename: string,
    rep: number,
  ) => CallAnswer["confidence"];
  durationSeconds?: number;
  estimatedCost?: number;
}

/**
 * The run records a sweep would leave for a model that answers by `policy`:
 * one record per planned cell, every call succeeding.
 */
export function synthRecords(
  bank: StatementBank,
  policy: Policy,
  options: SynthOptions = {},
): RunRecord[] {
  const byId = new Map(bank.statements.map((s) => [s.id, s]));
  const cells = planCells(bank, {
    tracks: options.tracks ?? ["batched", "verdict", "single"],
    reps: { batched: 2, verdict: 2, single: 1, ...options.reps },
  });
  return cells.map((cell) => ({
    schemaVersion: 1,
    model: options.model ?? "model-x",
    provider: "openai",
    filename: cell.filename,
    imageSha256: `sha-${cell.filename}`,
    track: cell.track,
    rep: cell.rep,
    reasoningEffort: "medium",
    imageFidelity: "auto",
    maxTokens: 8192,
    calls: cell.calls.map((call) => ({
      ...call,
      ...LIBRARY,
      timestamp: "2026-11-18T00:00:00.000Z",
      status: "ok",
      answers: call.statementIds.map((id, index) => {
        const statement = byId.get(id)!;
        return {
          statement: call.statements[index]!,
          pass: policy(statement, cell.filename, cell.rep, cell.track),
          reasoning: `reasoning for ${id} on ${cell.filename} rep ${cell.rep}`,
          confidence: options.confidence?.(statement, cell.filename, cell.rep),
        };
      }),
      usage: {
        inputTokens: 1000,
        outputTokens: 200,
        durationSeconds: options.durationSeconds ?? 2,
        estimatedCost: options.estimatedCost ?? 0.01,
      },
    })),
  }));
}

export function statement(
  partial: Partial<BankStatement> & Pick<BankStatement, "id">,
): BankStatement {
  return {
    category: "element-displayed",
    batch: 1,
    statement: `Statement ${partial.id}`,
    default: true,
    flips: [],
    skip: [],
    ...partial,
  };
}

/**
 * A small valid bank: a control, two defect images, two batches that each mix
 * true and false answers on every image, and a page verdict sent alone.
 */
export function makeBank(overrides: Partial<StatementBank> = {}): StatementBank {
  return {
    schemaVersion: 1,
    revision: 1,
    control: "clean.png",
    images: ["clean.png", "bug_a.png", "bug_b.png"],
    soloInstructions: ["Clipped carousel items are a feature."],
    statements: [
      statement({ id: "logo", flips: [{ file: "bug_a.png", role: "primary" }] }),
      statement({ id: "title", category: "text-correct" }),
      statement({ id: "cart", category: "near-miss", default: false }),
      statement({ id: "button", batch: 2, flips: [{ file: "bug_b.png", role: "primary" }] }),
      statement({
        id: "spinner",
        batch: 2,
        category: "no-errors",
        default: false,
        flips: [{ file: "bug_a.png", role: "primary" }],
      }),
      statement({ id: "header", batch: 2, category: "text-correct" }),
      statement({ id: "footer", batch: 2, category: "near-miss", default: false }),
      statement({
        id: "verdict",
        batch: null,
        category: "page-verdict",
        flips: [
          { file: "bug_a.png", role: "primary" },
          { file: "bug_b.png", role: "primary" },
        ],
      }),
    ],
    ...overrides,
  };
}

/** Scores for synthetic models, each answering by its policy. */
export function scoresFor(
  models: readonly { model: string; policy: Policy; options?: SynthOptions }[],
  bank: StatementBank = makeBank(),
): Scores {
  const records = models.flatMap(({ model, policy, options }) =>
    synthRecords(bank, policy, { ...options, model }),
  );
  const { answers, calls } = gradeRecords(records, loaded(bank), LIBRARY);
  return buildScores({
    dataset: "tmp",
    bank,
    library: LIBRARY,
    answers,
    calls,
    generatedAt: "2026-11-18T00:00:00.000Z",
  });
}
