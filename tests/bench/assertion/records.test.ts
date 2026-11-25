import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { batchedCalls, type LibraryLabel } from "../../../bench/assertion/src/plan.js";
import {
  callState,
  loadRecords,
  recordPath,
  resumeCell,
  runsDir,
} from "../../../bench/assertion/src/records.js";
import type { CallRecord, RunRecord } from "../../../bench/assertion/src/types.js";
import type { Dataset } from "../../../bench/shared/dataset.js";
import { makeBank } from "./fixtures.js";

const library: LibraryLabel = { libraryVersion: "1.0.0", libraryPromptHash: "prompt-v1" };
const bank = makeBank();
const planned = batchedCalls(bank, 1);

function callRecord(unit: string, partial: Partial<CallRecord> = {}): CallRecord {
  const plan = planned.find((c) => c.unit === unit)!;
  return {
    unit,
    statementIds: plan.statementIds,
    statements: plan.statements,
    instructions: plan.instructions,
    statementsHash: plan.statementsHash,
    libraryVersion: library.libraryVersion,
    libraryPromptHash: library.libraryPromptHash,
    timestamp: "2026-11-18T00:00:00.000Z",
    status: "ok",
    answers: plan.statements.map((statement) => ({ statement, pass: true, reasoning: "seen" })),
    ...partial,
  };
}

function record(calls: CallRecord[], partial: Partial<RunRecord> = {}): RunRecord {
  return {
    schemaVersion: 1,
    model: "model-x",
    provider: "openai",
    filename: "bug_a.png",
    imageSha256: "sha-a",
    track: "batched",
    rep: 1,
    reasoningEffort: "medium",
    imageFidelity: "auto",
    maxTokens: 8192,
    calls,
    ...partial,
  };
}

describe("recordPath", () => {
  const dataset: Dataset = { id: "golden", dir: "/data/golden", resultsDir: "/results/golden" };

  it("nests model, image, then track and rep", () => {
    const path = recordPath(
      dataset,
      { model: "gpt-6.1-sol", filename: "03_broken_image.png", track: "verdict", rep: 2 },
      "medium",
      "auto",
    );
    expect(path).toBe(
      "/results/golden/assertion/runs/gpt-6.1-sol/03_broken_image.png/verdict-rep_2.json",
    );
  });

  it("flattens vendor-prefixed slugs and tags non-default effort", () => {
    const path = recordPath(
      dataset,
      { model: "qwen/qwen4-max", filename: "a.png", track: "batched", rep: 1 },
      "high",
      "auto",
    );
    expect(path).toBe(
      "/results/golden/assertion/runs/qwen__qwen4-max@high/a.png/batched-rep_1.json",
    );
  });
});

describe("callState", () => {
  const plan = planned[0]!;

  it("is current when statements, image and library all match", () => {
    expect(callState(callRecord("b1"), plan, true, library)).toBe("current");
  });

  it("is outdated, not stale, when only the check() prompt changed", () => {
    expect(callState(callRecord("b1", { libraryPromptHash: "old" }), plan, true, library)).toBe(
      "outdated",
    );
  });

  it("stays current across a library release that leaves the prompt alone", () => {
    expect(callState(callRecord("b1", { libraryVersion: "0.9.0" }), plan, true, library)).toBe(
      "current",
    );
  });

  it("is stale when the statements changed", () => {
    expect(callState(callRecord("b1", { statementsHash: "other" }), plan, true, library)).toBe(
      "stale",
    );
  });

  it("is stale when the image bytes changed or the unit is no longer planned", () => {
    expect(callState(callRecord("b1"), plan, false, library)).toBe("stale");
    expect(callState(callRecord("b1"), undefined, true, library)).toBe("stale");
  });
});

describe("resumeCell", () => {
  it("runs everything when there is no record", () => {
    const { kept, pending } = resumeCell(undefined, planned, "sha-a", library);
    expect(kept).toEqual([]);
    expect(pending).toEqual(planned);
  });

  it("keeps finished calls and retries only the failed one", () => {
    const existing = record([callRecord("b1"), callRecord("b2", { status: "error" })]);
    const { kept, pending } = resumeCell(existing, planned, "sha-a", library);
    expect(kept.map((c) => c.unit)).toEqual(["b1"]);
    expect(pending.map((c) => c.unit)).toEqual(["b2"]);
  });

  it("re-runs a call whose statements were reworded, leaving the other batch alone", () => {
    const existing = record([
      callRecord("b1", { statementsHash: "before-rewording" }),
      callRecord("b2"),
    ]);
    const { kept, pending } = resumeCell(existing, planned, "sha-a", library);
    expect(kept.map((c) => c.unit)).toEqual(["b2"]);
    expect(pending.map((c) => c.unit)).toEqual(["b1"]);
  });

  it("re-runs everything when the image changed", () => {
    const existing = record([callRecord("b1"), callRecord("b2")]);
    expect(resumeCell(existing, planned, "sha-new", library).pending).toHaveLength(2);
  });

  it("keeps outdated calls unless asked to refresh them", () => {
    const existing = record([callRecord("b1", { libraryPromptHash: "old" }), callRecord("b2")]);
    expect(resumeCell(existing, planned, "sha-a", library).pending).toEqual([]);
    const refreshed = resumeCell(existing, planned, "sha-a", library, { refreshOutdated: true });
    expect(refreshed.pending.map((c) => c.unit)).toEqual(["b1"]);
    expect(refreshed.kept.map((c) => c.unit)).toEqual(["b2"]);
  });

  it("re-runs everything with force", () => {
    const existing = record([callRecord("b1"), callRecord("b2")]);
    const { kept, pending } = resumeCell(existing, planned, "sha-a", library, { force: true });
    expect(kept).toEqual([]);
    expect(pending).toHaveLength(2);
  });
});

describe("loadRecords", () => {
  let root: string;
  let dataset: Dataset;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "assertion-records-"));
    dataset = { id: "tmp", dir: join(root, "data"), resultsDir: join(root, "results") };
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("returns nothing when no run has happened", async () => {
    expect(await loadRecords(dataset)).toEqual([]);
  });

  it("loads records and skips files that no longer parse", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dir = join(runsDir(dataset), "model-x", "bug_a.png");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "batched-rep_1.json"), JSON.stringify(record([callRecord("b1")])));
    await writeFile(join(dir, "batched-rep_2.json"), JSON.stringify({ schemaVersion: 99 }));
    await writeFile(join(dir, "notes.txt"), "not a record");

    const records = await loadRecords(dataset);
    expect(records).toHaveLength(1);
    expect(records[0]!.calls[0]!.unit).toBe("b1");
    expect(warn).toHaveBeenCalledWith(
      "Skipping unparseable run record: model-x/bug_a.png/batched-rep_2.json",
    );
  });
});
