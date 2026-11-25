import { describe, expect, it } from "vitest";
import { gradeRecords } from "../../../bench/assertion/src/grade.js";
import { LIBRARY, loaded, makeBank, oracle, synthRecords } from "./fixtures.js";

describe("gradeRecords", () => {
  const bank = makeBank();

  it("grades every answer of an oracle as correct", () => {
    const { answers, calls } = gradeRecords(synthRecords(bank, oracle), loaded(bank), LIBRARY);
    expect(answers.length).toBeGreaterThan(0);
    expect(answers.every((a) => a.correct)).toBe(true);
    expect(calls.every((c) => c.outcome === "ok" && !c.outdated)).toBe(true);
  });

  it("carries the truth, role and track of each answer", () => {
    const { answers } = gradeRecords(synthRecords(bank, oracle), loaded(bank), LIBRARY);
    const flip = answers.find(
      (a) => a.statementId === "logo" && a.filename === "bug_a.png" && a.track === "batched",
    )!;
    expect(flip).toMatchObject({ expected: false, answer: false, role: "primary", graded: true });
    const baseline = answers.find(
      (a) => a.statementId === "logo" && a.filename === "clean.png" && a.track === "batched",
    )!;
    expect(baseline).toMatchObject({ expected: true, role: null, series: "model-x" });
  });

  it("regrades existing records when a flip is edited, with no new run", () => {
    const records = synthRecords(bank, oracle);
    const relabelled = makeBank();
    relabelled.statements.find((s) => s.id === "title")!.flips = [
      { file: "bug_b.png", role: "primary" },
    ];
    const { answers, calls } = gradeRecords(records, loaded(relabelled), LIBRARY);
    const title = answers.find(
      (a) => a.statementId === "title" && a.filename === "bug_b.png" && a.track === "batched",
    )!;
    expect(title).toMatchObject({ expected: false, answer: true, correct: false });
    expect(calls.some((c) => c.outcome === "stale")).toBe(false);
  });

  it("marks answers ungraded where the bank skips the statement", () => {
    const skipping = makeBank();
    skipping.statements.find((s) => s.id === "title")!.skip = [
      { file: "bug_a.png", reason: "ambiguous there" },
    ];
    const { answers } = gradeRecords(synthRecords(skipping, oracle), loaded(skipping), LIBRARY);
    const skipped = answers.filter((a) => a.statementId === "title" && a.filename === "bug_a.png");
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.every((a) => !a.graded)).toBe(true);
  });

  it("drops calls whose statements were reworded since the run", () => {
    const records = synthRecords(bank, oracle, { tracks: ["batched"] });
    const reworded = makeBank();
    reworded.statements.find((s) => s.id === "logo")!.statement = "The logo is visible, reworded";
    const { answers, calls } = gradeRecords(records, loaded(reworded), LIBRARY);
    expect(calls.filter((c) => c.unit === "b1").every((c) => c.outcome === "stale")).toBe(true);
    expect(calls.filter((c) => c.unit === "b2").every((c) => c.outcome === "ok")).toBe(true);
    expect(answers.some((a) => a.statementId === "logo")).toBe(false);
    expect(answers.some((a) => a.statementId === "button")).toBe(true);
  });

  it("drops calls made against different image bytes, or an image no longer listed", () => {
    const records = synthRecords(bank, oracle, { tracks: ["verdict"] });
    const changed = loaded(bank);
    const hashes = new Map(changed.imageSha256);
    hashes.set("bug_a.png", "sha-edited");
    const edited = gradeRecords(records, { bank, imageSha256: hashes }, LIBRARY);
    expect(edited.answers.some((a) => a.filename === "bug_a.png")).toBe(false);
    expect(edited.answers.some((a) => a.filename === "bug_b.png")).toBe(true);

    hashes.delete("bug_b.png");
    const removed = gradeRecords(records, { bank, imageSha256: hashes }, LIBRARY);
    expect(removed.answers.every((a) => a.filename === "clean.png")).toBe(true);
  });

  it("still grades calls made under an older check() prompt, flagging them outdated", () => {
    const records = synthRecords(bank, oracle, { tracks: ["verdict"] });
    const newer = { libraryVersion: "2.0.0", libraryPromptHash: "prompt-v2" };
    const { answers, calls } = gradeRecords(records, loaded(bank), newer);
    expect(answers.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.outcome === "ok" && c.outdated)).toBe(true);
  });

  it("records a failed call without grading it", () => {
    const records = synthRecords(bank, oracle, { tracks: ["batched"], reps: { batched: 1 } });
    const call = records[0]!.calls[0]!;
    call.status = "error";
    call.answers = undefined;
    call.error = { name: "VisualAIProviderError", message: "503", attempts: 3 };
    const { answers, calls } = gradeRecords(records, loaded(bank), LIBRARY);
    expect(calls.filter((c) => c.outcome === "error")).toHaveLength(1);
    expect(
      answers.some(
        (a) => a.filename === records[0]!.filename && call.statementIds.includes(a.statementId),
      ),
    ).toBe(false);
  });

  it("treats a response with the wrong number of statements as invalid", () => {
    const records = synthRecords(bank, oracle, { tracks: ["batched"], reps: { batched: 1 } });
    records[0]!.calls[0]!.answers!.pop();
    const { calls } = gradeRecords(records, loaded(bank), LIBRARY);
    expect(calls.filter((c) => c.outcome === "invalid")).toHaveLength(1);
  });

  it("follows a reordered response by statement text", () => {
    const records = synthRecords(bank, oracle, { tracks: ["batched"], reps: { batched: 1 } });
    for (const record of records) for (const call of record.calls) call.answers!.reverse();
    const { answers } = gradeRecords(records, loaded(bank), LIBRARY);
    expect(answers.every((a) => a.correct)).toBe(true);
  });
});
