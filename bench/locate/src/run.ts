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
  PROVIDER_LOCATE_COORDINATES,
  ReasoningEffort,
  type ReasoningEffortLevel,
} from "../../../src/constants.js";
import type { ProviderName } from "../../../src/types.js";
import { isFatalForProvider, isTransient } from "../../assertion/src/failures.js";
import type { Dataset } from "../../shared/dataset.js";
import {
  atomicWriteJson,
  inferProvider,
  readJsonIfExists,
  retryWithBackoff,
  runPool,
} from "../../shared/util.js";
import { locateBenchConfig } from "../locate.config.js";
import { loadTargets, plannedCells, resolveLocateDataset } from "./ground-truth.js";
import { libraryLabel, planCells, type PlannedCall, type PlannedCell } from "./plan.js";
import { recordPath, resumeCell, runsDir } from "./records.js";
import {
  CONVENTIONS,
  RunRecordSchema,
  type CallRecord,
  type Convention,
  type RunRecord,
} from "./types.js";

const REASONING_EFFORTS = Object.values(ReasoningEffort);
const IMAGE_FIDELITIES = Object.values(ImageDetail);

function isReasoningEffort(value: string): value is ReasoningEffortLevel {
  return (REASONING_EFFORTS as readonly string[]).includes(value);
}

function isImageFidelity(value: string): value is ImageDetailLevel {
  return (IMAGE_FIDELITIES as readonly string[]).includes(value);
}

