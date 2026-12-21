import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TARGETS_FILE,
  bankProblems,
  boundsProblems,
  boxesFor,
  boxesIntersect,
  loadTargets,
  locateResultsDir,
  parseTargets,
  plannedCells,
  resolveLocateDataset,
} from "../../../bench/locate/src/ground-truth.js";
import { datasetFrom } from "../../../bench/shared/dataset.js";
import { box, makeBank, target } from "./fixtures.js";

describe("boxesIntersect", () => {
  it("is true for overlapping boxes and for one inside another", () => {
    expect(boxesIntersect(box(0, 0, 10, 10), box(5, 5, 10, 10))).toBe(true);
    expect(boxesIntersect(box(0, 0, 100, 100), box(40, 40, 5, 5))).toBe(true);
  });

  it("is false for boxes that only share an edge", () => {
    expect(boxesIntersect(box(0, 0, 10, 10), box(10, 0, 10, 10))).toBe(false);
    expect(boxesIntersect(box(0, 0, 10, 10), box(0, 10, 10, 10))).toBe(false);
  });
});

describe("boxesFor", () => {
  const logo = target({
    id: "logo",
    boxes: [box(1, 1)],
    overrides: [
      { file: "moved.png", boxes: [box(9, 9)], note: "moved" },
      { file: "gone.png", boxes: [], note: "removed" },
      { file: "dimmed.png", note: "same place, lower contrast" },
    ],
  });

  it("uses the control boxes where the image has no override", () => {
    expect(boxesFor(logo, "clean.png")).toEqual([box(1, 1)]);
  });

  it("uses an override's boxes, including an empty list for an absent element", () => {
    expect(boxesFor(logo, "moved.png")).toEqual([box(9, 9)]);
    expect(boxesFor(logo, "gone.png")).toEqual([]);
  });

  it("falls back to the control boxes for an override that lists none", () => {
    expect(boxesFor(logo, "dimmed.png")).toEqual([box(1, 1)]);
  });
});

describe("plannedCells", () => {
  it("runs every target on the control and only on the images that override it", () => {
    const cells = plannedCells(makeBank());
    expect(cells.map((c) => `${c.target.id}@${c.file}`)).toEqual([
      "logo@clean.png",
      "logo@bug_a.png",
      "links@clean.png",
      "cart@clean.png",
    ]);
    expect(cells[1]?.boxes).toEqual([box(50, 50)]);
    expect(cells[1]?.note).toBe("logo moved down");
    expect(cells[0]?.note).toBeNull();
  });
});

describe("bankProblems", () => {
  it("accepts the fixture bank", () => {
    expect(bankProblems(makeBank())).toEqual([]);
  });

  it("reports a control that is not listed and an image listed twice", () => {
    const problems = bankProblems(
      makeBank({ control: "other.png", images: ["clean.png", "clean.png", "bug_a.png"] }),
    );
    expect(problems).toContain('control "other.png" is not in images');
    expect(problems).toContain("image listed twice: clean.png");
  });

  it("reports duplicate ids and descriptions that read the same", () => {
    const problems = bankProblems(
      makeBank({
        targets: [
          target({ id: "a", description: "The  Search field" }),
          target({ id: "a", description: "the search field" }),
        ],
      }),
    );
    expect(problems).toContain("target id used twice: a");
    expect(problems).toContain("targets share a description: a, a");
  });

  it("reports overrides on unknown images, on the control, and listed twice", () => {
    const problems = bankProblems(
      makeBank({
        targets: [
          target({
            id: "logo",
            overrides: [
              { file: "nope.png", note: "x" },
              { file: "clean.png", note: "x" },
              { file: "bug_a.png", note: "x" },
              { file: "bug_a.png", note: "x" },
            ],
          }),
        ],
      }),
    );
    expect(problems).toContain('logo: unknown image "nope.png"');
    expect(problems).toContain('logo: the control cannot be overridden; change "boxes" instead');
    expect(problems).toContain("logo: overrides lists bug_a.png twice");
  });

  it("reports boxes of one target that overlap, on the control and in an override", () => {
    const problems = bankProblems(
      makeBank({
        targets: [
          target({
            id: "links",
            kind: "multi-match",
            boxes: [box(0, 0, 20, 20), box(10, 10, 20, 20)],
            overrides: [
              { file: "bug_a.png", boxes: [box(0, 0, 5, 5), box(1, 1, 5, 5)], note: "x" },
            ],
          }),
        ],
      }),
    );
    expect(problems).toContain("links on clean.png: boxes 1 and 2 overlap");
    expect(problems).toContain("links on bug_a.png: boxes 1 and 2 overlap");
  });

  it("requires primary boxes to come first", () => {
    const problems = bankProblems(
      makeBank({
        targets: [
          target({
            id: "search",
            kind: "purpose",
            boxes: [box(0, 0), { ...box(0, 50), primary: true }],
          }),
        ],
      }),
    );
    expect(problems).toContain("search on clean.png: primary boxes must be listed first");
  });

  it("requires a multi-match target to match at least twice on the control", () => {
    const problems = bankProblems(
      makeBank({ targets: [target({ id: "links", kind: "multi-match", boxes: [box(0, 0)] })] }),
    );
    expect(problems).toContain(
      "links: a multi-match target needs two or more boxes on the control",
    );
  });

  it("requires any other kind with several control boxes to name a primary", () => {
    const tied = target({ id: "search", kind: "purpose", boxes: [box(0, 0), box(0, 50)] });
    expect(bankProblems(makeBank({ targets: [tied] }))).toContain(
      "search: several boxes on the control but no primary; mark one or make it multi-match",
    );
    const ranked = { ...tied, boxes: [{ ...box(0, 0), primary: true as const }, box(0, 50)] };
    expect(bankProblems(makeBank({ targets: [ranked] }))).toEqual([]);
  });
});

