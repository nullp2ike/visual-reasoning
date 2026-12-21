import { describe, expect, it } from "vitest";
import { callsFor, libraryLabel, planCells, targetHash } from "../../../bench/locate/src/plan.js";
import { box, makeBank, target } from "./fixtures.js";

describe("targetHash", () => {
  it("changes with the id or the description and nothing else", () => {
    const base = target({ id: "logo", description: "The logo" });
    const redrawn = target({ ...base, boxes: [box(9, 9)], kind: "icon" });
    expect(targetHash(redrawn)).toBe(targetHash(base));
    expect(targetHash({ ...base, description: "The brand logo" })).not.toBe(targetHash(base));
    expect(targetHash({ ...base, id: "brand" })).not.toBe(targetHash(base));
  });
});

describe("callsFor", () => {
  const bank = makeBank();

  it("asks for every target on the control", () => {
    expect(callsFor(bank, "clean.png").map((c) => c.unit)).toEqual(["logo", "links", "cart"]);
  });

  it("asks only for the targets that override a defect image", () => {
    expect(callsFor(bank, "bug_a.png").map((c) => c.unit)).toEqual(["logo"]);
    expect(callsFor(bank, "bug_b.png")).toEqual([]);
  });

  it("carries the description and its hash", () => {
    const [first] = callsFor(bank, "clean.png");
    expect(first).toEqual({
      unit: "logo",
      description: "The logo element",
      targetHash: targetHash(bank.targets[0]!),
    });
  });
});

describe("planCells", () => {
  const bank = makeBank();

  it("makes one cell per image with calls and rep, leaving out images with none", () => {
    const cells = planCells(bank, { reps: 2 });
    expect(cells.map((c) => `${c.filename}#${c.rep}:${c.calls.length}`)).toEqual([
      "clean.png#1:3",
      "clean.png#2:3",
      "bug_a.png#1:1",
      "bug_a.png#2:1",
    ]);
  });

  it("restricts to the images and targets asked for", () => {
    expect(planCells(bank, { reps: 1, images: ["clean.png"] }).map((c) => c.filename)).toEqual([
      "clean.png",
    ]);
    const cells = planCells(bank, { reps: 1, targets: ["cart", "logo"] });
    expect(cells.map((c) => [c.filename, c.calls.map((x) => x.unit)])).toEqual([
      ["clean.png", ["logo", "cart"]],
      ["bug_a.png", ["logo"]],
    ]);
  });
});

describe("libraryLabel", () => {
  it("names the library version and hashes each convention's prompt separately", () => {
    const normalized = libraryLabel("normalized");
    const pixels = libraryLabel("pixels");
    expect(normalized.libraryVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(normalized.libraryPromptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(pixels.libraryPromptHash).not.toBe(normalized.libraryPromptHash);
    expect(libraryLabel("normalized")).toEqual(normalized);
  });
});
