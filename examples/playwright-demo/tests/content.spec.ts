import { assertVisualResult } from "visual-ai-assertions";
import { test, report, variant, type Bug } from "./fixtures.js";

// content(): placeholder text, error messages, broken images, overlapping
// elements. `instructions` teach it about defects specific to your app.

const INSTRUCTIONS = [
  "Treat programming values shown to customers, such as NaN, undefined, null or [object Object], as placeholder content",
];

const CASES: Bug[][] = [[], ["placeholder"], ["nan-price"], ["error-banner"], ["broken-image"]];

test.describe("content()", () => {
  for (const bugs of CASES) {
    test(`no content defects · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.content(await shoot(bugs), { instructions: INSTRUCTIONS });
      await report(`content · ${variant(bugs)}`, result);
      assertVisualResult(result, "content");
    });
  }
});
