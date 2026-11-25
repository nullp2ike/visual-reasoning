import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ASSERTIONS_FILE,
  assertionResultsDir,
  bankProblems,
  batchNumbers,
  defectImages,
  loadBank,
  parseBank,
  resolveAssertionDataset,
  truthFor,
} from "../../../bench/assertion/src/ground-truth.js";
import { datasetFrom } from "../../../bench/shared/dataset.js";
import { sha256 } from "../../../bench/shared/util.js";
import { makeBank, statement } from "./fixtures.js";

describe("truthFor", () => {
  const logo = statement({
    id: "logo",
    flips: [{ file: "bug_a.png", role: "primary" }],
    skip: [{ file: "bug_b.png", reason: "covered by an overlay" }],
  });

  it("uses the default where the image does not flip the statement", () => {
    expect(truthFor(logo, "clean.png")).toEqual({ expected: true, graded: true, role: null });
  });

  it("inverts the default on a flipped image and reports the role", () => {
    expect(truthFor(logo, "bug_a.png")).toEqual({ expected: false, graded: true, role: "primary" });
  });

  it("flips a false default to true", () => {
    const spinner = statement({
      id: "spinner",
      default: false,
      flips: [{ file: "bug_a.png", role: "collateral" }],
    });
    expect(truthFor(spinner, "bug_a.png")).toEqual({
      expected: true,
      graded: true,
      role: "collateral",
    });
  });

  it("marks a skipped image as ungraded", () => {
    expect(truthFor(logo, "bug_b.png").graded).toBe(false);
  });
});

describe("bank helpers", () => {
  it("lists batch numbers in order, without the solo statements", () => {
    expect(batchNumbers(makeBank())).toEqual([1, 2]);
  });

  it("treats every image except the control as a defect image", () => {
    expect(defectImages(makeBank())).toEqual(["bug_a.png", "bug_b.png"]);
  });
});

describe("bankProblems", () => {
  it("accepts a well-formed bank", () => {
    expect(bankProblems(makeBank())).toEqual([]);
  });

  it("rejects a duplicate id", () => {
    const bank = makeBank();
    bank.statements.push(statement({ id: "logo", statement: "Another logo claim" }));
    expect(bankProblems(bank)).toContain("statement id used twice: logo");
  });

  it("rejects statements that only differ in punctuation", () => {
    const bank = makeBank();
    bank.statements.push(statement({ id: "logo-again", statement: "statement LOGO!" }));
    expect(bankProblems(bank)).toContain(
      "statements read the same once normalised: logo, logo-again",
    );
  });

  it("rejects an unknown image in flips or skip", () => {
    const bank = makeBank();
    bank.statements[1]!.skip.push({ file: "missing.png", reason: "typo" });
    expect(bankProblems(bank)).toContain('title: unknown image "missing.png"');
  });

  it("rejects an image that is both flipped and skipped", () => {
    const bank = makeBank();
    bank.statements[0]!.skip.push({ file: "bug_a.png", reason: "unsure" });
    expect(bankProblems(bank)).toContain("logo: bug_a.png is in both flips and skip");
  });

  it("rejects flipping the control, whose truth is the default by definition", () => {
    const bank = makeBank();
    bank.statements[1]!.flips.push({ file: "clean.png", role: "primary" });
    expect(bankProblems(bank)).toContain(
      'title: the control cannot be flipped; change "default" instead',
    );
  });

  it("rejects a control that is not one of the images", () => {
    expect(bankProblems(makeBank({ control: "other.png" }))).toContain(
      'control "other.png" is not in images',
    );
  });

  it("rejects a defect image no batched statement detects", () => {
    const bank = makeBank();
    bank.statements[3]!.flips = [];
    expect(bankProblems(bank)).toContain(
      "bug_b.png: no batched statement has a primary flip for this image",
    );
  });

  it("does not count a collateral flip as detecting the defect", () => {
    const bank = makeBank();
    bank.statements[3]!.flips = [{ file: "bug_b.png", role: "collateral" }];
    expect(bankProblems(bank)).toContain(
      "bug_b.png: no batched statement has a primary flip for this image",
    );
  });

  it("rejects two primary flips for one image in the same batch", () => {
    const bank = makeBank();
    bank.statements[1]!.flips = [{ file: "bug_a.png", role: "primary" }];
    expect(bankProblems(bank)).toContain("bug_a.png: primary flips share batch 1: logo, title");
  });

  it("rejects a batch whose graded answers are all the same on some image", () => {
    const bank = makeBank();
    // Without the always-false statement, batch 1 is all-true on the control.
    bank.statements = bank.statements.filter((s) => s.id !== "cart");
    expect(bankProblems(bank)).toContain(
      "batch 1 on clean.png: every graded statement expects the same answer",
    );
  });

  it("ignores skipped statements when checking a batch for uniform answers", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "cart")!.skip = [
      { file: "clean.png", reason: "ambiguous" },
    ];
    expect(bankProblems(bank)).toContain(
      "batch 1 on clean.png: every graded statement expects the same answer",
    );
  });
});

