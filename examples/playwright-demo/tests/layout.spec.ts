import { assertVisualResult } from "visual-ai-assertions";
import { test, report, variant, type Bug } from "./fixtures.js";

// layout(): overlap, overflow, alignment.

const CASES: Bug[][] = [[], ["overlap"], ["overflow"], ["misalign"]];

test.describe("layout()", () => {
  for (const bugs of CASES) {
    test(`layout is sound · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.layout(await shoot(bugs));
      await report(`layout · ${variant(bugs)}`, result);
      assertVisualResult(result, "layout");
    });
  }
});
