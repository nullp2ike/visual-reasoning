import { describe, expect, it } from "vitest";
import {
  loadTargets,
  plannedCells,
  resolveLocateDataset,
} from "../../../bench/locate/src/ground-truth.js";
import { KINDS } from "../../../bench/locate/src/types.js";

/**
 * Loads the tracked ground truth itself, so an edit that breaks one of the
 * bank's invariants fails here instead of silently skewing the next sweep.
 */
describe("golden targets.json", () => {
  const dataset = resolveLocateDataset("golden");

  it("loads, validates, and keeps every box inside its screenshot", async () => {
    const { bank, imageSizes } = await loadTargets(dataset.dir);
    expect(bank.images).toHaveLength(18);
    expect(imageSizes.get(bank.control)).toEqual({ width: 1080, height: 2400 });
  });

  it("covers every kind of description", async () => {
    const { bank } = await loadTargets(dataset.dir);
    for (const kind of KINDS) {
      expect(bank.targets.filter((t) => t.kind === kind).length).toBeGreaterThanOrEqual(5);
    }
  });

  it("asks for absent elements on the control and on defect images", async () => {
    const { bank } = await loadTargets(dataset.dir);
    const absent = plannedCells(bank).filter((c) => c.boxes.length === 0);
    expect(absent.filter((c) => c.file === bank.control).length).toBeGreaterThanOrEqual(4);
    expect(absent.filter((c) => c.file !== bank.control).length).toBeGreaterThanOrEqual(3);
  });

  it("pairs each under-specified description with one that picks a single match", async () => {
    const { bank } = await loadTargets(dataset.dir);
    const key = (b: { x: number; y: number }): string => `${b.x},${b.y}`;
    const single = new Set(
      bank.targets.filter((t) => t.boxes.length === 1).map((t) => key(t.boxes[0]!)),
    );
    for (const t of bank.targets.filter((t) => t.kind === "multi-match")) {
      expect(t.boxes.every((b) => single.has(key(b)))).toBe(true);
    }
  });

  it("gives every override a note a reader can check", async () => {
    const { bank } = await loadTargets(dataset.dir);
    for (const t of bank.targets) {
      for (const o of t.overrides) expect(o.note.length).toBeGreaterThan(20);
    }
  });
});
