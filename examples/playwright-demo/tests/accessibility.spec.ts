import { Accessibility, assertVisualResult } from "visual-ai-assertions";
import { test, report, variant, type Bug } from "./fixtures.js";

// accessibility(): contrast, readability, interactive visibility, colour
// blindness, and meaning conveyed by colour alone. `checks` narrows it.

const CHECKS = [Accessibility.CONTRAST, Accessibility.COLOR_ALONE];
const CASES: Bug[][] = [[], ["low-contrast"], ["color-only"]];

test.describe("accessibility()", () => {
  for (const bugs of CASES) {
    test(`contrast and colour-alone checks pass · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.accessibility(await shoot(bugs), { checks: CHECKS });
      await report(`accessibility · ${variant(bugs)}`, result);
      assertVisualResult(result, "accessibility");
    });
  }
});