function isConvention(value: string): value is Convention {
  return (CONVENTIONS as readonly string[]).includes(value);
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
// screenshot and prompt, then a short reasoning and a few candidates.
const ESTIMATE_INPUT_TOKENS = 2000;
const ESTIMATE_OUTPUT_TOKENS = 400;

/** A cell with calls still to run, and the finished calls it must keep. */
interface Work {
  model: string;
  provider: ProviderName;
  coordinates: Convention;
  cell: PlannedCell;
  kept: CallRecord[];
  pending: PlannedCall[];
}

function estimateCost(work: readonly Work[]): number | undefined {
  let total = 0;
  let pricedCalls = 0;
  let calls = 0;
  for (const item of work) {
    calls += item.pending.length;
    const cost = calculateCost(
      item.provider,
      item.model,
      ESTIMATE_INPUT_TOKENS,
      ESTIMATE_OUTPUT_TOKENS,
    );
    if (cost !== undefined) {
      total += cost * item.pending.length;
      pricedCalls += item.pending.length;
    }
  }
  // Scale up for models with no pricing entry rather than reporting them as free.
  return pricedCalls > 0 ? total * (calls / pricedCalls) : undefined;
}

function estimateText(estimate: number | undefined): string {
  return estimate === undefined ? "unknown" : `~$${estimate.toFixed(2)}`;
}

async function confirmSweep(calls: number, estimate: number | undefined): Promise<boolean> {
  console.log(`About to make ${calls} model call(s) (estimated cost ${estimateText(estimate)}).`);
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
}

async function executeCall(
  client: VisualAIClient,
  imageBytes: Buffer,
  call: PlannedCall,
  coordinates: Convention,
  label: string,
): Promise<CallRecord> {
  const base = { ...call, ...libraryLabel(coordinates), timestamp: new Date().toISOString() };
  try {
    const result = await retryWithBackoff(
      () => client.locate(imageBytes, call.description, { coordinates }),
      {
        maxAttempts: locateBenchConfig.maxAttempts,
        isRetryable: isTransient,
        onRetry: (error, attempt, delayMs) => {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(
            `  retry ${attempt}/${locateBenchConfig.maxAttempts - 1} for ${label} (${call.unit}) in ${Math.round(delayMs / 1000)}s: ${message}`,
          );
        },
      },
    );
    return {
      ...base,
      status: "ok",
      matches: result.matches.map((m) => ({ label: m.label, x: m.point.x, y: m.point.y })),
      reasoning: result.reasoning,
      usage: result.usage,
    };
  } catch (error) {
    // Nothing else sent to this provider can succeed: stop it rather than record a failure.
    if (isFatalForProvider(error)) throw error;
    const err = error instanceof Error ? error : new Error(String(error));
    return {
      ...base,
      status: "error",
      error: { name: err.name, message: err.message, attempts: locateBenchConfig.maxAttempts },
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
  const { cell, model, coordinates } = work;
  const label = `${model}/${coordinates}/${cell.filename}/rep_${cell.rep}`;
  const fresh: CallRecord[] = [];
  // One at a time: the provider pool already runs several cells at once.
  for (const call of work.pending) {
    fresh.push(await executeCall(client, imageBytes, call, coordinates, label));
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
    coordinates,
    rep: cell.rep,
    reasoningEffort: context.effort,
    imageFidelity: context.fidelity,
    maxTokens: locateBenchConfig.maxTokens,
    calls,
  };
}

/** The conventions a model is swept in: `auto` is whatever `locate()` uses for its provider. */
function conventionsFor(requested: readonly string[], provider: ProviderName): Convention[] {
  const resolved = requested.map((value) =>
    value === "auto" ? PROVIDER_LOCATE_COORDINATES[provider] : value,
  );
  return CONVENTIONS.filter((convention) => resolved.includes(convention));
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dataset: { type: "string" },
      models: { type: "string" },
      images: { type: "string" },
      targets: { type: "string" },
      coordinates: { type: "string" },
      pilot: { type: "boolean", default: false },
      reps: { type: "string" },
      effort: { type: "string" },
      fidelity: { type: "string" },
      concurrency: { type: "string" },
      "refresh-outdated": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
    },
  });

  const dataset = resolveLocateDataset(values.dataset);
  console.log(`Dataset: ${dataset.id} (${dataset.dir})`);

  const effort = values.effort ?? locateBenchConfig.reasoningEffort;
  if (!isReasoningEffort(effort)) {
    throw new Error(
      `Invalid --effort "${effort}". Valid efforts: ${REASONING_EFFORTS.join(", ")}.`,
    );
  }
  const fidelity = values.fidelity ?? locateBenchConfig.imageFidelity;
  if (!isImageFidelity(fidelity)) {
    throw new Error(
      `Invalid --fidelity "${fidelity}". Valid fidelities: ${IMAGE_FIDELITIES.join(", ")}.`,
    );
  }
  const concurrency = positiveInt(
    "concurrency",
    values.concurrency,
    locateBenchConfig.concurrencyPerProvider,
  );

  const { bank, imageSha256 } = await loadTargets(dataset.dir);

  // The pilot compares the conventions where every target is asked for: the
  // control. Its records are ordinary ones, so a later full sweep reuses them.
  const requested = list(values.coordinates) ?? (values.pilot ? [...CONVENTIONS] : ["auto"]);
  const unknownConventions = requested.filter((c) => c !== "auto" && !isConvention(c));
  if (unknownConventions.length > 0) {
    throw new Error(
      `Invalid --coordinates "${unknownConventions.join(",")}". Valid: auto, ${CONVENTIONS.join(", ")}.`,
    );
  }
  const repeats = positiveInt(
    "reps",
    values.reps,
    values.pilot ? locateBenchConfig.pilotRepeats : locateBenchConfig.repeats,
  );
  const imageFilter = list(values.images) ?? (values.pilot ? [bank.control] : undefined);
  const unknownImages = (imageFilter ?? []).filter((file) => !bank.images.includes(file));
  if (unknownImages.length > 0) {
    throw new Error(
      `--images names file(s) not in the bank: ${unknownImages.join(", ")}. ` +
        `Available: ${bank.images.join(", ")}.`,
    );
  }
  const targetFilter = list(values.targets);
  const targetIds = bank.targets.map((t) => t.id);
  const unknownTargets = (targetFilter ?? []).filter((id) => !targetIds.includes(id));
  if (unknownTargets.length > 0) {
    throw new Error(`--targets names id(s) not in the bank: ${unknownTargets.join(", ")}.`);
  }

  // `--models` selects models outright rather than filtering the roster, as in
  // the other benchmarks: the roster is the default set, not an allowlist.
  const models = list(values.models) ?? [...locateBenchConfig.models];
  if (models.length === 0) throw new Error("No models selected");

  const context: RunContext = { dataset, effort, fidelity };
  const cells = planCells(bank, { reps: repeats, images: imageFilter, targets: targetFilter });

  const absent = plannedCells(bank).filter((c) => c.boxes.length === 0).length;
  console.log(
    `Bank revision ${bank.revision}: ${bank.targets.length} target(s), ` +
      `${plannedCells(bank).length} (target, image) pair(s), ${absent} with the element absent.`,
  );
  console.log(`Library: ${libraryLabel("normalized").libraryVersion}`);
  console.log(
    `Reasoning effort: ${effort} · image fidelity: ${fidelity} · coordinates: ${requested.join(", ")}` +
      (values.pilot ? " (pilot)" : ""),
  );

  const work: Work[] = [];
  for (const model of models) {
    const provider = inferProvider(model);
    for (const coordinates of conventionsFor(requested, provider)) {
      let plannedCalls = 0;
      let pendingCalls = 0;
      for (const cell of cells) {
        const sha = imageSha256.get(cell.filename);
        if (sha === undefined) throw new Error(`Internal: no hash for ${cell.filename}`);
        const key = { model, coordinates, filename: cell.filename, rep: cell.rep };
        const existing = RunRecordSchema.safeParse(
          await readJsonIfExists(recordPath(dataset, key, effort, fidelity)),
        );
        const resume = resumeCell(
          existing.success ? existing.data : undefined,
          cell.calls,
          sha,
          coordinates,
          { force: values.force, refreshOutdated: values["refresh-outdated"] },
        );
        plannedCalls += cell.calls.length;
        pendingCalls += resume.pending.length;
        if (resume.pending.length > 0) work.push({ model, provider, coordinates, cell, ...resume });
      }
      console.log(`${model} (${coordinates}): ${pendingCalls}/${plannedCalls} call(s) to run`);
    }
  }

  const totalCalls = work.reduce((sum, item) => sum + item.pending.length, 0);
  const estimate = estimateCost(work);
  if (totalCalls === 0) {
    console.log("Nothing to run.");
    return;
  }
  if (values["dry-run"]) {
    console.log(
      `Dry run: ${totalCalls} call(s) would be made (estimated cost ${estimateText(estimate)}).`,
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
  for (const file of new Set(work.map((item) => item.cell.filename))) {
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
        maxTokens: locateBenchConfig.maxTokens,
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
          {
            model: item.model,
            coordinates: item.coordinates,
            filename: cell.filename,
            rep: cell.rep,
          },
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
      const prefix = `[${completed}/${work.length}] ${item.model} ${item.coordinates} ${cell.filename} rep ${cell.rep}`;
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
    console.log("Failed calls are retried on the next locate:run.");
  }
  console.log("Next: pnpm locate:report");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
