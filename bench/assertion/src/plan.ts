import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod/v3";
import { buildCheckPrompt } from "../../../src/core/prompt.js";
import { BENCH_DIR } from "../../shared/dataset.js";
import { sha256 } from "../../shared/util.js";
import { batchNumbers, defectImages, truthFor } from "./ground-truth.js";
import type { BankStatement, StatementBank, Track } from "./types.js";

/** One `check()` call: the statements to send, in order, and what identifies them. */
export interface PlannedCall {
  /** `b<N>` for a batch, otherwise the id of the one statement sent. */
  unit: string;
  statementIds: string[];
  statements: string[];
  instructions: string[];
  statementsHash: string;
}

/** One run record's worth of work: every call for an image, track and rep. */
export interface PlannedCell {
  filename: string;
  track: Track;
  rep: number;
  calls: PlannedCall[];
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Identity of a call's content. Order-independent, because the order rotates
 * per rep; it covers ids, texts and instructions, so rewording one statement
 * stales the calls that carry it and nothing else.
 */
export function statementsHash(
  statements: readonly Pick<BankStatement, "id" | "statement">[],
  instructions: readonly string[],
): string {
  const pairs = statements
    .map((s) => [s.id, s.statement] as const)
    .sort((a, b) => compare(a[0], b[0]));
  return sha256(JSON.stringify({ statements: pairs, instructions }));
}

/**
 * The order a rep sends its statements in. Derived from a hash so it carries no
 * hint about the expected answers, and from the rep so each statement meets
 * different neighbours and positions across reps.
 */
export function orderForRep(statements: readonly BankStatement[], rep: number): BankStatement[] {
  return statements
    .map((s) => ({ s, key: sha256(`${s.id}:${rep}`) }))
    .sort((a, b) => compare(a.key, b.key))
    .map((entry) => entry.s);
}

function plannedCall(
  unit: string,
  statements: readonly BankStatement[],
  instructions: readonly string[],
): PlannedCall {
  return {
    unit,
    statementIds: statements.map((s) => s.id),
    statements: statements.map((s) => s.statement),
    instructions: [...instructions],
    statementsHash: statementsHash(statements, instructions),
  };
}

/** Batched track: one call per batch. The same bank goes to every image. */
export function batchedCalls(bank: StatementBank, rep: number): PlannedCall[] {
  return batchNumbers(bank).map((batch) =>
    plannedCall(
      `b${batch}`,
      orderForRep(
        bank.statements.filter((s) => s.batch === batch),
        rep,
      ),
      [],
    ),
  );
}

/**
 * Verdict track: each statement with no batch, alone. Kept out of the batches
 * because concrete statements beside it would act as a checklist pointing at
 * the defect.
 */
export function verdictCalls(bank: StatementBank): PlannedCall[] {
  return bank.statements
    .filter((s) => s.batch === null)
    .map((s) => plannedCall(s.id, [s], bank.soloInstructions));
}

/** Statements the single track re-asks alone: batched ones a seeded defect flips. */
export function singleStatements(bank: StatementBank): BankStatement[] {
  return bank.statements.filter(
    (s) => s.batch !== null && s.flips.some((f) => f.role === "primary"),
  );
}

/**
 * The images a statement is re-asked on, alone: where a defect flips it, the
 * control, and one other defect image picked by hash. The last two are the
 * unflipped cells the flipped ones are compared against.
 */
export function singleImagesFor(bank: StatementBank, statement: BankStatement): string[] {
  const flipped = statement.flips.filter((f) => f.role === "primary").map((f) => f.file);
  const others = defectImages(bank)
    .filter((file) => {
      const truth = truthFor(statement, file);
      return truth.graded && truth.role === null;
    })
    .map((file) => ({ file, key: sha256(`${statement.id}:${file}`) }))
    .sort((a, b) => compare(a.key, b.key));
  const chosen = new Set([...flipped, bank.control]);
  const other = others[0];
  if (other) chosen.add(other.file);
  return bank.images.filter((file) => chosen.has(file));
}

/** Single track: the calls one image gets, one statement each. */
export function singleCalls(bank: StatementBank, filename: string): PlannedCall[] {
  return singleStatements(bank)
    .filter((s) => singleImagesFor(bank, s).includes(filename))
    .sort((a, b) => compare(a.id, b.id))
    .map((s) => plannedCall(s.id, [s], []));
}

/** The calls a run record for this image, track and rep should hold. */
export function callsFor(
  bank: StatementBank,
  track: Track,
  filename: string,
  rep: number,
): PlannedCall[] {
  if (track === "batched") return batchedCalls(bank, rep);
  if (track === "verdict") return verdictCalls(bank);
  return singleCalls(bank, filename);
}

export interface PlanOptions {
  tracks: readonly Track[];
  reps: Readonly<Record<Track, number>>;
  /** Restrict to these images; every image in the bank when omitted. */
  images?: readonly string[];
}

/** Every cell a sweep covers for one model. Cells with no calls are left out. */
export function planCells(bank: StatementBank, options: PlanOptions): PlannedCell[] {
  const images = bank.images.filter((file) => !options.images || options.images.includes(file));
  const cells: PlannedCell[] = [];
  for (const track of options.tracks) {
    for (const filename of images) {
      for (let rep = 1; rep <= options.reps[track]; rep++) {
        const calls = callsFor(bank, track, filename, rep);
        if (calls.length > 0) cells.push({ filename, track, rep, calls });
      }
    }
  }
  return cells;
}

/**
 * Identifies the library build a call ran under. A label, never a reason to
 * discard a call: a changed prompt hash marks a call outdated, and the version
 * is kept for the record.
 */
export interface LibraryLabel {
  libraryVersion: string;
  libraryPromptHash: string;
}

/** A statement no bank would contain, so the hash depends on the prompt template alone. */
const SENTINEL_STATEMENT = "§";

let cachedLabel: LibraryLabel | undefined;

/**
 * The current library version and a hash of its `check()` prompt template. The
 * version is recorded because behaviour can change without the prompt changing
 * (a response-schema fix, for one), so a record should say which build made it.
 */
export function libraryLabel(): LibraryLabel {
  if (cachedLabel) return cachedLabel;
  const pkg = z
    .object({ version: z.string() })
    .parse(JSON.parse(readFileSync(join(BENCH_DIR, "..", "package.json"), "utf8")));
  cachedLabel = {
    libraryVersion: pkg.version,
    libraryPromptHash: sha256(buildCheckPrompt([SENTINEL_STATEMENT])),
  };
  return cachedLabel;
}
