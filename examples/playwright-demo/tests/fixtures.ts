import { test as base, expect } from "@playwright/test";
import {
  visualAI,
  formatCheckResult,
  formatCompareResult,
  type CheckResult,
  type CompareResult,
  type VisualAIClient,
} from "visual-ai-assertions";

/** Every defect the demo shop can seed via `?bugs=`. Kept in sync with site/app.js and styles.css. */
export const BUGS = [
  // content()
  "placeholder",
  "nan-price",
  "broken-image",
  "error-banner",
  // layout()
  "overlap",
  "overflow",
  "misalign",
  // accessibility()
  "low-contrast",
  "color-only",
  // pageLoad()
  "skeleton",
  // elementsVisible() / elementsHidden()
  "missing-cta",
  "unreadable-label",
  "spinner",
  "modal",
  // check()
  "wrong-total",
  // check() on video
  "toast-error",
] as const;
export type Bug = (typeof BUGS)[number];

/** URL of the shop with the given bugs seeded. */
export function shopUrl(bugs: readonly Bug[] = []): string {
  return bugs.length === 0 ? "/" : `/?bugs=${bugs.join(",")}`;
}

/**
 * Test-title suffix for a page variant. Clean pages are expected to pass; a
 * "BUG" page fails on purpose, and the failure message is the library naming
 * the defect.
 */
export function variant(bugs: readonly Bug[]): string {
  return bugs.length === 0 ? "clean page" : `BUG: ${bugs.join(" + ")}`;
}

/** One labelled column of a side-by-side attachment. */
export interface Panel {
  label: string;
  image: Buffer;
}

interface Fixtures {
  /**
   * Opens the shop with the given bugs and returns a full-page screenshot.
   * Pass `{ attach: false }` when the test attaches its own view of it instead.
   */
  shoot: (bugs?: readonly Bug[], options?: { attach?: boolean }) => Promise<Buffer>;
  /** Attaches the images next to each other as one PNG, for before/after review in the report. */
  sideBySide: (name: string, panels: readonly Panel[]) => Promise<void>;
}

interface WorkerFixtures {
  /** One client per worker. Provider and model come from env (see playwright.config.ts). */
  ai: VisualAIClient;
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  ai: [
    // eslint-disable-next-line no-empty-pattern -- Playwright fixtures require object destructuring
    async ({}, use) => {
      await use(visualAI());
    },
    { scope: "worker" },
  ],

  shoot: async ({ page }, use, testInfo) => {
    await use(async (bugs = [], { attach = true } = {}) => {
      await page.goto(shopUrl(bugs));
      await page.waitForLoadState("networkidle");
      const screenshot = await page.screenshot({ fullPage: true });
      if (!attach) return screenshot;
      await testInfo.attach(`screenshot${bugs.length ? ` (${bugs.join(", ")})` : ""}`, {
        body: screenshot,
        contentType: "image/png",
      });
      return screenshot;
    });
  },

  // Lays the images out in a scratch desktop page and screenshots it, so no
  // image library is needed. A separate page keeps the test's phone page untouched.
  sideBySide: async ({ browser }, use, testInfo) => {
    await use(async (name, panels) => {
      const COLUMN = 400;
      const page = await browser.newPage({
        viewport: { width: (COLUMN + 24) * panels.length + 24, height: 600 },
        deviceScaleFactor: 2,
      });
      try {
        const figures = panels
          .map(
            ({ label, image }) =>
              `<figure><figcaption>${label}</figcaption><img src="data:image/png;base64,${image.toString("base64")}"></figure>`,
          )
          .join("");
        await page.setContent(
          `<style>
            body { margin: 0; padding: 24px; display: flex; gap: 24px; align-items: flex-start;
                   background: #fff; font: 600 18px/1.3 Arial, sans-serif; color: #222; }
            figure { margin: 0; width: ${COLUMN}px; }
            figcaption { margin-bottom: 10px; }
            img { display: block; width: 100%; border: 1px solid #ccc; }
          </style>${figures}`,
        );
        await page.waitForFunction(() =>
          Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
        );
        const body = await page.screenshot({ fullPage: true });
        await testInfo.attach(name, { body, contentType: "image/png" });
      } finally {
        await page.close();
      }
    });
  },
});

export { expect };

/** Attaches the human-readable verdict to the HTML report, pass or fail. */
export async function report(label: string, result: CheckResult | CompareResult): Promise<void> {
  const text =
    "changes" in result ? formatCompareResult(result, label) : formatCheckResult(result, label);
  await test.info().attach(`verdict: ${label}`, { body: text, contentType: "text/plain" });
}
