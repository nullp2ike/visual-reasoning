import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callsFor, libraryLabel } from "../../../bench/locate/src/plan.js";
import { loadRecords, recordPath, resumeCell, runsDir } from "../../../bench/locate/src/records.js";
import type { CallRecord, RunRecord } from "../../../bench/locate/src/types.js";
import type { Dataset } from "../../../bench/shared/dataset.js";
import { makeBank } from "./fixtures.js";

const bank = makeBank();
const planned = callsFor(bank, "clean.png");

function callRecord(unit: string, overrides: Partial<CallRecord> = {}): CallRecord {
  const plan = planned.find((p) => p.unit === unit);
  if (!plan) throw new Error(`no planned call ${unit}`);
  return {
    ...plan,
    ...libraryLabel("normalized"),
    timestamp: "2026-12-21T00:00:00.000Z",
    status: "ok",
    matches: [],
    reasoning: "",
    ...overrides,
  };
}

function runRecord(calls: CallRecord[], overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    schemaVersion: 1,
    model: "claude-haiku-5-5",
    provider: "anthropic",
    filename: "clean.png",
    imageSha256: "sha",
    coordinates: "normalized",
    rep: 1,
    reasoningEffort: "medium",
    imageFidelity: "auto",
    maxTokens: 8192,
    calls,
    ...overrides,
  };
}

describe("recordPath", () => {
  const dataset: Dataset = { id: "d", dir: "/data/d", resultsDir: "/results/d" };

  it("nests model, convention, image and rep under the locate runs directory", () => {
    const key = {
      model: "x-ai/grok-4.5",
      coordinates: "pixels" as const,
      filename: "a.png",
      rep: 3,
    };
    expect(recordPath(dataset, key, "medium", "auto")).toBe(
      join(runsDir(dataset), "x-ai__grok-4.5", "pixels", "a.png", "rep_3.json"),
    );
    expect(runsDir(dataset)).toBe("/results/d/locate/runs");
  });

  it("separates other efforts and fidelities by directory", () => {
    const key = { model: "m", coordinates: "normalized" as const, filename: "a.png", rep: 1 };
    expect(recordPath(dataset, key, "high", "high")).toContain(
      join("m@high@fid-high", "normalized"),
    );
  });
});

describe("resumeCell", () => {
  it("runs everything when there is no record", () => {
    const { kept, pending } = resumeCell(undefined, planned, "sha", "normalized");
    expect(kept).toEqual([]);
    expect(pending).toEqual(planned);
  });

  it("keeps finished calls and retries failed and missing ones", () => {
    const record = runRecord([
      callRecord("logo"),
      callRecord("links", { status: "error", matches: undefined }),
    ]);
    const { kept, pending } = resumeCell(record, planned, "sha", "normalized");
    expect(kept.map((c) => c.unit)).toEqual(["logo"]);
    expect(pending.map((c) => c.unit)).toEqual(["links", "cart"]);
  });

  it("re-runs a reworded target and everything on a changed image", () => {
    const record = runRecord([callRecord("logo", { targetHash: "old" }), callRecord("cart")]);
    expect(resumeCell(record, planned, "sha", "normalized").pending.map((c) => c.unit)).toEqual([
      "logo",
      "links",
    ]);
    expect(resumeCell(record, planned, "other", "normalized").pending).toHaveLength(3);
  });

  it("keeps calls from an older prompt unless asked to refresh them", () => {
    const record = runRecord(planned.map((p) => callRecord(p.unit, { libraryPromptHash: "old" })));
    expect(resumeCell(record, planned, "sha", "normalized").pending).toEqual([]);
    expect(
      resumeCell(record, planned, "sha", "normalized", { refreshOutdated: true }).pending,
    ).toHaveLength(3);
  });

  it("re-runs everything with force", () => {
    const record = runRecord(planned.map((p) => callRecord(p.unit)));
    expect(resumeCell(record, planned, "sha", "normalized", { force: true }).pending).toHaveLength(
      3,
    );
  });
});

describe("loadRecords", () => {
  let dataset: Dataset;

  beforeEach(async () => {
    const root = await mkdtemp(join(tmpdir(), "locate-records-"));
    dataset = { id: "tmp", dir: root, resultsDir: root };
  });
  afterEach(async () => {
    await rm(dataset.resultsDir, { recursive: true, force: true });
  });

  it("returns nothing when no sweep has run", async () => {
    expect(await loadRecords(dataset)).toEqual([]);
  });

  it("loads records for every model and convention, skipping ones that do not parse", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const write = async (record: RunRecord): Promise<string> => {
      const path = recordPath(
        dataset,
        { ...record, model: record.model },
        record.reasoningEffort,
        record.imageFidelity,
      );
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, JSON.stringify(record));
      return path;
    };
    await write(runRecord([callRecord("logo")]));
    await write(runRecord([callRecord("logo")], { coordinates: "pixels", rep: 2 }));
    const broken = await write(runRecord([], { rep: 3 }));
    await writeFile(broken, JSON.stringify({ schemaVersion: 99 }));

    const records = await loadRecords(dataset);
    expect(records.map((r) => `${r.coordinates}#${r.rep}`).sort()).toEqual([
      "normalized#1",
      "pixels#2",
    ]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
