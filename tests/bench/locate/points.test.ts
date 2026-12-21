import { describe, expect, it } from "vitest";
import { buildPointsModel, viewFor } from "../../../bench/locate/src/points.js";
import { box, scoresFixture } from "./fixtures.js";

const PHONE = { width: 1080, height: 2400 };

describe("viewFor", () => {
  it("shows the whole image for an absent target", () => {
    expect(viewFor([], PHONE)).toEqual({ x: 0, y: 0, width: 1080, height: 2400 });
  });

  it("frames a small element with a margin on every side", () => {
    const heart = box(912, 1452, 90, 90);
    const view = viewFor([heart], PHONE);
    expect(view.x).toBeLessThanOrEqual(heart.x - 40);
    expect(view.y).toBeLessThanOrEqual(heart.y - 40);
    expect(view.x + view.width).toBeGreaterThanOrEqual(heart.x + heart.width + 40);
    expect(view.y + view.height).toBeGreaterThanOrEqual(heart.y + heart.height + 40);
    // Zoomed in: a fraction of the screenshot, not the whole of it.
    expect(view.width).toBeLessThan(300);
  });

  it("stays inside the image when the element sits at an edge", () => {
    const view = viewFor([box(0, 0, 60, 60)], PHONE);
    expect(view.x).toBe(0);
    expect(view.y).toBe(0);
    const corner = viewFor([box(1020, 2340, 60, 60)], PHONE);
    expect(corner.x + corner.width).toBeLessThanOrEqual(1080);
    expect(corner.y + corner.height).toBeLessThanOrEqual(2400);
  });

  it("never gets wider than 2.5 times its height, so a wide element keeps headroom", () => {
    const field = box(48, 252, 984, 132);
    const view = viewFor([field], PHONE);
    expect(view.width / view.height).toBeCloseTo(2.5, 1);
    expect(view.y).toBeLessThan(field.y);
    expect(view.y + view.height).toBeGreaterThan(field.y + field.height);
  });

  it("covers every region of a target with several", () => {
    const view = viewFor([box(100, 300, 80, 80), box(800, 2200, 80, 80)], PHONE);
    expect(view.x).toBeLessThanOrEqual(100);
    expect(view.y).toBeLessThanOrEqual(300);
    expect(view.x + view.width).toBeGreaterThanOrEqual(880);
    expect(view.y + view.height).toBeGreaterThanOrEqual(2280);
    // Never proportionally taller than the screenshot itself.
    expect(view.width / view.height).toBeGreaterThanOrEqual(1080 / 2400 - 0.01);
  });
});

describe("buildPointsModel", () => {
  const model = buildPointsModel(scoresFixture());
  const index = (name: string) => model.series.findIndex((s) => s.series === name);

  it("has one row per (target, image) pair and one cell slot per series", () => {
    expect(model.rows.map((r) => `${r.filename}:${r.targetId}`)).toEqual([
      "clean.png:logo",
      "clean.png:links",
      "clean.png:cart",
      "bug_a.png:logo",
    ]);
    expect(model.rows.every((r) => r.cells.length === model.series.length)).toBe(true);
    expect(model.rows[0]?.image).toEqual({ width: 100, height: 200 });
  });

  it("leaves a null where a series never answered", () => {
    expect(model.rows[1]?.cells[index("sharp · pixels")]).toBeNull();
  });

  it("measures how far each hit was from the centre of its element, in pixels", () => {
    // The logo box is 10x10 at the origin, centre (5, 5); sharp clicked (5, 5) twice.
    expect(model.rows[0]?.cells[index("sharp · normalized")]).toMatchObject({
      correct: 2,
      total: 2,
      centrePx: [0, 0],
      missPx: [],
    });
  });

  it("measures a miss to the nearest pixel of the element", () => {
    const dull = model.rows[0]?.cells[index("dull · normalized")];
    expect(dull?.centrePx).toEqual([0]);
    expect(dull?.missPx).toHaveLength(1);
    // (90, 90) against a box ending at (9, 9).
    expect(dull?.missPx[0]).toBeCloseTo(Math.hypot(81, 81));
  });

  it("measures no distance on an absent target, and counts points outside the view", () => {
    const cart = model.rows[2];
    expect(cart?.boxes).toEqual([]);
    expect(cart?.cells[index("dull · normalized")]).toMatchObject({
      correct: 0,
      total: 1,
      centrePx: [],
      missPx: [],
      outside: 0,
    });
    expect(model.rows[0]?.cells[index("dull · normalized")]?.outside).toBe(1);
  });

  it("summarises each series over the targets that are on screen", () => {
    const sharp = model.series[index("sharp · normalized")];
    // logo x2, links x2, moved logo x2; the absent cart is left out.
    expect(sharp).toMatchObject({ hits: 6, calls: 6, medianCentrePx: 0, medianMissPx: null });
    const dull = model.series[index("dull · normalized")];
    expect(dull).toMatchObject({ hits: 2, calls: 4 });
    expect(dull?.medianMissPx).not.toBeNull();
  });
});
