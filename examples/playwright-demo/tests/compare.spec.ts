import { assertVisualCompareResult } from "visual-ai-assertions";
import { test, variant, report, type Bug } from "./fixtures.js";

// compare(): before/after regression check against a known-good baseline.
// pass is false when any change is critical or major. Gemini flash models
// also return an annotated diff image.

const CASES: Bug[][] = [[], ["missing-cta", "nan-price"]];

test.describe("compare()", () => {
  for (const bugs of CASES) {
    test(`no regression against the baseline · ${variant(bugs)}`, async ({
      ai,
      shoot,
      sideBySide,
    }) => {
      // The side-by-side attachment replaces the two separate screenshots.
      const baseline = await shoot([], { attach: false });
      const candidate = await shoot(bugs, { attach: false });
      const result = await ai.compare(baseline, candidate, {
        instructions: ["Ignore anti-aliasing and sub-pixel rendering differences"],
      });
      await report(`compare · ${variant(bugs)}`, result);
      await sideBySide("baseline vs candidate", [
        { label: "Baseline", image: baseline },
        { label: `Candidate (${variant(bugs)})`, image: candidate },
        ...(result.diffImage ? [{ label: "AI diff", image: result.diffImage.data }] : []),
      ]);

      assertVisualCompareResult(result, "checkout regression");
    });
  }
});
