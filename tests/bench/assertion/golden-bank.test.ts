import { describe, expect, it } from "vitest";
import {
  batchNumbers,
  defectImages,
  loadBank,
  resolveAssertionDataset,
  truthFor,
} from "../../../bench/assertion/src/ground-truth.js";

/**
 * Loads the tracked ground truth itself, so an edit that breaks one of the
 * bank's invariants fails here instead of silently skewing the next sweep.
 */
describe("golden assertions.json", () => {
  const dataset = resolveAssertionDataset("golden");

  it("loads, validates, and finds every listed screenshot", async () => {
    const { bank, imageSha256 } = await loadBank(dataset.dir);
    expect(bank.images).toHaveLength(18);
    expect(imageSha256.size).toBe(18);
    expect(batchNumbers(bank)).toEqual([1, 2, 3]);
  });

  it("flips statements in both directions, so failing everything is not rewarded", async () => {
    const { bank } = await loadBank(dataset.dir);
    const flipped = bank.statements.filter((s) => s.batch !== null && s.flips.length > 0);
    expect(flipped.some((s) => s.default)).toBe(true);
    expect(flipped.some((s) => !s.default)).toBe(true);
  });

  it("sends the page verdict alone, false on every defect image", async () => {
    const { bank } = await loadBank(dataset.dir);
    const solo = bank.statements.filter((s) => s.batch === null);
    expect(solo.map((s) => s.category)).toEqual(["page-verdict"]);
    const verdict = solo[0]!;
    expect(truthFor(verdict, bank.control).expected).toBe(true);
    for (const file of defectImages(bank)) {
      expect(truthFor(verdict, file)).toEqual({ expected: false, graded: true, role: "primary" });
    }
  });

  it("gives every skip a reason a reader can check", async () => {
    const { bank } = await loadBank(dataset.dir);
    for (const s of bank.statements) {
      for (const skip of s.skip) expect(skip.reason.length).toBeGreaterThan(20);
    }
  });
});
