import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Dataset } from "../../shared/dataset.js";
import { readJsonIfExists, runModelDir } from "../../shared/util.js";
import { callState } from "./grade.js";
import { locateResultsDir } from "./ground-truth.js";
import type { PlannedCall } from "./plan.js";
import { RunRecordSchema, type CallRecord, type Convention, type RunRecord } from "./types.js";

/** Root of the run records for a dataset. */
export function runsDir(dataset: Dataset): string {
  return join(locateResultsDir(dataset), "runs");
}

export interface RecordKey {
  model: string;
  coordinates: Convention;
  filename: string;
  rep: number;
}

/**
 * One record per (model, convention, image, rep), holding that cell's calls.
 * Keyed by the real filename: only image bytes and descriptions reach a model,
 * so a filename cannot leak an answer.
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
    key.coordinates,
    key.filename,
    `rep_${key.rep}.json`,
  );
}

export interface ResumeOptions {
  /** Re-run everything. */
  force?: boolean;
  /** Also re-run calls made under a different `locate()` prompt. */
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
  coordinates: Convention,
  options: ResumeOptions = {},
): { kept: CallRecord[]; pending: PlannedCall[] } {
  const kept: CallRecord[] = [];
  const pending: PlannedCall[] = [];
  const imageMatches = record?.imageSha256 === imageSha256;
  for (const call of planned) {
    const existing = record?.calls.find((c) => c.unit === call.unit);
    const state = existing ? callState(existing, call, imageMatches, coordinates) : "stale";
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
    for (const convention of await listDir(join(root, model))) {
      for (const image of await listDir(join(root, model, convention))) {
        const dir = join(root, model, convention, image);
        for (const file of (await listDir(dir)).filter((f) => f.endsWith(".json"))) {
          const parsed = RunRecordSchema.safeParse(await readJsonIfExists(join(dir, file)));
          if (parsed.success) records.push(parsed.data);
          else
            console.warn(
              `Skipping unparseable run record: ${join(model, convention, image, file)}`,
            );
        }
      }
    }
  }
  return records;
}
