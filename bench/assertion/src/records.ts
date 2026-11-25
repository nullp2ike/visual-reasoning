import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Dataset } from "../../shared/dataset.js";
import { readJsonIfExists, runModelDir } from "../../shared/util.js";
import { assertionResultsDir } from "./ground-truth.js";
import type { LibraryLabel, PlannedCall } from "./plan.js";
import { RunRecordSchema, type CallRecord, type RunRecord, type Track } from "./types.js";

/** Root of the run records for a dataset. */
export function runsDir(dataset: Dataset): string {
  return join(assertionResultsDir(dataset), "runs");
}

export interface RecordKey {
  model: string;
  filename: string;
  track: Track;
  rep: number;
}

/**
 * One record per (model, image, track, rep), holding that cell's calls. Keyed by
 * the real filename: only image bytes and statement texts reach a model, so a
 * filename cannot leak an answer.
 */
export function recordPath(
  dataset: Dataset,
  key: RecordKey,
  reasoningEffort: string,
  imageFidelity: string,
): string {
  return join(
    runsDir(dataset),
    runModelDir(key.model, reasoningEffort, imageFidelity),
    key.filename,
    `${key.track}-rep_${key.rep}.json`,
  );
}

/**
 * - `current`: produced from the same statements, image and `check()` prompt as now.
 * - `outdated`: same statements and image, but a different `check()` prompt.
 *   Still graded; a library edit must not empty the leaderboard.
 * - `stale`: the statements or the image changed. Not graded, and re-run.
 */
export type CallState = "current" | "outdated" | "stale";

export function callState(
  call: CallRecord,
  planned: PlannedCall | undefined,
  imageMatches: boolean,
  library: LibraryLabel,
): CallState {
  if (!planned || !imageMatches || call.statementsHash !== planned.statementsHash) return "stale";
  // The version is recorded with each call but does not decide this: it changes
  // on every release, and a flag that is always raised says nothing.
  return call.libraryPromptHash === library.libraryPromptHash ? "current" : "outdated";
}

export interface ResumeOptions {
  /** Re-run everything. */
  force?: boolean;
  /** Also re-run calls made under a different `check()` prompt. */
  refreshOutdated?: boolean;
}

/**
 * Split a cell's planned calls into those an existing record already answers
 * and those still to run. A failed call is always pending, so it is retried
 * without redoing its siblings.
 */
export function resumeCell(
  record: RunRecord | undefined,
  planned: readonly PlannedCall[],
  imageSha256: string,
  library: LibraryLabel,
  options: ResumeOptions = {},
): { kept: CallRecord[]; pending: PlannedCall[] } {
  const kept: CallRecord[] = [];
  const pending: PlannedCall[] = [];
  const imageMatches = record?.imageSha256 === imageSha256;
  for (const call of planned) {
    const existing = record?.calls.find((c) => c.unit === call.unit);
    const state = existing ? callState(existing, call, imageMatches, library) : "stale";
    const usable =
      !options.force &&
      existing?.status === "ok" &&
      (state === "current" || (state === "outdated" && !options.refreshOutdated));
    if (usable) kept.push(existing);
    else pending.push(call);
  }
  return { kept, pending };
}

async function listDir(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
}

/** Load every run record on disk for a dataset, skipping any that no longer parse. */
export async function loadRecords(dataset: Dataset): Promise<RunRecord[]> {
  const root = runsDir(dataset);
  const records: RunRecord[] = [];
  for (const model of await listDir(root)) {
    for (const image of await listDir(join(root, model))) {
      const files = (await listDir(join(root, model, image))).filter((f) => f.endsWith(".json"));
      for (const file of files) {
        const parsed = RunRecordSchema.safeParse(
          await readJsonIfExists(join(root, model, image, file)),
        );
        if (parsed.success) records.push(parsed.data);
        else console.warn(`Skipping unparseable run record: ${model}/${image}/${file}`);
      }
    }
  }
  return records;
}
