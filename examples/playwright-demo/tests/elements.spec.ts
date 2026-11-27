import { assertVisualResult } from "visual-ai-assertions";
import { test, report, variant, type Bug } from "./fixtures.js";

// elementsVisible() / elementsHidden(): presence checks for named elements,
// described the way a tester would describe them, no selectors needed.

const MUST_SEE = [
  "Kiln & Co. logo in the header",
  "Three product cards, each with a photo and a price",
  "Order summary with a total",
  "Place order button",
];
const MUST_NOT_SEE = ["Loading spinner", "Newsletter sign-up modal"];

test.describe("elementsVisible()", () => {
  for (const bugs of [[], ["missing-cta"]] as Bug[][]) {
    test(`key checkout elements are on screen · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.elementsVisible(await shoot(bugs), MUST_SEE);
      await report(`elementsVisible · ${variant(bugs)}`, result);
      assertVisualResult(result, "key elements");
    });
  }

  // requireCorrectRendering also fails an element that is present but badly
  // rendered, here a Place order label that barely contrasts with its fill.
  for (const bugs of [[], ["unreadable-label"]] as Bug[][]) {
    test(`Place order button renders correctly · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.elementsVisible(await shoot(bugs), ["Place order button"], {
        requireCorrectRendering: true,
      });
      await report(`elementsVisible + requireCorrectRendering · ${variant(bugs)}`, result);
      assertVisualResult(result, "Place order button");
    });
  }
});

test.describe("elementsHidden()", () => {
  for (const bugs of [[], ["spinner"], ["modal"]] as Bug[][]) {
    test(`no spinner or modal left behind · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.elementsHidden(await shoot(bugs), MUST_NOT_SEE);
      await report(`elementsHidden · ${variant(bugs)}`, result);
      assertVisualResult(result, "settled page");
    });
  }
});