describe("boundsProblems", () => {
  it("reports a box that reaches past the edge of its image", () => {
    const bank = makeBank({
      targets: [
        target({
          id: "logo",
          boxes: [box(95, 0, 10, 10)],
          overrides: [{ file: "bug_a.png", boxes: [box(0, 195, 10, 10)], note: "x" }],
        }),
      ],
    });
    const sizes = new Map([
      ["clean.png", { width: 100, height: 200 }],
      ["bug_a.png", { width: 100, height: 200 }],
    ]);
    expect(boundsProblems(bank, sizes)).toEqual([
      "logo on clean.png: box 1 reaches outside the 100x200 image",
      "logo on bug_a.png: box 1 reaches outside the 100x200 image",
    ]);
  });

  it("accepts a box that touches the edge exactly", () => {
    const bank = makeBank({ targets: [target({ id: "logo", boxes: [box(90, 190, 10, 10)] })] });
    const sizes = new Map([["clean.png", { width: 100, height: 200 }]]);
    expect(boundsProblems(bank, sizes)).toEqual([]);
  });
});

describe("parseTargets", () => {
  it("returns a valid bank unchanged", () => {
    const bank = makeBank();
    expect(parseTargets(bank)).toEqual(bank);
  });

  it("names the field that fails the schema", () => {
    const raw = { ...makeBank(), revision: 0 };
    expect(() => parseTargets(raw)).toThrow(/Invalid targets\.json:\n- revision:/);
  });

  it("rejects unknown keys, so a typo cannot be silently ignored", () => {
    const raw = { ...makeBank(), targets: [{ ...target({ id: "a" }), boxs: [] }] };
    expect(() => parseTargets(raw)).toThrow(/Invalid targets\.json/);
  });

  it("lists every structural problem at once", () => {
    const raw = makeBank({
      control: "other.png",
      targets: [target({ id: "a" }), target({ id: "a", description: "something else" })],
    });
    expect(() => parseTargets(raw)).toThrow(
      /control "other\.png" is not in images\n- target id used twice: a/,
    );
  });
});

describe("loadTargets", () => {
  let dir: string;

  async function writePng(name: string, width = 100, height = 200): Promise<void> {
    const png = await sharp({ create: { width, height, channels: 3, background: "#fff" } })
      .png()
      .toBuffer();
    await writeFile(join(dir, name), png);
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "locate-targets-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("loads the bank and reads each image's size", async () => {
    await writeFile(join(dir, TARGETS_FILE), JSON.stringify(makeBank()));
    for (const name of ["clean.png", "bug_a.png", "bug_b.png"]) await writePng(name);
    const { bank, imageSizes } = await loadTargets(dir);
    expect(bank.targets).toHaveLength(3);
    expect(imageSizes.get("bug_a.png")).toEqual({ width: 100, height: 200 });
  });

  it("fails when a listed image is missing", async () => {
    await writeFile(join(dir, TARGETS_FILE), JSON.stringify(makeBank()));
    await writePng("clean.png");
    await expect(loadTargets(dir)).rejects.toThrow(
      /lists image\(s\) not in .*bug_a\.png, bug_b\.png/,
    );
  });

  it("fails when a box lies outside its image", async () => {
    const bank = makeBank({ targets: [target({ id: "logo", boxes: [box(95, 0, 10, 10)] })] });
    await writeFile(join(dir, TARGETS_FILE), JSON.stringify(bank));
    for (const name of ["clean.png", "bug_a.png", "bug_b.png"]) await writePng(name);
    await expect(loadTargets(dir)).rejects.toThrow(/box 1 reaches outside the 100x200 image/);
  });

  it("fails with the path when the file is not JSON", async () => {
    await writeFile(join(dir, TARGETS_FILE), "{ not json");
    await expect(loadTargets(dir)).rejects.toThrow(new RegExp(`Cannot read .*${TARGETS_FILE}`));
  });
});

describe("dataset resolution", () => {
  it("defaults to golden and namespaces results under locate/", () => {
    const dataset = resolveLocateDataset();
    expect(dataset.id).toBe("golden");
    expect(locateResultsDir(dataset)).toBe(join(dataset.resultsDir, "locate"));
  });

  it("fails for a dataset without a targets file", () => {
    expect(() => resolveLocateDataset(datasetFrom("no-such-dataset").id)).toThrow(/not found/);
  });
});
