import "dotenv/config";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { visualAI } from "../../../src/index.js";
import type { VisualAIClient } from "../../../src/index.js";
import { calculateCost } from "../../../src/core/pricing.js";
import {
  ImageDetail,
  type ImageDetailLevel,
  ReasoningEffort,
  type ReasoningEffortLevel,
} from "../../../src/constants.js";
import type { ProviderName } from "../../../src/types.js";
import type { Dataset } from "../../shared/dataset.js";
import {
  atomicWriteJson,
  inferProvider,
  readJsonIfExists,
  retryWithBackoff,
  runPool,
} from "../../shared/util.js";
import { assertionBenchConfig } from "../assertion.config.js";
import { isFatalForProvider, isTransient } from "./failures.js";
import { defectImages, loadBank, resolveAssertionDataset } from "./ground-truth.js";
import {
  libraryLabel,
  planCells,
  type LibraryLabel,
  type PlannedCall,
  type PlannedCell,
} from "./plan.js";
import { recordPath, resumeCell, runsDir } from "./records.js";
import { RunRecordSchema, TRACKS, type CallRecord, type RunRecord, type Track } from "./types.js";

const REASONING_EFFORTS = Object.values(ReasoningEffort);
const IMAGE_FIDELITIES = Object.values(ImageDetail);

function isReasoningEffort(value: string): value is ReasoningEffortLevel {
  return (REASONING_EFFORTS as readonly string[]).includes(value);
}

function isImageFidelity(value: string): value is ImageDetailLevel {
  return (IMAGE_FIDELITIES as readonly string[]).includes(value);
}

function isTrack(value: string): value is Track {
  return (TRACKS as readonly string[]).includes(value);
}

