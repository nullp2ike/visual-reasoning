import { test, expect, variant, type Bug } from "./fixtures.js";

// ask(): an open question. There is no pass/fail of its own: it returns a
// summary plus prioritised issues, and the test decides which ones block.

// Scope the question to what a screenshot can show; left open, models also
// raise product and UX opinions (missing payment fields, wording) as issues.
const QUESTION =
  "You are reviewing a screenshot of an e-commerce checkout page on a phone before release. List visual and content defects only: broken or missing images, placeholder or garbled text, invalid values, error messages, and layout or rendering problems. Do not comment on missing features, page flow or business decisions.";

const CASES: Bug[][] = [[], ["nan-price", "placeholder", "error-banner"]];

test.describe("ask()", () => {
  for (const bugs of CASES) {
    test(`exploratory review finds no serious defects · ${variant(bugs)}`, async ({
      ai,
      shoot,
    }) => {
      const result = await ai.ask(await shoot(bugs), QUESTION, {
        // Known product states, so the model does not report them as defects.
        instructions: [
          "Stock labels such as 'In stock' (green) and 'Backordered' (red) are intended statuses, not errors",
        ],
      });
      await test.info().attach("ask result", {
        body: JSON.stringify(result, null, 2),
        contentType: "application/json",
      });

      const serious = result.issues
        .filter((i) => i.priority !== "minor")
        .map((i) => `[${i.priority}] ${i.description}`);
      expect(serious, result.summary).toEqual([]);
    });
  }
});
