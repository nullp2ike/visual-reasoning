import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  BADGE_COLOURS,
  PRIORITY_COLOURS,
  drawIssueBoxes,
  issueBoxesSvg,
} from "../../src/core/annotate.js";
import { VisualAIImageError } from "../../src/errors.js";
import type { AskIssue, IssueBox } from "../../src/types.js";

const SIZE = { width: 400, height: 800 };

function box(x: number, y: number, width: number, height: number): IssueBox {
  return {
    x: x * SIZE.width,
    y: y * SIZE.height,
    width: width * SIZE.width,
    height: height * SIZE.height,
    normalized: { x, y, width, height },
  };
}

function issue(boxes?: IssueBox[], priority: AskIssue["priority"] = "major"): AskIssue {
  return { priority, category: "layout", description: "d", suggestion: "s", boxes };
}

async function screenshot(width = SIZE.width, height = SIZE.height): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
}

async function pixel(image: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [...data.subarray(at, at + 3)];
}

/** The numbers printed on the badges, in drawing order. */
function badges(svg: string): string[] {
  return [...svg.matchAll(/<text[^>]*>(\d+)<\/text>/g)].map((m) => m[1] ?? "");
}

function badgeRects(svg: string): { x: number; y: number; width: number }[] {
  return [...svg.matchAll(/<rect class="badge" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/g)].map(
    (m) => ({ x: Number(m[1]), y: Number(m[2]), width: Number(m[3]) }),
  );
}

describe("drawIssueBoxes", () => {
  it("outlines the box on a PNG the size of the input", async () => {
    const result = await drawIssueBoxes(await screenshot(), [issue([box(0.25, 0.5, 0.5, 0.25)])]);

    const { format, width, height } = await sharp(result).metadata();
    expect({ format, width, height }).toEqual({ format: "png", ...SIZE });
    // The left edge is outlined; the page outside the box is untouched.
    expect(await pixel(result, 100, 500)).not.toEqual([255, 255, 255]);
    expect(await pixel(result, 20, 500)).toEqual([255, 255, 255]);
  });

  it("keeps the outline visible when a box touches the edges of the image", async () => {
    const result = await drawIssueBoxes(await screenshot(), [issue([box(0, 0, 1, 1)])]);
    const middle = await pixel(result, 200, 400);

    for (const [x, y] of [
      [0, 400],
      [399, 400],
      [200, 799],
    ] as const) {
      expect(await pixel(result, x, y)).not.toEqual(middle);
    }
  });

  it("scales boxes to a copy of the screenshot at another size", async () => {
    const result = await drawIssueBoxes(await screenshot(800, 1600), [
      issue([box(0.25, 0.5, 0.5, 0.25)]),
    ]);

    expect(await pixel(result, 200, 1000)).not.toEqual([255, 255, 255]);
    expect(await pixel(result, 100, 1000)).toEqual([255, 255, 255]);
  });

  it("returns the image unmarked when no issue has a box", async () => {
    const result = await drawIssueBoxes(await screenshot(), [issue([]), issue(undefined)]);

    expect((await sharp(result).stats()).channels[0]?.min).toBe(255);
  });

  it("throws a typed error for an unreadable image", async () => {
    await expect(drawIssueBoxes(Buffer.from("not an image"), [])).rejects.toThrow(
      VisualAIImageError,
    );
  });
});

describe("issueBoxesSvg", () => {
  it("numbers boxes by the issue's position in the list, counting issues without boxes", () => {
    const svg = issueBoxesSvg(SIZE, [
      issue([]),
      issue([box(0.1, 0.1, 0.2, 0.1), box(0.6, 0.1, 0.2, 0.1)]),
      issue([box(0.1, 0.5, 0.2, 0.1)]),
    ]);

    expect(badges(svg)).toEqual(["2", "2", "3"]);
  });

  it("colours boxes by priority", () => {
    const colour = (priority: AskIssue["priority"]) =>
      /stroke="(#\w+)"/.exec(issueBoxesSvg(SIZE, [issue([box(0, 0, 1, 1)], priority)]))?.[1];

    expect(new Set([colour("critical"), colour("major"), colour("minor")]).size).toBe(3);
  });

  it("colours badges by issue number, whatever the priority", () => {
    const place = [box(0.1, 0.2, 0.1, 0.1), box(0.1, 0.6, 0.1, 0.1)];
    const fills = (issues: AskIssue[]) =>
      [...issueBoxesSvg(SIZE, issues).matchAll(/class="badge"[^>]* fill="(#\w+)"/g)].map(
        (m) => m[1],
      );

    const [a, b, c, d] = fills([issue(place, "critical"), issue(place, "critical")]);
    expect(a).toBe(b);
    expect(c).toBe(d);
    expect(a).not.toBe(c);
    expect(fills([issue(place, "minor"), issue(place, "major")])).toEqual([a, b, c, d]);
  });

  it("reuses badge colours once there are more issues than colours", () => {
    const issues = Array.from({ length: BADGE_COLOURS.length + 1 }, () =>
      issue([box(0.1, 0.5, 0.1, 0.1)]),
    );

    expect(badges(issueBoxesSvg(SIZE, issues))).toHaveLength(issues.length);
  });

  it("keeps the badges of issues sharing a box apart", () => {
    const shared = box(0.1, 0.5, 0.5, 0.1);
    const [first, second] = badgeRects(issueBoxesSvg(SIZE, [issue([shared]), issue([shared])]));

    expect(second?.x).toBeGreaterThanOrEqual((first?.x ?? 0) + (first?.width ?? 0));
  });

  it("keeps badges on the image at its edges", () => {
    const [topRight] = badgeRects(issueBoxesSvg(SIZE, [issue([box(0.99, 0, 0.01, 0.01)])]));

    expect(topRight?.y).toBeGreaterThanOrEqual(0);
    expect((topRight?.x ?? 0) + (topRight?.width ?? 0)).toBeLessThanOrEqual(SIZE.width);
  });
});

describe("annotation colours", () => {
  function rgb(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }

  function luminance(hex: string): number {
    const [r, g, b] = rgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a: string, b: string): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (light + 0.05) / (dark + 0.05);
  }

  function distance(a: string, b: string): number {
    const [p, q] = [rgb(a), rgb(b)];
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  }

  it.each(BADGE_COLOURS)("$fill badges have readable numbers", ({ fill, text }) => {
    expect(contrast(fill, text)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps every colour apart from the others, badges and priorities alike", () => {
    const all = [...Object.values(PRIORITY_COLOURS), ...BADGE_COLOURS.map((c) => c.fill)];

    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        expect(distance(a, b), `${a} and ${b}`).toBeGreaterThan(100);
      }
    });
  });
});
