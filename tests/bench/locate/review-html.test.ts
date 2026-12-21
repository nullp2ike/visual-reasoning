import { describe, expect, it } from "vitest";
import type { ImageSize } from "../../../bench/locate/src/ground-truth.js";
import { buildLocateReviewHtml, buildReviewModel } from "../../../bench/locate/src/review-html.js";
import { box, makeBank, target } from "./fixtures.js";

function sizes(files: readonly string[]): Map<string, ImageSize> {
  return new Map(files.map((file) => [file, { width: 100, height: 200 }]));
}

/** The markup of one image's section, from its opening tag to the next section's. */
function sectionOf(html: string, file: string): string {
  const section = html
    .split('<section class="shot" ')
    .slice(1)
    .find((s) => s.startsWith(`data-file="${file}"`));
  if (!section) throw new Error(`no section for ${file}`);
  return section;
}

/** The markup of one card within a section. */
function cardOf(section: string, id: string): string {
  const card = section
    .split('<article class="card" ')
    .slice(1)
    .find((c) => c.startsWith(`data-key="${id}@`));
  if (!card) throw new Error(`no card for ${id}`);
  return card;
}

describe("buildReviewModel", () => {
  const bank = makeBank();
  const model = buildReviewModel(bank, sizes(bank.images));

  it("counts targets, pairs and absent pairs", () => {
    expect(model.targets).toBe(3);
    expect(model.pairs).toBe(4);
    expect(model.absent).toBe(1);
  });

  it("has an image per screenshot a target runs on, the control first", () => {
    expect(model.images.map((i) => [i.file, i.control, i.cards.length])).toEqual([
      ["clean.png", true, 3],
      ["bug_a.png", false, 1],
    ]);
  });

  it("numbers the distinct regions of an image and points each card at them", () => {
    const [control] = model.images;
    expect(control?.regions.map((r) => [r.number, r.box])).toEqual([
      [1, box(0, 0)],
      [2, box(0, 20)],
      [3, box(0, 40)],
    ]);
    const links = control?.cards.find((c) => c.id === "links");
    expect(links?.boxes.map((b) => b.number)).toEqual([2, 3]);
    expect(links?.sig).toBe("0,20,10,10;0,40,10,10");
    expect(links?.key).toBe("links@clean.png");
  });

  it("gives a present target a zoomed view and an absent one none", () => {
    const [control] = model.images;
    const logo = control?.cards.find((c) => c.id === "logo");
    expect(logo?.view?.height).toBeLessThan(200);
    expect(control?.cards.find((c) => c.id === "cart")?.view).toBeNull();
  });

  it("puts the control first even when the bank lists it later", () => {
    const reordered = makeBank({ images: ["bug_a.png", "clean.png", "bug_b.png"] });
    const files = buildReviewModel(reordered, sizes(reordered.images)).images.map((i) => i.file);
    expect(files).toEqual(["clean.png", "bug_a.png"]);
  });

  it("fails on an image whose size is unknown", () => {
    expect(() => buildReviewModel(bank, new Map())).toThrow(/size of clean\.png/);
  });
});

describe("buildLocateReviewHtml", () => {
  const bank = makeBank();
  const html = buildLocateReviewHtml(
    { dataset: "golden", bank, imageSizes: sizes(bank.images) },
    { imageBase: "../shots/" },
  );

  it("is a titled page that says what the bank holds", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<h1>Hit regions</h1>");
    expect(html).toContain("<code>golden</code>");
    expect(html).toContain("bank revision 1");
    expect(html).toContain("3 targets · 4 (target, image) pairs · 1 absent");
  });

  it("has a section and a picker entry per image with targets", () => {
    expect(html.split('<section class="shot" ').length - 1).toBe(2);
    expect(html).toContain('<option value="clean.png">');
    expect(html).toContain('<option value="bug_a.png">');
    expect(html).not.toContain("bug_b.png");
  });

  it("draws the whole screenshot with each distinct region outlined and numbered once", () => {
    const section = sectionOf(html, "clean.png");
    const full = section.slice(section.indexOf('<svg class="full"'), section.indexOf("</svg>"));
    expect(full).toContain('viewBox="0 0 100 200"');
    expect(full).toContain('<image href="../shots/clean.png" width="100" height="200"/>');
    expect(full.split('<g class="r" ').length - 1).toBe(3);
    expect(full).toMatch(
      /<g class="r" data-n="2"><rect class="o" x="0" y="20" width="10" height="10" fill="none" stroke="#e6007a"/,
    );
  });

  it("has a card per target with its description, kind, regions and coordinates", () => {
    const card = cardOf(sectionOf(html, "clean.png"), "links");
    expect(card).toContain('data-sig="0,20,10,10;0,40,10,10"');
    expect(card).toContain('data-n="2 3"');
    expect(card).toContain("The links element");
    expect(card).toContain("multi-match");
    expect(card).toContain("x 0 · y 20 · 10 × 10 · centre (5, 25)");
    expect(card).toContain("x 0 · y 40 · 10 × 10 · centre (5, 45)");
  });

  it("zooms each card's picture on its regions", () => {
    const card = cardOf(sectionOf(html, "clean.png"), "logo");
    const view = /<svg class="crop"[^>]*viewBox="(\d+) (\d+) (\d+) (\d+)"/.exec(card);
    expect(Number(view?.[4])).toBeLessThan(200);
    expect(card).toContain('<image href="../shots/clean.png" width="100" height="200"/>');
  });

  it("says an absent element is absent and draws no picture for it", () => {
    const card = cardOf(sectionOf(html, "clean.png"), "cart");
    expect(card).toContain("Not on this screen");
    expect(card).not.toContain('<svg class="crop"');
    expect(card).toContain('data-sig=""');
  });

  it("shows why a defect image is run for a target", () => {
    const card = cardOf(sectionOf(html, "bug_a.png"), "logo");
    expect(card).toContain("logo moved down");
    expect(card).toContain("x 50 · y 50 · 10 × 10 · centre (55, 55)");
  });

  it("stars the region the first candidate must land in", () => {
    const ranked = makeBank({
      targets: [
        target({
          id: "ranked",
          kind: "purpose",
          boxes: [{ ...box(0, 100), primary: true }, box(0, 10)],
        }),
      ],
    });
    const page = buildLocateReviewHtml({
      dataset: "golden",
      bank: ranked,
      imageSizes: sizes(ranked.images),
    });
    const card = cardOf(sectionOf(page, "clean.png"), "ranked");
    expect(card).toContain("[2★, 1]");
    expect(card).toContain("first candidate must land here");
  });

  it("escapes what the bank says", () => {
    const tricky = makeBank({
      targets: [target({ id: "tag", description: 'The <b> "bold" & brave' })],
    });
    const page = buildLocateReviewHtml({
      dataset: "golden",
      bank: tricky,
      imageSizes: sizes(tricky.images),
    });
    expect(page).toContain("The &lt;b&gt; &quot;bold&quot; &amp; brave");
    expect(page).not.toContain("The <b> ");
  });

  it("keeps review marks per dataset", () => {
    expect(html).toContain('const STORE = "locate-review:golden"');
  });
});