describe("parseBank", () => {
  it("returns the bank when it is valid", () => {
    expect(parseBank(makeBank()).statements).toHaveLength(8);
  });

  it("reports schema errors with their path", () => {
    const raw = { ...makeBank(), revision: 0 };
    expect(() => parseBank(raw)).toThrow(/revision/);
  });

  it("rejects unknown fields rather than ignoring a typo", () => {
    const raw = makeBank();
    const broken = { ...raw, statements: [{ ...raw.statements[0], flip: [] }] };
    expect(() => parseBank(broken)).toThrow(/Invalid assertions\.json/);
  });

  it("lists every structural problem at once", () => {
    const bank = makeBank({ control: "other.png" });
    bank.statements.push(statement({ id: "logo", statement: "Another logo claim" }));
    expect(() => parseBank(bank)).toThrow(/control "other\.png"[\s\S]*used twice: logo/);
  });
});

describe("loadBank", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "assertion-bank-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("loads the bank and hashes every listed image", async () => {
    const bank = makeBank();
    await writeFile(join(dir, ASSERTIONS_FILE), JSON.stringify(bank));
    for (const file of bank.images) await writeFile(join(dir, file), `bytes of ${file}`);

    const loaded = await loadBank(dir);
    expect(loaded.bank.revision).toBe(1);
    expect(loaded.imageSha256.get("bug_a.png")).toBe(sha256(Buffer.from("bytes of bug_a.png")));
    expect([...loaded.imageSha256.keys()]).toEqual(bank.images);
  });

  it("fails when a listed image is missing from the dataset", async () => {
    await writeFile(join(dir, ASSERTIONS_FILE), JSON.stringify(makeBank()));
    await writeFile(join(dir, "clean.png"), "x");
    await expect(loadBank(dir)).rejects.toThrow(/bug_a\.png, bug_b\.png/);
  });

  it("fails clearly on malformed JSON", async () => {
    await writeFile(join(dir, ASSERTIONS_FILE), "{ not json");
    await expect(loadBank(dir)).rejects.toThrow(/Cannot read .*assertions\.json/);
  });
});

describe("dataset resolution", () => {
  const saved = process.env["BENCH_DATASET"];
  afterEach(() => {
    if (saved === undefined) delete process.env["BENCH_DATASET"];
    else process.env["BENCH_DATASET"] = saved;
  });

  it("defaults to golden and ignores BENCH_DATASET", () => {
    process.env["BENCH_DATASET"] = "private";
    expect(resolveAssertionDataset().id).toBe("golden");
  });

  it("fails for a dataset without an assertions file", () => {
    expect(() => resolveAssertionDataset("no-such-dataset")).toThrow(/assertions\.json/);
  });

  it("namespaces results under the dataset's assertion directory", () => {
    const dataset = datasetFrom("golden");
    expect(assertionResultsDir(dataset)).toBe(join(dataset.resultsDir, "assertion"));
  });
});
