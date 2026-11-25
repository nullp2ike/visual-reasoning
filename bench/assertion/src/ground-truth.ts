import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  assertDatasetHasFile,
  datasetFrom,
  listDatasetIds,
  type Dataset,
} from "../../shared/dataset.js";
import { sha256 } from "../../shared/util.js";
import { assertionBenchConfig } from "../assertion.config.js";
import { normaliseStatement } from "./match.js";
import {
  StatementBankSchema,
  type BankStatement,
  type FlipRole,
  type StatementBank,
} from "./types.js";

/** The ground-truth file a dataset must carry to be usable by this benchmark. */
export const ASSERTIONS_FILE = "assertions.json";

export interface Truth {
  /** What a correct answer to the statement is on this image. */
  expected: boolean;
  /** False where the bank skips the statement on this image. */
  graded: boolean;
  /** Set where this image's seeded defect changes the statement's truth. */
  role: FlipRole | null;
}

/** The truth of one statement on one image: its default, unless the image flips it. */
export function truthFor(statement: BankStatement, file: string): Truth {
  const flip = statement.flips.find((f) => f.file === file);
  return {
    expected: flip ? !statement.default : statement.default,
    graded: !statement.skip.some((s) => s.file === file),
    role: flip?.role ?? null,
  };
}

/** Batch numbers in use, ascending. */
export function batchNumbers(bank: StatementBank): number[] {
  const numbers = new Set<number>();
  for (const s of bank.statements) if (s.batch !== null) numbers.add(s.batch);
  return [...numbers].sort((a, b) => a - b);
}

/** Images carrying a seeded defect: every image except the control. */
export function defectImages(bank: StatementBank): string[] {
  return bank.images.filter((file) => file !== bank.control);
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

/**
 * Everything wrong with a bank that Zod's shape check cannot see. Each rule
 * closes a way the benchmark could quietly measure the wrong thing; an empty
 * list means the bank is usable.
 */
export function bankProblems(bank: StatementBank): string[] {
  const problems: string[] = [];
  const images = new Set(bank.images);

  for (const file of duplicates(bank.images)) problems.push(`image listed twice: ${file}`);
  if (!images.has(bank.control)) {
    problems.push(`control "${bank.control}" is not in images`);
  }
  for (const id of duplicates(bank.statements.map((s) => s.id))) {
    problems.push(`statement id used twice: ${id}`);
  }
  // Answers are matched back to statements by normalised text, so two
  // statements that collapse to the same text could not be told apart.
  for (const text of duplicates(bank.statements.map((s) => normaliseStatement(s.statement)))) {
    const ids = bank.statements
      .filter((s) => normaliseStatement(s.statement) === text)
      .map((s) => s.id);
    problems.push(`statements read the same once normalised: ${ids.join(", ")}`);
  }

  for (const s of bank.statements) {
    const flipFiles = s.flips.map((f) => f.file);
    const skipFiles = s.skip.map((f) => f.file);
    for (const file of [...flipFiles, ...skipFiles]) {
      if (!images.has(file)) problems.push(`${s.id}: unknown image "${file}"`);
    }
    for (const file of duplicates(flipFiles)) problems.push(`${s.id}: flips lists ${file} twice`);
    for (const file of duplicates(skipFiles)) problems.push(`${s.id}: skip lists ${file} twice`);
    for (const file of flipFiles.filter((f) => skipFiles.includes(f))) {
      problems.push(`${s.id}: ${file} is in both flips and skip`);
    }
    // `default` is defined as the truth on the control.
    if (flipFiles.includes(bank.control)) {
      problems.push(`${s.id}: the control cannot be flipped; change "default" instead`);
    }
  }

  const batched = bank.statements.filter((s) => s.batch !== null);
  for (const file of defectImages(bank)) {
    const primaries = batched.filter((s) =>
      s.flips.some((f) => f.file === file && f.role === "primary"),
    );
    // Without one, the image contributes nothing to defect detection.
    if (primaries.length === 0) {
      problems.push(`${file}: no batched statement has a primary flip for this image`);
    }
    // Two statements about the same defect in one call would hint at each other.
    for (const batch of duplicates(primaries.map((s) => String(s.batch)))) {
      const ids = primaries.filter((s) => String(s.batch) === batch).map((s) => s.id);
      problems.push(`${file}: primary flips share batch ${batch}: ${ids.join(", ")}`);
    }
  }

  // A call whose answers are all the same can be passed without reading the image.
  for (const batch of batchNumbers(bank)) {
    const members = batched.filter((s) => s.batch === batch);
    for (const file of bank.images) {
      const expected = new Set(
        members
          .map((s) => truthFor(s, file))
          .filter((t) => t.graded)
          .map((t) => t.expected),
      );
      if (expected.size < 2) {
        problems.push(`batch ${batch} on ${file}: every graded statement expects the same answer`);
      }
    }
  }

  return problems;
}

/** Parse and validate a bank, failing with every problem at once. */
export function parseBank(raw: unknown): StatementBank {
  const parsed = StatementBankSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid ${ASSERTIONS_FILE}:\n- ${issues.join("\n- ")}`);
  }
  const problems = bankProblems(parsed.data);
  if (problems.length > 0) {
    throw new Error(`Invalid ${ASSERTIONS_FILE}:\n- ${problems.join("\n- ")}`);
  }
  return parsed.data;
}

export interface LoadedBank {
  bank: StatementBank;
  /** sha256 of each image's bytes, by filename. */
  imageSha256: ReadonlyMap<string, string>;
}

/** Load a dataset's bank and hash its images, failing if a listed image is missing. */
export async function loadBank(datasetDir: string): Promise<LoadedBank> {
  const path = join(datasetDir, ASSERTIONS_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read ${path}: ${reason}`);
  }
  const bank = parseBank(raw);

  const missing = bank.images.filter((file) => !existsSync(join(datasetDir, file)));
  if (missing.length > 0) {
    throw new Error(
      `${ASSERTIONS_FILE} lists image(s) not in ${datasetDir}: ${missing.join(", ")}`,
    );
  }
  const imageSha256 = new Map<string, string>();
  for (const file of bank.images) {
    imageSha256.set(file, sha256(await readFile(join(datasetDir, file))));
  }
  return { bank, imageSha256 };
}

/**
 * Pick the dataset for an assertion run: `--dataset` if given, else this
 * benchmark's own default. `BENCH_DATASET` is ignored on purpose.
 */
export function resolveAssertionDataset(explicit?: string): Dataset {
  return assertDatasetHasFile(
    datasetFrom(explicit ?? assertionBenchConfig.dataset),
    ASSERTIONS_FILE,
  );
}

/** Where every assertion-bench artifact for a dataset lands: results/<dataset>/assertion/. */
export function assertionResultsDir(dataset: Dataset): string {
  return join(dataset.resultsDir, "assertion");
}

/** Datasets on disk that carry an assertions file. */
export function listAssertionDatasetIds(): string[] {
  return listDatasetIds(ASSERTIONS_FILE);
}
