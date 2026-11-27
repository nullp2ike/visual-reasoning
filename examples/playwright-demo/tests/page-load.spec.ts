import { assertVisualResult } from "visual-ai-assertions";
import { test, report, variant, type Bug } from "./fixtures.js";

// pageLoad(): did the page finish loading?

test.describe("pageLoad()", () => {
  for (const bugs of [[], ["skeleton"]] as Bug[][]) {
    test(`page finished loading · ${variant(bugs)}`, async ({ ai, shoot }) => {
      const result = await ai.pageLoad(await shoot(bugs));
      await report(`pageLoad · ${variant(bugs)}`, result);
      assertVisualResult(result, "page load");
    });
  }

  // expectLoaded: false flips it, for asserting on a deliberate mid-load capture.
  test("expectLoaded: false accepts a loading state", async ({ ai, shoot }) => {
    const result = await ai.pageLoad(await shoot(["skeleton"]), { expectLoaded: false });
    await report("pageLoad, expectLoaded:false · skeleton", result);
    assertVisualResult(result, "loading state");
  });
});
