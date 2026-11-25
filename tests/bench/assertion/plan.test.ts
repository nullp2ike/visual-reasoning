import { describe, expect, it } from "vitest";
import {
  batchedCalls,
  callsFor,
  libraryLabel,
  orderForRep,
  planCells,
  singleCalls,
  singleImagesFor,
  singleStatements,
  statementsHash,
  verdictCalls,
} from "../../../bench/assertion/src/plan.js";
import { makeBank, statement } from "./fixtures.js";

describe("statementsHash", () => {
  const a = statement({ id: "a" });
  const b = statement({ id: "b" });

  it("does not depend on the order the statements are sent in", () => {
    expect(statementsHash([a, b], [])).toBe(statementsHash([b, a], []));
  });

  it("changes when a statement is reworded", () => {
    const reworded = { ...a, statement: "Statement a, reworded" };
    expect(statementsHash([a, b], [])).not.toBe(statementsHash([reworded, b], []));
  });

  it("changes when the instructions change", () => {
    expect(statementsHash([a], [])).not.toBe(statementsHash([a], ["Ignore clipped cards."]));
  });

  it("ignores truth, category and batch, so re-labelling regrades for free", () => {
    const relabelled = { ...a, default: false, category: "state" as const, batch: 9 };
    expect(statementsHash([a], [])).toBe(statementsHash([relabelled], []));
  });
});

describe("orderForRep", () => {
  const statements = ["a", "b", "c", "d", "e", "f"].map((id) => statement({ id }));

  it("is deterministic for a rep", () => {
    expect(orderForRep(statements, 1)).toEqual(orderForRep(statements, 1));
  });

  it("keeps every statement exactly once", () => {
    const ids = orderForRep(statements, 2).map((s) => s.id);
    expect([...ids].sort()).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("rotates the order between reps", () => {
    const orders = [1, 2, 3, 4, 5].map((rep) =>
      orderForRep(statements, rep)
        .map((s) => s.id)
        .join(""),
    );
    expect(new Set(orders).size).toBeGreaterThan(1);
  });
});

describe("batchedCalls", () => {
  const bank = makeBank();

  it("makes one call per batch, holding exactly that batch's statements", () => {
    const calls = batchedCalls(bank, 1);
    expect(calls.map((c) => c.unit)).toEqual(["b1", "b2"]);
    expect([...calls[0]!.statementIds].sort()).toEqual(["cart", "logo", "title"]);
    expect([...calls[1]!.statementIds].sort()).toEqual(["button", "footer", "header", "spinner"]);
  });

  it("keeps texts aligned with ids and sends no instructions", () => {
    const call = batchedCalls(bank, 1)[0]!;
    expect(call.statements).toEqual(call.statementIds.map((id) => `Statement ${id}`));
    expect(call.instructions).toEqual([]);
  });

  it("gives every rep the same hash, though the order differs", () => {
    expect(batchedCalls(bank, 1)[0]!.statementsHash).toBe(batchedCalls(bank, 4)[0]!.statementsHash);
  });
});

describe("verdictCalls", () => {
  it("sends each unbatched statement alone, with the bank's solo instructions", () => {
    const calls = verdictCalls(makeBank());
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      unit: "verdict",
      statementIds: ["verdict"],
      instructions: ["Clipped carousel items are a feature."],
    });
  });
});

describe("single track", () => {
  const bank = makeBank();

  it("re-asks only batched statements a defect flips", () => {
    expect(singleStatements(bank).map((s) => s.id)).toEqual(["logo", "button", "spinner"]);
  });

  it("asks each on its flip image, the control and one other defect image", () => {
    const logo = bank.statements.find((s) => s.id === "logo")!;
    expect(singleImagesFor(bank, logo)).toEqual(["clean.png", "bug_a.png", "bug_b.png"]);
  });

  it("never picks a skipped image as the comparison image", () => {
    const logo = {
      ...bank.statements.find((s) => s.id === "logo")!,
      skip: [{ file: "bug_b.png", reason: "ambiguous there" }],
    };
    expect(singleImagesFor(bank, logo)).toEqual(["clean.png", "bug_a.png"]);
  });

  it("plans one single-statement call per statement for an image, with no instructions", () => {
    const calls = singleCalls(bank, "bug_a.png");
    expect(calls.map((c) => c.unit)).toEqual(["button", "logo", "spinner"]);
    for (const call of calls) {
      expect(call.statementIds).toHaveLength(1);
      expect(call.instructions).toEqual([]);
    }
  });

  it("gives a single call a different hash from the batch holding the same statement", () => {
    const single = singleCalls(bank, "bug_a.png").find((c) => c.unit === "logo")!;
    expect(single.statementsHash).not.toBe(batchedCalls(bank, 1)[0]!.statementsHash);
  });
});

describe("planCells", () => {
  const bank = makeBank();
  const reps = { batched: 2, verdict: 2, single: 1 };

  it("covers every image, rep and track", () => {
    const cells = planCells(bank, { tracks: ["batched", "verdict", "single"], reps });
    expect(cells.filter((c) => c.track === "batched")).toHaveLength(3 * 2);
    expect(cells.filter((c) => c.track === "verdict")).toHaveLength(3 * 2);
    expect(cells.filter((c) => c.track === "single")).toHaveLength(3);
  });

  it("matches callsFor for each cell", () => {
    for (const cell of planCells(bank, { tracks: ["batched", "single"], reps })) {
      expect(cell.calls).toEqual(callsFor(bank, cell.track, cell.filename, cell.rep));
    }
  });

  it("honours an image filter", () => {
    const cells = planCells(bank, { tracks: ["verdict"], reps, images: ["bug_b.png"] });
    expect(cells.map((c) => c.filename)).toEqual(["bug_b.png", "bug_b.png"]);
  });

  it("omits cells that would make no call", () => {
    const noSingles = makeBank();
    for (const s of noSingles.statements) {
      if (s.batch !== null) s.flips = s.flips.map((f) => ({ ...f, role: "collateral" as const }));
    }
    expect(planCells(noSingles, { tracks: ["single"], reps })).toEqual([]);
  });
});

describe("libraryLabel", () => {
  it("reports the package version and a stable prompt hash", () => {
    const label = libraryLabel();
    expect(label.libraryVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(label.libraryPromptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(libraryLabel()).toEqual(label);
  });
});