function positiveInt(flag: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid --${flag} "${raw}" (positive integer)`);
  }
  return value;
}

function list(raw: string | undefined): string[] | undefined {
  return raw
    ?.split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

const API_KEY_ENV: Record<ProviderName, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GOOGLE_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

// Rough per-call token guesses, for the pre-sweep cost estimate only: the
// screenshot and prompt template, then one verdict with reasoning per statement.
const ESTIMATE_INPUT_BASE = 2000;
const ESTIMATE_INPUT_PER_STATEMENT = 40;
const ESTIMATE_OUTPUT_BASE = 250;
const ESTIMATE_OUTPUT_PER_STATEMENT = 90;

/** A cell with calls still to run, and the finished calls it must keep. */
interface Work {
  model: string;
  provider: ProviderName;
  cell: PlannedCell;
  kept: CallRecord[];
  pending: PlannedCall[];
}

function estimateCost(work: readonly Work[]): number | undefined {
  let total = 0;
  let pricedCalls = 0;
  let calls = 0;
  for (const item of work) {
    for (const call of item.pending) {
      calls++;
      const statements = call.statements.length;
      const cost = calculateCost(
        item.provider,
        item.model,
        ESTIMATE_INPUT_BASE + ESTIMATE_INPUT_PER_STATEMENT * statements,
        ESTIMATE_OUTPUT_BASE + ESTIMATE_OUTPUT_PER_STATEMENT * statements,
      );
      if (cost !== undefined) {
        total += cost;
        pricedCalls++;
      }
    }
  }
  // Scale up for models with no pricing entry rather than reporting them as free.
  return pricedCalls > 0 ? total * (calls / pricedCalls) : undefined;
}

async function confirmSweep(calls: number, estimate: number | undefined): Promise<boolean> {
  const estimateText = estimate === undefined ? "unknown" : `~$${estimate.toFixed(2)}`;
  console.log(`About to make ${calls} model call(s) (estimated cost ${estimateText}).`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question("Proceed? [y/N] ");
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

interface RunContext {
  dataset: Dataset;
  effort: ReasoningEffortLevel;
  fidelity: ImageDetailLevel;
  library: LibraryLabel;
}

async function executeCall(
  client: VisualAIClient,
  imageBytes: Buffer,
  call: PlannedCall,
  library: LibraryLabel,
  label: string,
): Promise<CallRecord> {
  const base = { ...call, ...library, timestamp: new Date().toISOString() };
  try {
    const result = await retryWithBackoff(
      () =>
        client.check(
          imageBytes,
          [...call.statements],
          call.instructions.length > 0 ? { instructions: call.instructions } : undefined,
        ),
      {
        maxAttempts: assertionBenchConfig.maxAttempts,
        isRetryable: isTransient,
        onRetry: (error, attempt, delayMs) => {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(
            `  retry ${attempt}/${assertionBenchConfig.maxAttempts - 1} for ${label} (${call.unit}) in ${Math.round(delayMs / 1000)}s: ${message}`,
          );
        },
      },
    );
    return {
      ...base,
      status: "ok",
      // Only what grading reads: the overall verdict and issue list are derived
      // from these and would double the size of every record.
      answers: result.statements.map((s) => ({
        statement: s.statement,
        pass: s.pass,
        reasoning: s.reasoning,
        confidence: s.confidence,
      })),
      usage: result.usage,
    };
  } catch (error) {
    // Nothing else sent to this provider can succeed: stop it rather than record a failure.
    if (isFatalForProvider(error)) throw error;
    const err = error instanceof Error ? error : new Error(String(error));
    return {
      ...base,
      status: "error",
      error: { name: err.name, message: err.message, attempts: assertionBenchConfig.maxAttempts },
    };
  }
}

async function executeWork(
  work: Work,
  client: VisualAIClient,
  imageBytes: Buffer,
  imageSha256: string,
  context: RunContext,
): Promise<RunRecord> {
  const { cell, model } = work;
  const label = `${model}/${cell.filename}/${cell.track}-rep_${cell.rep}`;
  const fresh: CallRecord[] = [];
  // One at a time: the provider pool already runs several cells at once.
  for (const call of work.pending) {
    fresh.push(await executeCall(client, imageBytes, call, context.library, label));
  }
  const byUnit = new Map([...work.kept, ...fresh].map((c) => [c.unit, c]));
  const calls = cell.calls
    .map((planned) => byUnit.get(planned.unit))
    .filter((c): c is CallRecord => c !== undefined);
  return {
    schemaVersion: 1,
    model,
    provider: work.provider,
    filename: cell.filename,
    imageSha256,
    track: cell.track,
    rep: cell.rep,
    reasoningEffort: context.effort,
    imageFidelity: context.fidelity,
    maxTokens: assertionBenchConfig.maxTokens,
    calls,
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dataset: { type: "string" },
      models: { type: "string" },
      images: { type: "string" },
      track: { type: "string" },
      reps: { type: "string" },
      "single-reps": { type: "string" },
      effort: { type: "string" },
      fidelity: { type: "string" },
      concurrency: { type: "string" },
      "refresh-outdated": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
    },
  });

  const dataset = resolveAssertionDataset(values.dataset);
  console.log(`Dataset: ${dataset.id} (${dataset.dir})`);

  const effort = values.effort ?? assertionBenchConfig.reasoningEffort;
  if (!isReasoningEffort(effort)) {
    throw new Error(
      `Invalid --effort "${effort}". Valid efforts: ${REASONING_EFFORTS.join(", ")}.`,
    );
  }
  const fidelity = values.fidelity ?? assertionBenchConfig.imageFidelity;
  if (!isImageFidelity(fidelity)) {
    throw new Error(
      `Invalid --fidelity "${fidelity}". Valid fidelities: ${IMAGE_FIDELITIES.join(", ")}.`,
    );
  }
  const concurrency = positiveInt(
    "concurrency",
    values.concurrency,
    assertionBenchConfig.concurrencyPerProvider,
  );
  const repeats = positiveInt("reps", values.reps, assertionBenchConfig.repeats);
  const singleRepeats = positiveInt(
    "single-reps",
    values["single-reps"],
    assertionBenchConfig.singleRepeats,
  );

  const tracks = list(values.track) ?? [...TRACKS];
  const unknownTracks = tracks.filter((t) => !isTrack(t));
  if (unknownTracks.length > 0) {
    throw new Error(`Invalid --track "${unknownTracks.join(",")}". Valid: ${TRACKS.join(", ")}.`);
  }

  const { bank, imageSha256 } = await loadBank(dataset.dir);
  const imageFilter = list(values.images);
  const unknownImages = (imageFilter ?? []).filter((file) => !bank.images.includes(file));
  if (unknownImages.length > 0) {
    throw new Error(
      `--images names file(s) not in the bank: ${unknownImages.join(", ")}. ` +
        `Available: ${bank.images.join(", ")}.`,
    );
  }

  // `--models` selects models outright rather than filtering the roster, as in
  // discovery:run: the roster is the default set, not an allowlist.
  const models = list(values.models) ?? [...assertionBenchConfig.models];
  if (models.length === 0) throw new Error("No models selected");

  const library = libraryLabel();
  const context: RunContext = { dataset, effort, fidelity, library };
  const cells = planCells(bank, {
    tracks: tracks.filter(isTrack),
    reps: { batched: repeats, verdict: repeats, single: singleRepeats },
    images: imageFilter,
  });

  const batched = bank.statements.filter((s) => s.batch !== null).length;
  console.log(
    `Bank revision ${bank.revision}: ${bank.statements.length} statement(s) (${batched} batched), ` +
      `${bank.images.length} image(s), ${defectImages(bank).length} with a seeded defect.`,
  );
  console.log(
    `Library: ${library.libraryVersion} (prompt ${library.libraryPromptHash.slice(0, 12)})`,
  );
  console.log(`Reasoning effort: ${effort} · image fidelity: ${fidelity}`);

  const work: Work[] = [];
  for (const model of models) {
    const provider = inferProvider(model);
    const planned: Record<Track, number> = { batched: 0, verdict: 0, single: 0 };
    const pending: Record<Track, number> = { batched: 0, verdict: 0, single: 0 };
    for (const cell of cells) {
      const sha = imageSha256.get(cell.filename);
      if (sha === undefined) throw new Error(`Internal: no hash for ${cell.filename}`);
      const key = { model, filename: cell.filename, track: cell.track, rep: cell.rep };
      const existing = RunRecordSchema.safeParse(
        await readJsonIfExists(recordPath(dataset, key, effort, fidelity)),
      );
      const resume = resumeCell(
        existing.success ? existing.data : undefined,
        cell.calls,
        sha,
        library,
        {
          force: values.force,
          refreshOutdated: values["refresh-outdated"],
        },
      );
      planned[cell.track] += cell.calls.length;
      pending[cell.track] += resume.pending.length;
      if (resume.pending.length > 0) work.push({ model, provider, cell, ...resume });
    }
    console.log(
      `${model}: ` +
        TRACKS.filter((t) => planned[t] > 0)
          .map((t) => `${t} ${pending[t]}/${planned[t]} call(s) to run`)
          .join(", "),
    );
  }

  const totalCalls = work.reduce((sum, item) => sum + item.pending.length, 0);
  const estimate = estimateCost(work);
  if (totalCalls === 0) {
    console.log("Nothing to run.");
    return;
  }
  if (values["dry-run"]) {
    console.log(
      `Dry run: ${totalCalls} call(s) would be made (estimated cost ${estimate === undefined ? "unknown" : `~$${estimate.toFixed(2)}`}).`,
    );
    return;
  }

  for (const provider of new Set(work.map((item) => item.provider))) {
    const envVar = API_KEY_ENV[provider];
    if (!process.env[envVar]) {
      throw new Error(
        `Missing ${envVar} for provider "${provider}". Set it or filter models with --models.`,
      );
    }
  }
  if (!values.yes && !(await confirmSweep(totalCalls, estimate))) {
    console.log("Aborted.");
    return;
  }

  // Only the bytes reach a model. Filenames name the seeded defect, so they must not.
  const imageBytes = new Map<string, Buffer>();
  for (const file of bank.images) {
    imageBytes.set(file, await readFile(join(dataset.dir, file)));
  }
  const clients = new Map<string, VisualAIClient>();
  for (const model of models) {
    clients.set(
      model,
      visualAI({
        model,
        reasoningEffort: effort,
        imageDetail: fidelity,
        maxTokens: assertionBenchConfig.maxTokens,
      }),
    );
  }

  let completed = 0;
  let failedCalls = 0;
  const byProvider = new Map<ProviderName, Work[]>();
  for (const item of work) {
    const items = byProvider.get(item.provider) ?? [];
    items.push(item);
    byProvider.set(item.provider, items);
  }

  const abortedProviders = new Set<ProviderName>();
  const pools = [...byProvider.entries()].map(([provider, items]) => {
    const tasks = items.map((item) => async () => {
      if (abortedProviders.has(provider)) return;
      const client = clients.get(item.model);
      const bytes = imageBytes.get(item.cell.filename);
      const sha = imageSha256.get(item.cell.filename);
      if (!client || !bytes || sha === undefined) {
        throw new Error(
          `Internal: missing client or image for ${item.model}/${item.cell.filename}`,
        );
      }
      let record: RunRecord;
      try {
        record = await executeWork(item, client, bytes, sha, context);
      } catch (error) {
        abortedProviders.add(provider);
        throw error;
      }
      const { cell } = item;
      await atomicWriteJson(
        recordPath(
          dataset,
          { model: item.model, filename: cell.filename, track: cell.track, rep: cell.rep },
          effort,
          fidelity,
        ),
        record,
      );
      completed++;
      const ran = record.calls.filter((c) => item.pending.some((p) => p.unit === c.unit));
      const errors = ran.filter((c) => c.status === "error");
      failedCalls += errors.length;
      const cost = ran.reduce(
        (sum, c) => sum + (c.usage?.reportedCost ?? c.usage?.estimatedCost ?? 0),
        0,
      );
      const seconds = ran.reduce((sum, c) => sum + (c.usage?.durationSeconds ?? 0), 0);
      const prefix = `[${completed}/${work.length}] ${item.model} ${cell.filename} ${cell.track} rep ${cell.rep}`;
      if (errors.length === 0) {
        console.log(
          `${prefix} ok (${ran.length} call(s), ${seconds.toFixed(1)}s, $${cost.toFixed(4)})`,
        );
      } else {
        console.error(
          `${prefix} ${errors.length}/${ran.length} call(s) FAILED: ${errors[0]?.error?.message ?? "unknown"}`,
        );
      }
    });
    return runPool(tasks, concurrency).then((results) => ({ provider, results }));
  });

  for (const { provider, results } of await Promise.all(pools)) {
    const fatal = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (fatal) {
      const reason = fatal.reason instanceof Error ? fatal.reason.message : String(fatal.reason);
      console.error(`Provider "${provider}" aborted: ${reason}`);
      process.exitCode = 1;
    }
  }

  console.log(
    `Done. ${completed} cell(s) written, ${failedCalls} call(s) failed. Records in ${runsDir(dataset)}`,
  );
  if (failedCalls > 0) {
    console.log("Failed calls are retried on the next assertion:run.");
  }
  console.log("Next: pnpm assertion:report");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
