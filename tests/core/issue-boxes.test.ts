import { describe, expect, it } from "vitest";
import { VisualAIResponseParseError } from "../../src/errors.js";
import { toIssueBoxes } from "../../src/core/issue-boxes.js";

const normalized = {
  coordinates: "normalized",
  sentSize: { width: 706, height: 1568 },
  originalSize: { width: 1080, height: 2400 },
} as const;

describe("toIssueBoxes", () => {
  it("maps 0-1000 edges to pixels of the original image", () => {
    const boxes = toIssueBoxes(
      [{ left: 100, top: 250, right: 600, bottom: 500 }],
      "Broken image",
      normalized,
      "raw",
    );

    expect(boxes).toEqual([
      {
        x: 108,
        y: 600,
        width: 540,
        height: 600,
        normalized: { x: 0.1, y: 0.25, width: 0.5, height: 0.25 },
      },
    ]);
  });

  it("maps pixel edges of the sent image to pixels of the original image", () => {
    const [box] = toIssueBoxes(
      [{ left: 0, top: 784, right: 353, bottom: 1568 }],
      "Broken image",
      { ...normalized, coordinates: "pixels" },
      "raw",
    );

    expect(box).toMatchObject({ x: 0, y: 1200, width: 540, height: 1200 });
  });

  it("keeps a box at least one pixel in size and on the image", () => {
    const [box] = toIssueBoxes(
      [{ left: 1000, top: 1000, right: 1000, bottom: 1000 }],
      "Corner",
      normalized,
      "raw",
    );

    expect(box).toMatchObject({ x: 1079, y: 2399, width: 1, height: 1 });
  });

  it("returns an empty list for an issue with no place on the image", () => {
    expect(toIssueBoxes([], "Slow page", normalized, "raw")).toEqual([]);
  });

  it.each([
    [{ left: -1, top: 0, right: 10, bottom: 10 }, "left=-1"],
    [{ left: 0, top: 0, right: 1080, bottom: 10 }, "right=1080"],
    [{ left: 0, top: 0, right: 10, bottom: 2400 }, "bottom=2400"],
  ])("rejects an edge outside the convention's range: %j", (box, message) => {
    const convert = () => toIssueBoxes([box], "Broken image", normalized, "raw");

    expect(convert).toThrow(VisualAIResponseParseError);
    expect(convert).toThrow(message);
    expect(convert).toThrow("Broken image");
  });

  it.each([
    { left: 500, top: 0, right: 100, bottom: 10 },
    { left: 0, top: 500, right: 10, bottom: 100 },
  ])("rejects inverted edges: %j", (box) => {
    expect(() => toIssueBoxes([box], "Broken image", normalized, "raw")).toThrow(
      VisualAIResponseParseError,
    );
  });
});
