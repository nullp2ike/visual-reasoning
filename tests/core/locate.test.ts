import { describe, expect, it } from "vitest";
import { PROVIDER_LOCATE_COORDINATES } from "../../src/constants.js";
import { resolveLocateCoordinates, toLocateMatches } from "../../src/core/locate.js";
import { VisualAIConfigError, VisualAIResponseParseError } from "../../src/errors.js";

const ORIGINAL = { width: 1080, height: 2400 };
const SENT = { width: 706, height: 1568 };

function context(coordinates: "normalized" | "pixels", maxMatches = 5) {
  return { coordinates, sentSize: SENT, originalSize: ORIGINAL, maxMatches };
}

describe("resolveLocateCoordinates", () => {
  it("uses the provider's convention for auto and when nothing is asked for", () => {
    for (const provider of ["anthropic", "openai", "google", "openrouter"] as const) {
      expect(resolveLocateCoordinates(undefined, provider)).toBe(
        PROVIDER_LOCATE_COORDINATES[provider],
      );
      expect(resolveLocateCoordinates("auto", provider)).toBe(
        PROVIDER_LOCATE_COORDINATES[provider],
      );
    }
  });

  it("honours an explicit convention on any provider", () => {
    expect(resolveLocateCoordinates("pixels", "google")).toBe("pixels");
    expect(resolveLocateCoordinates("normalized", "anthropic")).toBe("normalized");
  });

  it("rejects a value outside the union", () => {
    expect(() => resolveLocateCoordinates("percent" as never, "openai")).toThrow(
      VisualAIConfigError,
    );
    expect(() => resolveLocateCoordinates("percent" as never, "openai")).toThrow(
      /Invalid locate coordinates: percent/,
    );
  });
});

describe("toLocateMatches", () => {
  it("maps 0-1000 answers onto the original image", () => {
    const matches = toLocateMatches(
      [{ label: "Order now button", x: 500, y: 250 }],
      context("normalized"),
      "raw",
    );
    expect(matches).toEqual([
      { label: "Order now button", point: { x: 540, y: 600 }, normalized: { x: 0.5, y: 0.25 } },
    ]);
  });

  it("maps pixel answers from the resized image back onto the original", () => {
    const matches = toLocateMatches([{ label: "Tab", x: 353, y: 784 }], context("pixels"), "raw");
    expect(matches[0]?.normalized).toEqual({ x: 0.5, y: 0.5 });
    expect(matches[0]?.point).toEqual({ x: 540, y: 1200 });
  });

  it("keeps a point on the far edges inside the image", () => {
    const [normalized] = toLocateMatches(
      [{ label: "corner", x: 1000, y: 1000 }],
      context("normalized"),
      "raw",
    );
    expect(normalized?.point).toEqual({ x: 1079, y: 2399 });
    const [pixels] = toLocateMatches(
      [{ label: "corner", x: 706, y: 1568 }],
      context("pixels"),
      "raw",
    );
    expect(pixels?.point).toEqual({ x: 1079, y: 2399 });
    const [origin] = toLocateMatches([{ label: "origin", x: 0, y: 0 }], context("pixels"), "raw");
    expect(origin?.point).toEqual({ x: 0, y: 0 });
  });

  it("rounds to whole pixels", () => {
    const [match] = toLocateMatches([{ label: "a", x: 333, y: 667 }], context("normalized"), "raw");
    expect(match?.point).toEqual({ x: 360, y: 1601 });
  });

  it("preserves the model's ranking and caps the list at maxMatches", () => {
    const raw = [1, 2, 3, 4].map((n) => ({ label: `m${n}`, x: n * 100, y: n * 100 }));
    const matches = toLocateMatches(raw, context("normalized", 2), "raw");
    expect(matches.map((m) => m.label)).toEqual(["m1", "m2"]);
  });

  it("returns an empty list for no matches", () => {
    expect(toLocateMatches([], context("normalized"), "raw")).toEqual([]);
  });

  it("rejects a 0-1000 answer outside the range, naming the convention", () => {
    const call = () =>
      toLocateMatches([{ label: "a", x: 1403, y: 500 }], context("normalized"), "the raw text");
    expect(call).toThrow(VisualAIResponseParseError);
    expect(call).toThrow(/x=1403.*outside 0-1000/);
    try {
      call();
    } catch (error) {
      expect((error as VisualAIResponseParseError).rawResponse).toBe("the raw text");
    }
  });

  it("rejects a pixel answer outside the image that was sent", () => {
    expect(() =>
      toLocateMatches([{ label: "a", x: 100, y: 1900 }], context("pixels"), "raw"),
    ).toThrow(/y=1900.*outside the 706x1568 image/);
  });

  it("rejects negative and non-finite coordinates", () => {
    expect(() =>
      toLocateMatches([{ label: "a", x: -1, y: 5 }], context("normalized"), "raw"),
    ).toThrow(VisualAIResponseParseError);
    expect(() =>
      toLocateMatches([{ label: "a", x: Number.NaN, y: 5 }], context("pixels"), "raw"),
    ).toThrow(VisualAIResponseParseError);
  });

  it("validates every returned match, including ones beyond the cap", () => {
    const raw = [
      { label: "ok", x: 10, y: 10 },
      { label: "bad", x: 5000, y: 10 },
    ];
    expect(() => toLocateMatches(raw, context("normalized", 1), "raw")).toThrow(
      VisualAIResponseParseError,
    );
  });
});
