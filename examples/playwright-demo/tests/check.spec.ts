import { assertVisualResult } from "visual-ai-assertions";
import { test, report, variant, type Bug } from "./fixtures.js";

// check(): your own natural-language statements, each graded true/false.
// Best for business rules a template cannot know about.

const STATEMENTS = [
  "The order summary Total reads €84.00, the €78.00 subtotal plus €6.00 shipping",
  "The header cart badge shows the number 2",
  'There is a "Place order" button below the totals',
];

const CASES: Bug[][] = [[], ["wrong-total"]];

test.describe("check()", () => {
  for (const bugs of CASES) {
    test(`checkout business rules hold · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.check(await shoot(bugs), STATEMENTS);
      await report(`check · ${variant(bugs)}`, result);

      // Throws VisualAIAssertionError with a per-statement breakdown on failure.
      assertVisualResult(result, "checkout");
    });
  }
});
