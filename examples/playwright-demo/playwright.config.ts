import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { config as loadEnv } from "dotenv";
import { MOBILE } from "./tests/device.js";

// API keys: a local .env wins, then the repo root's .env. visualAI() picks the
// provider from whichever of ANTHROPIC_API_KEY / OPENAI_API_KEY / GOOGLE_API_KEY
// (or OPENROUTER_API_KEY) is set; VISUAL_AI_MODEL overrides the default model.
loadEnv({ path: fileURLToPath(new URL("./.env", import.meta.url)), quiet: true });
loadEnv({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

const PORT = Number(process.env.PORT ?? 4173);

export default defineConfig({
  testDir: "./tests",
  // Each test makes one or more model calls, which take seconds, not milliseconds.
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  // No retries: the "BUG:" tests fail on purpose, and retrying them only
  // repeats the same model calls.
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Phone only: every screenshot, recording and frame burst is taken at mobile size.
    ...MOBILE,
    // PW_CHANNEL=chrome uses your installed Google Chrome instead of Playwright's Chromium.
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node server.mjs",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT) },
  },
});
