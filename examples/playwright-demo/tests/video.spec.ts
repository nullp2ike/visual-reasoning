import { readFile } from "node:fs/promises";
import type { Browser, Page } from "@playwright/test";
import { assertVisualResult, type TimestampedFrameInput } from "visual-ai-assertions";
import { MOBILE } from "./device.js";
import { test, report, shopUrl, variant, type Bug } from "./fixtures.js";

// check() and ask() also accept video and frame sequences. Both tests below
// cover the add-to-cart toast, which is on screen for only a couple of
// seconds: something a single screenshot taken at the wrong moment misses.

const STATEMENTS = [
  "After the Add to cart button is clicked, a confirmation toast saying the item was added to the cart appears",
  "The header cart badge changes from 2 to 3",
];

// The first card, so the header cart badge is still on screen after the click.
const addMug = (page: Page) => page.locator('[data-product="mug"] .add').click();

/**
 * Records the interaction with Playwright's built-in video capture.
 * Needs Playwright's ffmpeg: `npx playwright install ffmpeg`.
 */
async function recordVideo(browser: Browser, baseURL: string, bugs: Bug[]): Promise<Buffer> {
  const context = await browser.newContext({
    ...MOBILE,
    baseURL,
    recordVideo: { dir: test.info().outputPath("video"), size: MOBILE.viewport },
  });
  const page = await context.newPage();
  await page.goto(shopUrl(bugs));
  // Long enough for the sampled frames to include the page before the click.
  await page.waitForTimeout(1500);
  await addMug(page);
  await page.waitForTimeout(2000);
  await context.close(); // flushes the video to disk
  const path = await page.video()?.path();
  if (!path) throw new Error("Playwright did not record a video");
  const video = await readFile(path);
  await test.info().attach("recording", { body: video, contentType: "video/webm" });
  return video;
}

/**
 * Takes a burst of screenshots around the interaction instead. No ffmpeg at
 * all: the frames go to the model as a FramesInput timeline.
 */
async function captureFrames(page: Page, bugs: Bug[]): Promise<TimestampedFrameInput[]> {
  await page.goto(shopUrl(bugs));
  const start = Date.now();
  const frames: TimestampedFrameInput[] = [];
  const grab = async () =>
    frames.push({ image: await page.screenshot(), timestampSeconds: (Date.now() - start) / 1000 });

  await grab();
  await addMug(page);
  for (let i = 0; i < 4; i++) {
    await grab();
    await page.waitForTimeout(400);
  }
  return frames;
}

const CASES: Bug[][] = [[], ["toast-error"]];

test.describe("check() on a Playwright video recording", () => {
  for (const bugs of CASES) {
    test(`add to cart confirms · ${variant(bugs)}`, async ({ ai, browser, baseURL }) => {
      const result = await ai.check(await recordVideo(browser, baseURL!, bugs), STATEMENTS);
      await report(`video · ${variant(bugs)}`, result);
      // Video results also say when each statement became true (timestampSeconds).
      assertVisualResult(result, "add to cart");
    });
  }
});

test.describe("check() on a screenshot burst (FramesInput)", () => {
  for (const bugs of CASES) {
    test(`add to cart confirms · ${variant(bugs)}`, async ({ ai, page }) => {
      const result = await ai.check({ frames: await captureFrames(page, bugs) }, STATEMENTS);
      await report(`frames · ${variant(bugs)}`, result);
      assertVisualResult(result, "add to cart");
    });
  }
});
