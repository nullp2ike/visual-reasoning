import { describe, expect, it } from "vitest";
import { plannedCells } from "../../../bench/locate/src/ground-truth.js";
import {
  LEGEND_WIDTH,
  buildOverlay,
  legendHeight,
  legendSvg,
  regionsSvg,
} from "../../../bench/locate/src/overlay-svg.js";
import { box, makeBank, target } from "./fixtures.js";

describe("buildOverlay", () => {
  const bank = makeBank({
    targets: [
      target({ id: "lower", boxes: [box(0, 100)] }),
      target({ id: "upper", boxes: [box(50, 10)] }),
      target({ id: "upper-again", description: "Same place, other words", boxes: [box(50, 10)] }),
      target({
        id: "ranked",
        kind: "purpose",
        boxes: [{ ...box(0, 100), primary: true }, box(0, 10)],
      }),
      target({ id: "cart", kind: "icon", boxes: [] }),
    ],
  });
  const cells = plannedCells(bank).filter((c) => c.file === bank.control);
  const overlay = buildOverlay(cells);

  it("numbers each distinct region once, in reading order", () => {
    expect(overlay.regions).toEqual([
      { number: 1, box: box(0, 10) },
      { number: 2, box: box(50, 10) },
      { number: 3, box: box(0, 100) },
    ]);
  });

  it("lists each target with its region numbers in candidate order", () => {
    expect(overlay.entries.map((e) => [e.id, e.regions])).toEqual([
      ["lower", [{ number: 3, primary: false }]],
      ["upper", [{ number: 2, primary: false }]],
      ["upper-again", [{ number: 2, primary: false }]],
      [
        "ranked",
        [
          { number: 3, primary: true },
          { number: 1, primary: false },
        ],
      ],
      ["cart", []],
    ]);
  });
});

describe("buildOverlay row grouping", () => {
  it("numbers a visual row left to right even when its tops differ by a few pixels", () => {
    const bank = makeBank({
      targets: [
        target({ id: "home", boxes: [box(0, 203)] }),
        target({ id: "orders", boxes: [box(60, 200)] }),
        target({ id: "search", boxes: [box(30, 205)] }),
        target({ id: "above", boxes: [box(90, 100)] }),
      ],
    });
    const { regions } = buildOverlay(plannedCells(bank));
    expect(regions.map((r) => r.box.x)).toEqual([90, 0, 30, 60]);
  });
});

describe("regionsSvg", () => {
  it("draws one rectangle and one number per region at the image's size", () => {
    const svg = regionsSvg({ width: 200, height: 400 }, [
      { number: 1, box: box(10, 50, 30, 20) },
      { number: 2, box: box(100, 5, 30, 20) },
    ]);
    expect(svg).toContain('width="200" height="400"');
    expect(svg.match(/<rect class="region"/g)).toHaveLength(2);
    expect(svg).toContain('x="10" y="50" width="30" height="20"');
    expect(svg).toContain(">1</text>");
    expect(svg).toContain(">2</text>");
  });

  it("keeps the number inside the image when the region touches the top edge", () => {
    const svg = regionsSvg({ width: 200, height: 400 }, [{ number: 7, box: box(10, 0, 30, 20) }]);
    const y = Number(/<rect class="badge" x="[\d.]+" y="([-\d.]+)"/.exec(svg)?.[1]);
    expect(y).toBeGreaterThanOrEqual(0);
  });
});

describe("legendSvg", () => {
  const entries = [
    {
      id: "order-now",
      kind: "text" as const,
      description: 'The "Order now" button & <more>',
      regions: [
        { number: 4, primary: true },
        { number: 9, primary: false },
      ],
      note: "Banner is pale",
    },
    { id: "cart", kind: "icon" as const, description: "The cart icon", regions: [], note: null },
  ];

  it("shows region numbers, marks primaries, and labels absent targets", () => {
    const svg = legendSvg("clean.png", entries);
    expect(svg).toContain(`width="${LEGEND_WIDTH}"`);
    expect(svg).toContain("clean.png");
    expect(svg).toContain("[4*, 9] order-now");
    expect(svg).toContain("[absent] cart");
    expect(svg).toContain("Banner is pale");
  });

  it("escapes markup in descriptions", () => {
    const svg = legendSvg("clean.png", entries);
    expect(svg).toContain("The &quot;Order now&quot; button &amp; &lt;more&gt;");
    expect(svg).not.toContain("<more>");
  });

  it("grows with the number of entries and their notes", () => {
    expect(legendHeight(entries)).toBeGreaterThan(legendHeight(entries.slice(1)));
    expect(legendSvg("clean.png", entries)).toContain(`height="${legendHeight(entries)}"`);
  });
});
