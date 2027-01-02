# visual-ai-assertions

AI-powered visual assertions for E2E tests. Send screenshots — or short video recordings — to Claude, GPT, Gemini — or Grok, Kimi, Qwen, and GLM via OpenRouter — and get structured, typed results.

Every supported model is benchmarked against hand-labelled screenshots — **[see how they compare](https://nullp2ike.github.io/visual-reasoning/)** ([methodology](#benchmarks)).

To learn more, watch the talk from Nordic Testing Days 2026:

[<img src="https://i.ytimg.com/vi/V8JMO7qaA5k/hqdefault.jpg" alt="Lessons Learned From AI-Powered Visual Reasoning Feedback — Nordic Testing Days 2026" width="480">](https://youtu.be/V8JMO7qaA5k)

**[Lessons Learned From AI-Powered Visual Reasoning Feedback](https://youtu.be/V8JMO7qaA5k)** — Nordic Testing Days 2026

## Installation

```bash
# Install the library (includes OpenAI SDK by default)
npm install visual-ai-assertions

# Optional: install additional provider SDKs
npm install @anthropic-ai/sdk    # for Claude
npm install @google/genai        # for Gemini
# OpenRouter (Grok, Kimi, Qwen, GLM, ...) uses the OpenAI SDK — no extra install

# Zod is a peer dependency (3.25.28 or later, or 4)
npm install zod
```

### System Requirements

Node.js 20.9 or later.

This library uses [sharp](https://sharp.pixelplumbing.com/) for image processing.
Sharp downloads native binaries automatically for most supported platforms.

If installation fails in CI, Docker, or a minimal Linux image:

- See the [sharp installation guide](https://sharp.pixelplumbing.com/install)
- On Alpine Linux, install `vips-dev` with `apk add --no-cache vips-dev`
- On minimal Docker images, use `--platform=linux/amd64` or install the required build tools

## Quick Start

### Playwright + Anthropic

```typescript
import { test, expect } from "@playwright/test";
import { visualAI } from "visual-ai-assertions";

const ai = visualAI();
// Provider auto-inferred from ANTHROPIC_API_KEY env var

test("login page looks correct", async ({ page }) => {
  await page.goto("https://myapp.com/login");
  const screenshot = await page.screenshot();

  const result = await ai.check(screenshot, [
    "A login form is visible with email and password fields",
    "A 'Sign In' button is present and visually enabled",
    "The company logo appears in the header",
    "No error messages are displayed",
  ]);

  // Simple pass/fail
  expect(result.pass).toBe(true);

  // Or inspect individual statements
  for (const stmt of result.statements) {
    expect(stmt.pass, `Failed: ${stmt.statement} — ${stmt.reasoning}`).toBe(true);
  }
});
```

### WebDriverIO + OpenAI

```typescript
import { visualAI } from "visual-ai-assertions";

const ai = visualAI({ model: "gpt-5-mini" });
// Provider inferred from model prefix

describe("Product Page", () => {
  it("should display all required elements", async () => {
    await browser.url("https://myapp.com/products/1");
    const screenshot = await browser.saveScreenshot("./screenshot.png");

    const result = await ai.elementsVisible(screenshot, [
      "Product title",
      "Price tag",
      "Add to Cart button",
      "Product image",
    ]);

    expect(result.pass).toBe(true);
  });
});
```

## API Reference

### `visualAI(config?)`

Create an AI visual analysis instance. Provider is auto-inferred from the model name or API key environment variable.

```typescript
import { visualAI, Provider, Model } from "visual-ai-assertions";

// Minimal — provider inferred from ANTHROPIC_API_KEY env var
const ai = visualAI();

// Explicit configuration
const ai = visualAI({
  model: "claude-sonnet-5-5", // optional, sensible defaults per provider
  apiKey: "sk-...", // optional, defaults to provider env var
  debug: true, // optional, logs prompts/responses to stderr
  maxTokens: 4096, // optional, default 4096
  reasoningEffort: "high", // optional, "low" | "medium" | "high" | "xhigh"
  timeout: 120_000, // optional, ms — defaults to the provider SDK's own timeout
  trackUsage: false, // optional, defaults to false — usage stats to stderr
});

// Use constants for IDE autocomplete
const ai = visualAI({
  model: Model.Anthropic.SONNET_5_5,
});
```

### `ai.check(input, statements, options?)`

Visual assertion against a screenshot or short video. Returns `pass: true` only if ALL statements are true. For video inputs, a statement passes when it is true at any sampled frame.

```typescript
// Single statement
const result = await ai.check(screenshot, "The login button is visible");

// Multiple statements
const result = await ai.check(screenshot, [
  "The login button is visible",
  "No error messages are displayed",
]);

// With instructions
const result = await ai.check(screenshot, ["The form is submitted"], {
  instructions: ["Ignore loading spinners that appear briefly"],
});

// Video input — statement is true if it ever happens during the clip
const result = await ai.check("./recording.webm", [
  'A success toast with text "Saved" briefly appears',
]);
console.log(result.statements[0].timestampSeconds); // e.g. 3.5
```

**Returns:** `CheckResult`

```typescript
{
  pass: boolean;             // true only if ALL statements pass
  reasoning: string;         // overall summary
  issues: Issue[];           // structured findings
  statements: StatementResult[]; // per-statement breakdown
  usage?: {
    inputTokens: number;
    outputTokens: number;
    estimatedCost?: number;    // USD
    durationSeconds?: number;  // API call duration
  };
}
```

### `ai.ask(input, prompt, options?)`

Free-form analysis of an image or video. Returns structured issues with priority and category. Video inputs are sampled into a frame timeline; the result includes `frameReferences` indicating which frames the model relied on.

```typescript
const result = await ai.ask(screenshot, "Analyze this page for UI issues");

// Filter by priority
const critical = result.issues.filter((i) => i.priority === "critical");

// With instructions
const result = await ai.ask(screenshot, "Check for accessibility issues", {
  instructions: ["Ignore contrast on decorative elements"],
});
```

**Mark the issues on the screenshot.** Set `boxes: true` to also get where each issue is, and pass the result to `drawIssueBoxes()` for an annotated copy. Works with every provider.

```typescript
import { writeFile } from "node:fs/promises";
import { drawIssueBoxes, visualAI } from "visual-ai-assertions";

const { issues } = await ai.ask(screenshot, "What looks visually broken on this page?", {
  boxes: true,
});
await writeFile("issues.png", await drawIssueBoxes(screenshot, issues));
```

- **`issues[].boxes` is a list**: one box per affected element, so a duplicated card gets two. It is empty when an issue has no particular place on the image. Something missing is boxed where it should have been.
- **Boxes are in pixels of the image you passed in**, with the same box as 0-1 fractions in `normalized`.
- **`drawIssueBoxes()` returns a PNG `Buffer`** the size of the input. Outlines are red, orange or blue for critical, major or minor. Badge 1 is `issues[0]`, and each number has its own badge colour, so the boxes of one issue are easy to match.
- **Image input only.** A video or `FramesInput` with `boxes` throws `VisualAIConfigError`, and a box outside the image throws `VisualAIResponseParseError`.
- **Placing issues can use more reasoning tokens.** If a call throws `VisualAITruncationError`, raise `maxTokens`.

In this repository, `pnpm find-issues shot.png --model claude-sonnet-5-6,gemini-4-helium` does the same from the command line, writing an annotated PNG and a JSON file per model.

**Returns:** `AskResult`

```typescript
{
  summary: string;           // high-level analysis
  issues: AskIssue[];        // categorized findings, with `boxes` when asked for
  usage?: {
    inputTokens: number;
    outputTokens: number;
    estimatedCost?: number;
    durationSeconds?: number;
  };
}
```

### `ai.compare(imageA, imageB, options?)`

Compare two images and get structured differences.

```typescript
import { writeFileSync } from "node:fs";

// Basic comparison
const result = await ai.compare(before, after);

// Every Gemini flash model — the gemini-3.8-flash default included — auto-includes
// an annotated diff. Pass { diffImage: false } to opt out.

// With custom prompt and instructions
const result = await ai.compare(before, after, {
  prompt: "Focus on header layout changes",
  instructions: ["Ignore date/time differences"],
});

// Requesting the diff image explicitly (it is already on by default for the flash tier).
// Supported on gemini-3-flash-preview, 3.5, 3.6, 3.7 and 3.8-flash (DIFF_ALLOWED_MODELS);
// Flash-Lite and Pro tiers produce none even when asked.
const result = await ai.compare(before, after, {
  diffImage: true,
});
if (result.diffImage) {
  writeFileSync("diff.png", result.diffImage.data);
}
```

**Returns:** `CompareResult`

```typescript
{
  pass: boolean;               // true if no critical/major changes
  reasoning: string;           // overall summary
  changes: ChangeEntry[];      // list of visual differences
  diffImage?: {                // present when diffing is enabled explicitly or by the Gemini flash default
    data: Buffer;              // PNG image data
    width: number;
    height: number;
    mimeType: "image/png";
  };
  usage?: UsageInfo;
}
```

Where `ChangeEntry` is:

```typescript
{
  description: string; // what changed
  severity: "critical" | "major" | "minor";
}
```

### `ai.locate(image, description, options?)`

Find an element from a text description and get the point where a click or tap reaches it. Image input only.

```typescript
const screenshot = await page.screenshot();
const { matches } = await ai.locate(screenshot, 'The "Order now" button');

const target = matches[0];
if (!target) throw new Error("Order now button not found");

// `normalized` is 0-1 across the image, so it maps onto any surface:
// here a viewport in CSS pixels, whatever the device pixel ratio.
const viewport = page.viewportSize()!;
await page.mouse.click(target.normalized.x * viewport.width, target.normalized.y * viewport.height);
```

- **Every element that fits is returned**, most likely first. Equally likely matches run top to bottom, then left to right, so `'The "See all" link'` on a page with two of them returns both, the upper one first. Say which one you mean (`'The "See all" link next to "Popular right now"'`) to get one.
- **Nothing found is an empty `matches` array**, not an error. Check its length before clicking.
- **`point` is in pixels of the image you passed in**, whatever resizing the library applied before sending it. On a screenshot taken at device pixel ratio 1 you can click `point` directly; otherwise use `normalized`.
- A model that answers with a point outside the image throws `VisualAIResponseParseError` instead of returning a clamped, wrong click.

```typescript
// Cap the candidates and add instructions
const result = await ai.locate(screenshot, "A filter chip", {
  maxMatches: 3,
  instructions: ["Ignore the bottom navigation bar"],
});
```

**Options:** `maxMatches` (default `5`), `instructions`, and `coordinates` (`"auto"` | `"normalized"` | `"pixels"`): the convention the model is asked to answer in. Leave it on `"auto"` unless you are comparing conventions; the result is in image pixels either way.

**Returns:** `LocateResult`

```typescript
{
  matches: {
    label: string;                        // short name of the matched element
    point: { x: number; y: number };      // whole pixels of the image you passed in
    normalized: { x: number; y: number }; // the same point as 0-1 fractions of the image
  }[];
  reasoning: string;                      // which elements matched, or why none did
  imageSize: { width: number; height: number }; // the pixel space `point` is in
  usage?: UsageInfo;
}
```

### Template Methods

Type-safe methods for common visual QA checks. All return `CheckResult`. Use `Accessibility`, `Layout`, and `Content` constants for IDE autocomplete.

```typescript
import { Accessibility, Layout, Content } from "visual-ai-assertions";

// Check that UI elements are visible
await ai.elementsVisible(screenshot, ["Submit button", "Nav bar", "Footer"]);

// Check that UI elements are hidden
await ai.elementsHidden(screenshot, ["Loading spinner", "Error modal"]);

// Clipping is judged the way a tester would. An element cut off at the trailing
// edge of a scrollable row or feed passes, because scrolling reaches it. One
// sliced by the screen edge or by fixed chrome such as the status bar or a
// sticky nav fails, because scrolling cannot. An element you cannot see at all
// fails: only what the screenshot shows is judged.
//
// Overlays are judged by what they say about the element's state, not by how
// much they cover. A badge, favourite icon or price pill coexists with finished
// content and leaves the element visible. A loading spinner, skeleton, progress
// bar or error overlay says it is not ready, so the check fails even though you
// can still see what is underneath. A modal, dialog or cookie banner that a user
// could not read or use past also fails.
//
// Pass finalState: false when the screenshot was deliberately captured mid-load,
// so loading chrome is expected rather than a defect. The finished-state rules
// are left out; presence, clipping and blocking overlays are still judged.
await ai.elementsVisible(screenshot, ["Product image"], { finalState: false });

// By default this is a presence check: an element counts as visible if it is
// there at all, whatever it looks like. Pass requireCorrectRendering: true to
// also fail an element that is present but clearly badly rendered — unreadable
// contrast, overlapping or misaligned elements, text cut off mid-word — with
// the model saying the element is present before naming the defect. Opt in per
// assertion: measured on the bench, it catches exactly that case and makes
// models flakier on plain presence questions.
await ai.elementsVisible(screenshot, ["Promo banner"], { requireCorrectRendering: true });

// Accessibility checks (contrast, readability, interactive visibility, color blindness, color-alone meaning)
await ai.accessibility(screenshot);
await ai.accessibility(screenshot, {
  checks: [Accessibility.CONTRAST, Accessibility.COLOR_BLINDNESS, Accessibility.COLOR_ALONE],
});

// Layout checks (overlap, overflow, alignment)
await ai.layout(screenshot);
await ai.layout(screenshot, {
  checks: [Layout.OVERLAP, Layout.OVERFLOW],
  instructions: ["Sticky headers may overlap content — ignore if < 10px"],
});

// Page load verification
await ai.pageLoad(screenshot);
await ai.pageLoad(screenshot, { expectLoaded: false }); // expect loading state

// Content checks (placeholder text, errors, broken images)
await ai.content(screenshot);
await ai.content(screenshot, {
  checks: [Content.PLACEHOLDER_TEXT, Content.ERROR_MESSAGES],
});
```

### Issue Structure

Every issue includes:

```typescript
{
  priority: "critical" | "major" | "minor";
  category: "accessibility" |
    "missing-element" |
    "layout" |
    "content" |
    "styling" |
    "functionality" |
    "performance" |
    "other";
  description: string; // what the issue is
  suggestion: string; // how to fix it
}
```

### Image Input

Accepts multiple formats:

```typescript
// Buffer (from Playwright screenshot)
const screenshot = await page.screenshot();
await ai.check(screenshot, "...");

// File path
await ai.check("./screenshots/page.png", "...");

// Base64 string
await ai.check(base64String, "...");

// URL
await ai.check("https://example.com/screenshot.png", "...");
```

Oversized images are automatically resized to provider limits.

### Video Input

`ai.check()` and `ai.ask()` also accept short video recordings (`.mp4`, `.webm`, `.mov`, `.mkv`) — useful for asserting on transient UI like toast messages. Accepted shapes are file path, `data:video/...;base64,...` URL, raw base64 string, `Buffer`, and `Uint8Array`. HTTP/HTTPS URLs are not supported for video inputs — fetch the bytes yourself first.

How the video reaches the model depends on the provider. **Google models receive the video itself** (native delivery): Gemini samples and tokenises it server-side and also hears the audio track. **Every other provider gets frames sampled with ffmpeg** and sent as an ordered image timeline. Both paths enforce the same duration cap before any provider call, and both give you per-statement timestamps.

```typescript
// Playwright recording on disk
const result = await ai.check("./trace/video/recording.webm", [
  'A success toast with text "Saved" briefly appears',
]);
console.log(result.statements[0].timestampSeconds); // 3.5

// Google model → the video was sent natively
console.log(result.video);
// { durationSeconds: 4.0, fps: 1, mimeType: "video/webm", delivery: "inline" }

// Any other provider → frames were sampled
console.log(result.frames);
// { count: 3, timestampsSeconds: [0.5, 2.5, 3.5], durationSeconds: 4.0, droppedUnchanged: 1 }

// Override sampling — defaults are 1 fps, max 10 frames, max 10 s of video
await ai.check("./long-clip.mp4", ["Loader disappears"], {
  video: { fps: 2, maxFrames: 20, maxDurationSeconds: 15 },
});
```

`fps` applies to both paths: it is the ffmpeg sampling rate, and for native delivery it is passed to the provider as its sampling rate. `maxFrames` and `dedupe` apply to frame sampling only. When `fps × duration` exceeds `maxFrames`, the sampling rate is lowered to `maxFrames / duration` so the frames cover the whole clip rather than just its start (a 10 s clip at `fps: 3` with the default `maxFrames: 10` gets one frame per second). `maxFrames` is hard-capped at 60 to keep memory bounded, and frames are downscaled so the longer edge fits within 1568 px before being sent.

Frames are streamed straight from ffmpeg, so sampling never writes to disk. A video passed as a `Buffer`, base64 or data URL is the one exception: ffmpeg has to read it from a file, so it is copied to a temporary folder for the duration of the call. Set `video.tempDir` (or `VISUAL_AI_TEMP_DIR`) where the OS temp folder is not writable; if the folder cannot be written, the call throws `VisualAIVideoError` saying so. Passing a file path avoids the copy entirely.

**Choosing the delivery.** `video.mode` is `"auto"` by default: native where the provider supports it, frames elsewhere. Set `"frames"` to sample frames on a Google model too, or `"native"` to insist on native delivery — that throws `VisualAIConfigError` on providers without it.

```typescript
// Sample frames on Gemini instead of sending the video
await ai.check("./clip.mp4", ["Loader disappears"], { video: { mode: "frames" } });

// Fail loudly if the configured model cannot take video natively
await ai.ask("./clip.mp4", "What happens?", { video: { mode: "native" } });
```

Native delivery is worth preferring where available. Measured on a 15 s recording with a seven-statement `check()` on Gemini 3.8 Flash, native video at 1 fps cost about 60% of the frames path with dedupe on and answered about 1.5 s faster, with identical verdicts and correct timestamps on every run; Gemini tokenises a video frame at roughly 60 tokens against about 1,080 for the same frame sent as an image. Videos over 19 MB are uploaded through the Gemini Files API automatically (`delivery: "file"`) and deleted again afterwards. For `ask()`, native results carry `timestampReferences` (seconds) in place of the frame-indexed `frameReferences`.

**Unchanged frames are dropped.** A recording of a mostly static screen would otherwise pay input tokens for every near-identical sample, so by default each sampled frame is compared against the most recently kept frame and dropped when fewer than 0.1% of its pixels changed — roughly a 37x37 px region on a 1568x880 frame. A toast, a loader, or a dialog comfortably clears that; compression noise and a blinking text caret do not. The first frame is always kept, `durationSeconds` still covers the whole clip, and the prompt tells the model how many frames were dropped and that the screen stayed unchanged between the listed timestamps. `result.frames.droppedUnchanged` reports how many were dropped.

```typescript
// Keep every sampled frame
await ai.check("./clip.webm", ["A spinner is visible throughout"], {
  video: { dedupe: false },
});

// Keep smaller changes (fraction of pixels that must change, in (0, 1])
await ai.check("./clip.webm", ["The 24 px status dot turns green"], {
  video: { dedupe: { threshold: 0.0002 } },
});
```

A change smaller than the threshold — a lone 24x24 px icon on a full-size frame is about 0.04% — is treated as no change, so lower `threshold` or pass `dedupe: false` when the assertion is about something that small.

How it works: on the frames path the library samples frames with ffmpeg, drops the ones that did not visibly change, and sends the rest to the provider as an ordered timeline; on the native path it probes the duration, then hands the provider the video and a matching prompt. Either way a statement passes when it is true at any point, unless its wording specifies otherwise (e.g. "throughout"). Template helpers (`accessibility`, `layout`, `pageLoad`, `content`, `elementsVisible`, `elementsHidden`) are image-only — pass video to `check()` or `ask()` instead.

**ffmpeg setup.** Video support works out of the box — `fluent-ffmpeg`, `@ffmpeg-installer/ffmpeg`, and `@ffprobe-installer/ffprobe` ship as regular dependencies and bundle platform-specific ffmpeg/ffprobe binaries. If you ran `npm install` you already have everything you need. On platforms where the prebuilt binary is unavailable (or if you've pruned dependencies), `check()` and `ask()` throw `VisualAIVideoError` (import from `visual-ai-assertions` to `instanceof`-narrow it) when called with video input.

### Pre-sampled Frames

When you already have an array of screenshots — or can't pass a video file — hand `check()` and `ask()` a `FramesInput` (`{ frames, fps? }`) instead of a `MediaInput`. Each frame is a plain `ImageInput` (buffer, data URL, base64, file path, or URL) or a `{ image, timestampSeconds }` pair. Frames are treated as the same chronological timeline a sampled video produces — no ffmpeg is loaded on this path.

```typescript
const frames = [await page.screenshot(), await page.screenshot()];

const result = await ai.check({ frames }, ['A success toast with text "Saved" appears']);
console.log(result.frames);
// { count: 2, timestampsSeconds: [0, 1], durationSeconds: 1, droppedUnchanged: 0 }

// Control timestamps: give an explicit fps, or per-frame timestampSeconds
await ai.ask(
  {
    frames: [
      { image: before, timestampSeconds: 0 },
      { image: after, timestampSeconds: 2.5 },
    ],
  },
  "What changed between the frames?",
);
```

Timestamps for bare frames are derived as `index / fps` (default `fps` is `1`); a per-frame `timestampSeconds` overrides that. The frame count is subject to the same 60-frame hard cap as video sampling, and the `video` sampling option is ignored for this path — pre-sampled frames are always sent as frames, even to Google models. Frames that did not visibly change from the preceding kept frame are dropped exactly as for video input; control it with `dedupe` on the `FramesInput` itself, e.g. `{ frames, dedupe: false }` or `{ frames, dedupe: { threshold: 0.0002 } }`.

### Formatting & Assertion Helpers

```typescript
import {
  formatCheckResult,
  formatCompareResult,
  assertVisualResult,
  assertVisualCompareResult,
} from "visual-ai-assertions";

// Pretty-print results to console
const result = await ai.check(screenshot, ["Login form is visible"]);
console.log(formatCheckResult(result, "login-page"));

// Throw VisualAIAssertionError on failure (includes full result on error)
assertVisualResult(result, "login-page");

// Same for compare results
const diff = await ai.compare(before, after);
console.log(formatCompareResult(diff));
assertVisualCompareResult(diff, "regression-check");
```

## Error Handling

All errors extend `VisualAIError`, and every concrete error includes an `error.code` string for programmatic handling:

```typescript
import { isVisualAIKnownError } from "visual-ai-assertions";

try {
  const result = await ai.check(screenshot, "Page is loaded");
} catch (error) {
  if (isVisualAIKnownError(error)) {
    switch (error.code) {
      case "AUTH_FAILED":
        // Invalid or missing API key
        break;
      case "RATE_LIMITED":
        // Rate limited — error.retryAfter has seconds to wait
        break;
      case "IMAGE_INVALID":
        // Invalid image: corrupt, unsupported format, etc.
        break;
      case "VIDEO_INVALID":
        // Invalid video: missing ffmpeg deps, oversized clip, decode failure, etc.
        break;
      case "RESPONSE_PARSE_FAILED":
        // AI returned unparseable response — error.rawResponse has raw text
        break;
      case "CONFIG_INVALID":
        // Provider SDK not installed or invalid config
        break;
      case "ASSERTION_FAILED":
        // assertVisualResult threw — error.result has the full failed result
        break;
      case "PROVIDER_ERROR":
      case "VISUAL_AI_ERROR":
        break;
    }
  }
}
```

The `VisualAIKnownError` union and `isVisualAIKnownError()` helper are useful when you want `switch (error.code)` to narrow to subclass-specific fields such as `retryAfter`, `statusCode`, or `rawResponse`. Class-based `instanceof` checks continue to work too.

## Environment Variables

### API Keys

| Provider   | Environment Variable |
| ---------- | -------------------- |
| Anthropic  | `ANTHROPIC_API_KEY`  |
| OpenAI     | `OPENAI_API_KEY`     |
| Google     | `GOOGLE_API_KEY`     |
| OpenRouter | `OPENROUTER_API_KEY` |

### Optional Configuration

| Variable                     | Description                                                                                                                                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VISUAL_AI_MODEL`            | Model used when `model` is not set in config, overriding the provider's default. It also **selects the provider**, since the provider is inferred from the model name — so this is how you pick a provider when several API keys are set.            |
| `VISUAL_AI_REASONING_EFFORT` | Reasoning effort when `reasoningEffort` is not set in config. One of `minimal`, `low`, `medium`, `high`, `xhigh` (case-insensitive). An unrecognised value throws `VisualAIConfigError` rather than being ignored.                                   |
| `VISUAL_AI_DEBUG`            | Enable error diagnostic logging to stderr. Does **not** enable prompt/response logging. Use `"true"` or `"1"`.                                                                                                                                       |
| `VISUAL_AI_DEBUG_PROMPT`     | Enable prompt-only debug logging to stderr. Use `"true"` or `"1"`.                                                                                                                                                                                   |
| `VISUAL_AI_DEBUG_RESPONSE`   | Enable response-only debug logging to stderr. Use `"true"` or `"1"`.                                                                                                                                                                                 |
| `VISUAL_AI_DEBUG_FRAMES`     | Persist sampled video frames to disk for offline inspection. Use `"true"` or `"1"`. Frames are written to `./visual-ai-debug-frames/<timestamp>-<id>/` (override path with the next variable). Has no effect on image-only inputs.                   |
| `VISUAL_AI_DEBUG_FRAMES_DIR` | Override the base directory for `VISUAL_AI_DEBUG_FRAMES`. Each call still gets its own timestamped subdirectory inside it.                                                                                                                           |
| `VISUAL_AI_TEMP_DIR`         | Folder for the temporary copy of a video passed as a `Buffer`, base64 or data URL, when `video.tempDir` is not set. Created if missing. Defaults to the OS temp folder. Video passed as a file path, and frame sampling itself, never write to disk. |
| `VISUAL_AI_TRACK_USAGE`      | Enable usage tracking (token counts and cost) to stderr. Use `"true"` or `"1"`.                                                                                                                                                                      |

## Configuration

| Option            | Type    | Default          | Description                                                                                                                                                                 |
| ----------------- | ------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiKey`          | string  | env var          | API key for the provider                                                                                                                                                    |
| `model`           | string  | provider default | Model to use                                                                                                                                                                |
| `debug`           | boolean | `false`          | Enable error diagnostic logging to stderr                                                                                                                                   |
| `debugPrompt`     | boolean | `false`          | Log prompts to stderr                                                                                                                                                       |
| `debugResponse`   | boolean | `false`          | Log responses to stderr                                                                                                                                                     |
| `maxTokens`       | number  | `4096`           | Max tokens for AI response                                                                                                                                                  |
| `reasoningEffort` | string  | `undefined`      | `"low"` `"medium"` `"high"` `"xhigh"` — controls how deeply the model reasons                                                                                               |
| `timeout`         | number  | SDK default      | Per-request timeout in ms. Unset leaves each SDK's own default (OpenAI/OpenRouter 10 min, Google 1 min). SDKs retry timeouts, so total wall time can be a multiple of this. |
| `trackUsage`      | boolean | `false`          | Log token usage and estimated cost to stderr                                                                                                                                |

## Exported Types

```typescript
import type {
  AskIssue,
  AskResult,
  CheckResult,
  CompareResult,
  Frame,
  FrameDedupeOptions,
  IssueBox,
  LocateMatch,
  LocateOptions,
  LocateResult,
  MediaInput,
  NativeVideoMetadata,
  VideoDeliveryMode,
  SupportedMimeType,
  SupportedVideoMimeType,
  VideoFramesMetadata,
  VideoSamplingOptions,
  VisualAIConfig,
  VisualAIErrorCode,
} from "visual-ai-assertions";
```

`SupportedMimeType` is the exported image MIME union:

```typescript
type SupportedMimeType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";
```

**Default models:**

| Provider   | Default Model         |
| ---------- | --------------------- |
| Anthropic  | `claude-sonnet-5-5`   |
| OpenAI     | `gpt-6.1-terra`       |
| Google     | `gemini-3.8-flash`    |
| OpenRouter | `meta/muse-spark-1.3` |

## Reasoning Effort

Control how deeply the model reasons before responding. Higher effort produces more thorough analysis but uses more tokens and takes longer.

```typescript
const ai = visualAI({
  reasoningEffort: "high", // "minimal" | "low" | "medium" | "high" | "xhigh"
});
```

Set `VISUAL_AI_REASONING_EFFORT` to apply one without touching code; an explicit `reasoningEffort` wins over it.

When omitted, each provider uses its default behavior. The `"xhigh"` level enables maximum reasoning depth. `"minimal"` is **not portable** — several OpenAI models reject it with HTTP 400 (including the `gpt-6.1-terra` default), and Google/OpenRouter clamp it to `low` rather than send it; use `"low"` as the floor unless you know the model accepts it.

| Provider                                                                         | Native Parameter                                      | `"xhigh"` maps to    |
| -------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------- |
| Anthropic (Fable 5.2/5.1/5, Opus 5.6/5.5/5/4.8/4.7, Sonnet 5.6/5.5/5, Haiku 5.5) | `thinking.type: "adaptive"` + `output_config.effort`  | `effort: "xhigh"`    |
| Anthropic (Opus 4.6, Sonnet 4.6)                                                 | `thinking.type: "adaptive"` + `output_config.effort`  | `effort: "max"`      |
| Anthropic (Haiku 4.5)                                                            | budget-based extended thinking (token budget)         | 16384-token budget   |
| OpenAI                                                                           | `reasoning.effort` (Responses API)                    | `effort: "xhigh"`    |
| Google                                                                           | `thinkingConfig.thinkingLevel` (1:1: low/medium/high) | `"high"` (max level) |
| OpenRouter                                                                       | `reasoning.effort` (normalized low/medium/high)       | `effort: "high"`     |

## Supported Models

All listed models support image/vision input. Pass any model ID to the `model` config option.

### Anthropic

| Model             | Model ID            | Input $/MTok | Output $/MTok | Notes                                             |
| ----------------- | ------------------- | ------------ | ------------- | ------------------------------------------------- |
| Claude Fable 5.2  | `claude-fable-5-2`  | $8           | $40           | Most capable; long-horizon agentic work           |
| Claude Fable 5.1  | `claude-fable-5-1`  | $10          | $50           | Predecessor to Fable 5.2                          |
| Claude Fable 5    | `claude-fable-5`    | $10          | $50           | Predecessor to Fable 5.1, same price              |
| Claude Opus 5.6   | `claude-opus-5-6`   | $4           | $20           | Newest Opus; thinking always on ‡                 |
| Claude Opus 5.5   | `claude-opus-5-5`   | $4           | $20           | Previous Opus; >30% faster output than Opus 5     |
| Claude Opus 5     | `claude-opus-5`     | $5           | $25           | Previous Opus flagship; supports `xhigh`          |
| Claude Opus 4.8   | `claude-opus-4-8`   | $5           | $25           | Prior Opus tier; supports `xhigh`                 |
| Claude Opus 4.7   | `claude-opus-4-7`   | $5           | $25           | Previous Opus; supports `xhigh` effort tier       |
| Claude Opus 4.6   | `claude-opus-4-6`   | $5           | $25           | Previous flagship, 128K max output                |
| Claude Sonnet 5.6 | `claude-sonnet-5-6` | $2           | $10           | Newest Sonnet; thinking always on ‡               |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2           | $10           | **Default** — previous Sonnet; supports `xhigh`   |
| Claude Sonnet 5   | `claude-sonnet-5`   | $3           | $15           | Near-Opus quality on coding/agentic work          |
| Claude Sonnet 4.6 | `claude-sonnet-4-6` | $3           | $15           | Prior default; best value in its generation       |
| Claude Haiku 5.5  | `claude-haiku-5-5`  | $0.10        | $0.50         | Newest Haiku; cheapest Claude; supports `xhigh` † |
| Claude Haiku 4.5  | `claude-haiku-4-5`  | $1           | $5            | Fastest, budget-friendly                          |

† Haiku 5.5 prices apply to prompts up to 100K tokens; longer prompts bill at $0.50 / $2.50, far beyond screenshot-sized calls. Unlike Haiku 4.5 it uses adaptive thinking like the other current Claude models, and it thinks even when `reasoningEffort` is not set.

‡ Opus 5.6 and Sonnet 5.6 always think, even when `reasoningEffort` is not set, and support `xhigh`. On the Claude API they require 30-day data retention unless your organization is eligible for zero data retention; otherwise every call fails with HTTP 400.

### OpenAI

| Model         | Model ID        | Input $/MTok | Output $/MTok | Notes                                |
| ------------- | --------------- | ------------ | ------------- | ------------------------------------ |
| GPT-6.3 Astra | `gpt-6.3-astra` | $8           | $40           | Newest OpenAI flagship²              |
| GPT-6.2 Sol   | `gpt-6.2-sol`   | $2           | $10           | Successor to GPT-6.1 Sol²            |
| GPT-6 Astra   | `gpt-6-astra`   | $10          | $50           | Earlier flagship; restricted access¹ |
| GPT-6.1 Sol   | `gpt-6.1-sol`   | $2           | $10           | Prior default — near-Astra quality²  |
| GPT-6.1 Terra | `gpt-6.1-terra` | $1           | $5            | **Default** — Sol-level, half price³ |
| GPT-6 Sol     | `gpt-6-sol`     | $2           | $10           | GPT-6 generation, frontier tier      |
| GPT-6 Luna    | `gpt-6-luna`    | $0.10        | $0.50         | GPT-6 generation, fastest/cheapest   |
| GPT-5.6 Sol   | `gpt-5.6-sol`   | $5           | $30           | Previous flagship, frontier tier     |
| GPT-5.6 Terra | `gpt-5.6-terra` | $2           | $12           | Newest balanced, everyday tier       |
| GPT-5.6 Luna  | `gpt-5.6-luna`  | $0.20        | $1.20         | Prior default — fast and cheap       |
| GPT-5.5       | `gpt-5.5`       | $5           | $30           | Previous flagship, 1M context        |
| GPT-5.4 Pro   | `gpt-5.4-pro`   | $30          | $180          | Most capable, extended context       |
| GPT-5.4       | `gpt-5.4`       | $2.50        | $15           | Best vision quality                  |
| GPT-5.2       | `gpt-5.2`       | $1.75        | $14           | Balanced quality and cost            |
| GPT-5.4 mini  | `gpt-5.4-mini`  | $0.75        | $4.50         | Prior default — fast and affordable  |
| GPT-5.4 nano  | `gpt-5.4-nano`  | $0.20        | $1.25         | Cheapest older-generation option     |
| GPT-5 mini    | `gpt-5-mini`    | $0.25        | $2            | Fast and cheap                       |

¹ GPT-6 Astra is rolling out through OpenAI's Trusted Access Program, so many API keys cannot reach it yet — expect a `VisualAIProviderError` naming the model until your account is enabled.

Astra uses the same output budget as other OpenAI models: the 4096 default, raised to 16384 automatically at `high`/`xhigh`. It used to get 32768 at every effort because plain `ask()` calls exhausted the default, which looked like heavy reasoning. That was actually the image `ask()` schema bug fixed in this release: the model spent under 50 reasoning tokens, then printed whitespace until the budget ran out. With the fix, `ask()` and `check()` both completed every call at 4096 in live testing, and no call on the `golden` bench produced more than 548 output tokens. It also accepts a fifth reasoning level, `max`, above `xhigh`; this library's `reasoningEffort` stops at `xhigh`, which is passed through unchanged, so `max` is not currently reachable.

² GPT-6.3 Astra, GPT-6.2 Sol and GPT-6.1 Sol accept `low`, `medium`, `high`, `xhigh` and `max`; `minimal` and `none` return HTTP 400, so use `low` as the floor.

³ GPT-6.1 Terra accepts `none`, `low`, `medium`, `high`, `xhigh` and `max`; `minimal` returns HTTP 400, so use `low` as the floor.

### Google

| Model                 | Model ID                 | Input $/MTok | Output $/MTok | Notes                              |
| --------------------- | ------------------------ | ------------ | ------------- | ---------------------------------- |
| Gemini 4 Helium       | `gemini-4-helium`        | $1.50        | $7.50         | Successor to Gemini 4 Hydrogen     |
| Gemini 4 Neon         | `gemini-4-neon`          | $3           | $15           | Newest Gemini 4 tier; no free tier |
| Gemini 4 Carbon       | `gemini-4-carbon`        | $2           | $10           | Top Gemini for deep reasoning²     |
| Gemini 4 Hydrogen     | `gemini-4-hydrogen`      | $1.50        | $7.50         | Efficient agentic Gemini 4 tier    |
| Gemini 4 Argon        | `gemini-4-argon`         | $2           | $10           | Strongest Gemini of its release²   |
| Gemini 3.8 Flash      | `gemini-3.8-flash`       | $0.75        | $3.75         | **Default** — newest GA flash¹     |
| Gemini 3.7 Flash      | `gemini-3.7-flash`       | $0.75        | $3.75         | Prior GA flash; intro pricing¹     |
| Gemini 3.6 Flash      | `gemini-3.6-flash`       | $1.50        | $7.50         | Prior GA flash; fewer out-tokens   |
| Gemini 3.5 Flash      | `gemini-3.5-flash`       | $1.50        | $9            | Strongest agentic & coding model   |
| Gemini 3.5 Flash Lite | `gemini-3.5-flash-lite`  | $0.30        | $2.50         | GA — fast, cheap, agentic tier     |
| Gemini 3.1 Pro        | `gemini-3.1-pro-preview` | $2           | $12           | Preview — most advanced reasoning  |
| Gemini 3.1 Flash Lite | `gemini-3.1-flash-lite`  | $0.25        | $1.50         | GA — lightweight and cheap         |
| Gemini 3 Flash        | `gemini-3-flash-preview` | $0.50        | $3            | Prior default; cheapest flash tier |

¹ Gemini 3.8 Flash and 3.7 Flash introductory pricing runs through 2026-12-31; both revert to $1.50 / $7.50 per MTok on 2027-01-01.

² Gemini 4 Carbon and Argon introductory pricing runs through 2026-11-30 and reverts to $4 / $20 per MTok on 2026-12-01. It accepts `low`, `medium` and `high` thinking (`xhigh` clamps to `high`) and thinks by default even with no `reasoningEffort` set. Being a pro-tier model, it is not in the AI-diff allowlist, so `compare()` does not auto-include a diff image with it.

### OpenRouter

Any [OpenRouter](https://openrouter.ai/models) model slug (always `vendor/model`) is accepted — the vendor prefix is how the library recognizes an OpenRouter model. The models below are tested and have pricing built in. Note that OpenRouter may route a request to different upstream hosts with different quantizations; keep that in mind when comparing benchmark numbers.

| Model                    | Model ID                            | Input $/MTok | Output $/MTok | Notes                               |
| ------------------------ | ----------------------------------- | ------------ | ------------- | ----------------------------------- |
| Muse Spark 1.3           | `meta/muse-spark-1.3`               | $1.25        | $4.25         | **Default** — Meta flagship; gated¹ |
| Muse Wonder              | `meta/muse-wonder`                  | $4           | $20           | Meta frontier reasoning tier⁶       |
| Muse Glimmer 1.5         | `meta/muse-glimmer-1.5`             | $0.30        | $1.20         | Meta 30B dense open-weight model    |
| Grok 4.7                 | `x-ai/grok-4.7`                     | $1.60        | $4.80         | Newest xAI flagship                 |
| Grok 4.6                 | `x-ai/grok-4.6`                     | $2           | $6            | Previous xAI flagship, 500K context |
| Grok 4.5                 | `x-ai/grok-4.5`                     | $2           | $6            | Prior xAI flagship, 500K context    |
| Kimi K3.1 Pro            | `moonshotai/kimi-k3.1-pro`          | $2           | $10           | Successor to Kimi K3; many hosts¹¹  |
| Kimi K3.2 Flash          | `moonshotai/kimi-k3.2-flash`        | $0.30        | $1.20         | First Kimi Flash tier, 1M context⁹  |
| Kimi K3                  | `moonshotai/kimi-k3`                | $3           | $15           | Moonshot flagship, 1M context       |
| Kimi K2.7 Code           | `moonshotai/kimi-k2.7-code`         | $0.82        | $3.75         | Agentic/coding tier with vision⁵    |
| Qwen4 Max                | `qwen/qwen4-max`                    | $1.425       | $4.275        | Qwen flagship; image + video input  |
| Qwen3.8 Max              | `qwen/qwen3.8-max`                  | $2           | $6            | First Max tier with image input⁴    |
| Qwen3.7 Plus             | `qwen/qwen3.7-plus`                 | $0.32        | $1.28         | Cost-effective, GUI/screen-reading⁴ |
| Qwen3.6 Flash            | `qwen/qwen3.6-flash`                | $0.19        | $1.13         | Prior default — cheap flash vision  |
| GLM 5.4                  | `z-ai/glm-5.4`                      | $1.40        | $4.40         | Z.ai flagship with vision¹⁰         |
| GLM 5.3 Flash            | `z-ai/glm-5.3-flash`                | $0.15        | $0.50         | Z.ai flash tier, 1.3M context²      |
| MiMo V2.6 Pro            | `xiaomi/mimo-v2.6-pro`              | $0.435       | $0.87         | Xiaomi flagship, 1M context³        |
| Nemotron 3.5 Super VL    | `nvidia/nemotron-3.5-super-vl`      | $0.15        | $0.50         | NVIDIA open MoE, GUI-trained⁸       |
| DeepSeek V4.1 Flash 1214 | `deepseek/deepseek-v4.1-flash-1214` | $0.15        | $0.60         | December update of V4.1 Flash⁷      |
| DeepSeek V4.1 Flash 1017 | `deepseek/deepseek-v4.1-flash-1017` | $0.15        | $0.60         | First DeepSeek with vision⁷         |
| MiniMax M4               | `minimax/minimax-m4`                | $0.80        | $3.10         | MiniMax flagship¹⁰                  |
| Mistral 5 Flash          | `mistralai/mistral-5-flash`         | $0.084       | $0.24         | Mistral multimodal flash tier       |
| Hy4.1 Flash              | `tencent/hy4.1-flash`               | $0.035       | $0.14         | Tencent open MoE; slow¹⁰            |
| Muse Ember 1.1           | `meta/muse-ember-1.1`               | $0.07        | $0.35         | Meta lightweight tier¹⁰             |
| MiniMax M3.1 Flash       | `minimax/minimax-m3.1-flash`        | $0.15        | $0.60         | MiniMax multimodal flash tier       |

¹ Muse Spark 1.3 is age-gated by OpenRouter: calls return HTTP 403 (`VisualAIAuthError`) until the account completes the 18+ confirmation at [openrouter.ai/settings/preferences](https://openrouter.ai/settings/preferences). It also reasons by default — expect several hundred reasoning tokens per call even with no `reasoningEffort` set.

² GLM 5.3 Flash reasons by default — expect one to two hundred reasoning tokens per call even with no `reasoningEffort` set, billed at the output rate. OpenRouter's own context cap for it is 1,048,576 tokens (Z.ai lists 1,310,720) and its output ceiling is 131,072.

³ MiMo V2.6 Pro also reasons by default: about 390 reasoning tokens per call with no `reasoningEffort` set, and about 790 at `medium`. OpenRouter serves it from two fp8 hosts at the same price, Xiaomi (~36 tok/s) and DeepInfra (~4 tok/s), so per-call latency varies widely with the host it is routed to.

⁴ Qwen3.8 Max and Qwen3.7 Plus reason past the 4096-token default on a large share of calls (4,500–5,400 reasoning tokens on the long ones), so **they get a 32768-token output budget automatically** at every reasoning effort. At the default, about half their `ask()` calls truncated in live testing; with the larger budget every call completed. Passing `maxTokens` explicitly still wins, and a call that used the whole budget would cost at most about $0.20 on Qwen3.8 Max.

⁵ Kimi K2.7 Code fails roughly one call in ten by answering in prose instead of JSON. At the 4096 default those calls surface as `VisualAITruncationError`, and with a larger `maxTokens` they finish and throw `VisualAIResponseParseError` instead, so raising the budget does not help. Retry failed calls.

⁶ Muse Wonder reasons at every effort level, including with none set (about 570–1,700 reasoning tokens per call in live testing, median 950 on the discovery bench), and its median call takes about 15s, so budget for latency as well as its $4 / $20 rate.

⁷ DeepSeek V4.1 Flash 1214 and 1017 are dated snapshots; `deepseek/deepseek-v4.1-flash` is the moving alias. The listed rate is off-peak: DeepSeek doubles it to $0.30 / $1.20 on weekdays during 01:00–04:00 and 06:00–10:00 UTC, which cost estimates do not follow. Both list DeepSeek's own endpoint rate; OpenRouter may route to a cheaper third-party host. Both deliberate in prose before answering, past the 4096-token default on a sizeable share of calls, so **they get a 32768-token output budget automatically** at every reasoning effort, as the Qwen models above do.

⁸ Nemotron 3.5 Super VL also reasons long on open-ended prompts (up to about 7,900 reasoning tokens on the discovery bench, often ending with no issues reported), so it gets the same automatic 32768-token budget.

⁹ Kimi K3.2 Flash always reasons, and with no `reasoningEffort` set it runs at its own `max` effort. In live testing, `ask()` calls then used a median of about 700 output tokens (up to 3,180) and took 6–7s, against about 130 tokens and under 3s at `medium`. Set `reasoningEffort` explicitly to keep it fast and cheap. No call truncated at the 4096-token default either way.

¹⁰ Muse Ember 1.1, Hy4.1 Flash, MiniMax M4 and GLM 5.4 also run at their own top effort when `reasoningEffort` is not set. At the 4096-token default that truncated 9, 9, 2 and 1 of 18 live `ask()` calls, so **they get a 32768-token output budget automatically** at every reasoning effort. With it every call completed except one on Hy4.1 Flash. Setting `reasoningEffort` explicitly makes them much faster, except Hy4.1 Flash: it only has one reasoning level, and took a median of 45s per call on the discovery bench.

¹¹ The Kimi K3.1 Pro rate is Moonshot's own. OpenRouter serves the model from dozens of hosts at $0.30–$5 input and $5–$25 output, with different quantizations, so actual cost and quality vary with routing.

Meta also publishes `meta/muse-spark-1.3-contributor`, the same model at $0.10 / $0.20 per MTok — about 12x cheaper — because Meta uses everything submitted through it for product improvement. It has **no named constant** (`Model.OpenRouter` does not expose it) and never appears by default anywhere in this library, so using it takes a deliberate, explicit choice: pass the slug directly as a plain string, `visualAI({ model: "meta/muse-spark-1.3-contributor" })`. Any OpenRouter slug works this way — see the note above the table — and cost tracking works correctly once you opt in. OpenRouter itself blocks it with HTTP 404 (`paid-model-training-violation-by-account`) until the account's privacy settings allow training endpoints, at [openrouter.ai/settings/privacy](https://openrouter.ai/settings/privacy). Only use it if sending your screenshots to Meta for training is a trade you've deliberately made.

`qwen/qwen3.7-max` and the DeepSeek V4 family before V4.1 Flash (`deepseek/deepseek-v4-pro`, `deepseek/deepseek-v4-flash`, and dated variants such as `deepseek/deepseek-v4-pro-0813`) are not listed because they accept no image input on OpenRouter.

## Benchmarks

Which model should you actually pick? This repo benchmarks supported models
against hand-labelled screenshots and publishes the results:

**📊 [Live results — nullp2ike.github.io/visual-reasoning](https://nullp2ike.github.io/visual-reasoning/)**

Three benchmarks run over the same screenshots, each asking a different question:

- **[Defect discovery](https://nullp2ike.github.io/visual-reasoning/)** — given
  no hints, does the model find the defect? This is `ask()`.
- **[Assertion accuracy](https://nullp2ike.github.io/visual-reasoning/assertion/)** —
  given an explicit claim, does the model confirm or reject it correctly? This is
  `check()`.
- **[Element location](https://nullp2ike.github.io/visual-reasoning/locate/)** —
  given a description of an element, does the model click the right place? This
  is `locate()`. So far it holds a pilot on three Anthropic models, not a full
  sweep.

All use the `golden` dataset: 18 screenshots of one screen, 17 with exactly one
deliberately seeded defect, plus a clean control.

### Defect discovery

Each model gets one open question — "What looks visually broken on this page?" —
and an LLM judge matches what it reports against the defect seeded into each
screenshot. The headline is recall of those defects, weighed against the extras
a model invents per run: a missed defect is a bug that ships, and an invented one
is noise someone has to triage. The prompt names two out-of-scope non-defects
(edge-clipped carousel items, content cut off by the viewport bottom) so models
are not penalised for reporting framing as breakage.

Current coverage, at `medium` effort with 5 repeats per cell: 63 models over
5,670 graded runs, judged by `claude-haiku-5-5`. Six other judges have graded
most of the same runs, so you can see where the grading itself is contested; a
newly added model is scored by the default judge only.

A few results worth knowing before you choose a default:

| Model                                     | Discovery recall | Extras / run | Cost / run |
| ----------------------------------------- | ---------------- | ------------ | ---------- |
| `claude-fable-5-2`                        | 100%             | 0.00         | $0.028     |
| `gemini-4-neon`                           | 100%             | 0.00         | $0.022     |
| `gemini-4-helium`                         | 100%             | 0.06         | $0.010     |
| `claude-sonnet-5-6`                       | 100%             | 0.44         | $0.0095    |
| `claude-opus-5-5`                         | 100%             | 0.53         | $0.023     |
| `gpt-6.2-sol`                             | 100%             | 0.93         | $0.0062    |
| `meta/muse-ember-1.1`                     | 99%              | 2.58         | $0.0008    |
| `claude-sonnet-5-5` _(Anthropic default)_ | 94%              | 2.81         | $0.011     |
| `gemini-4-argon`                          | 94%              | 0.00         | $0.0058    |
| `gpt-6.1-terra` _(OpenAI default)_        | 93%              | 0.46         | $0.0034    |
| `claude-opus-5-6`                         | 93%              | 0.01         | $0.015     |
| `gpt-6.1-sol`                             | 91%              | 0.04         | $0.0055    |
| `gemini-3.8-flash` _(Google default)_     | 86%              | 0.36         | $0.0050    |

Recall is not the whole picture. `claude-sonnet-5-5` reaches 94% recall but
reports 2.81 extras per run against `gpt-6.1-sol`'s 0.04 — for open-ended
discovery that is a lot of noise to triage. Speed differs
too: `gemini-4-neon` matches `claude-fable-5-2` on recall and noise but takes a
median 31 seconds per call against 4.5. `gemini-4-helium` also finds every
defect at under half Neon's cost and a 5.2-second median, with one invented
issue every 18 runs. The two newest Claude models split the same way:
`claude-sonnet-5-6` finds every defect but reports a non-defect on the clean
control screenshot every time, while `claude-opus-5-6` invents almost nothing
but missed the Pizza filter showing every cuisine in all five runs.
`gpt-6.2-sol` is the cheapest model with perfect recall, but it also reports a
non-defect on the clean control every time. `meta/muse-ember-1.1` comes within
one miss of perfect at an eighth of that cost, with about as much noise as
`claude-sonnet-5-5`.

### Assertion accuracy

Each model gets the same 30 statements about every screenshot — "The promotional
banner contains an Order now button", "No raw translation keys are shown in
place of text" — and answers pass or fail to each. The answer is compared with
the ground truth, so there is no judge. Only the truth differs between images:
each seeded defect changes the answer to one or two statements, and **defect
detection** is the share of those the model gets right.

Five models so far, at `medium` effort with 5 repeats:

| Model               | Tier | Defect detection | False pass on defects | Page verdict | Cost / call |
| ------------------- | ---- | ---------------- | --------------------- | ------------ | ----------- |
| `gemini-4-hydrogen` | 1    | 100% ¹           | 0% ¹                  | 88%          | $0.013      |
| `claude-opus-5-5`   | 1    | 100%             | 0%                    | 96%          | $0.026      |
| `gpt-6.1-sol`       | 2    | 100%             | 0%                    | 82%          | $0.0097     |
| `claude-haiku-5-5`  | 2    | 94%              | 6%                    | 85%          | $0.0008     |
| `gpt-6-luna`        | 2    | 84%              | 16%                   | 47%          | $0.0005     |

¹ `gemini-4-hydrogen` has not been re-run since the `check()` prompt changed in
0.31.0: its row was measured with the previous prompt. The other four models'
defect detection and false passes use the current prompt. The "Page verdict"
column is from the previous prompt for every model. The report flags all of
these calls.

Read the tiers rather than the order: with one defect per image the ranking
rests on 17 observations, and models in one tier cannot be told apart by them.
`gpt-6.1-sol` is in tier 2 despite its 100% because the tier also counts true
statements answered fail, and it did that 11 times in 2,560.
"False pass on defects" is the number that matters in a test suite: a statement
the defect made false, answered pass. "Page verdict" is the share of defect
images where the model rejected "This screen has no visual defects".

What the two benchmarks say together:

- **Asking beats hoping.** `gpt-6-luna` finds 44% of these defects unprompted
  and confirms 84% when asked about them; `claude-haiku-5-5` goes from 81% to
  94%. A cheap model with specific assertions outperforms itself with an open
  question by a wide margin.
- **Specific claims beat "is anything wrong?".** On the screenshot whose
  discount badge reads −100%, every model fails "The pizza card has a discount
  badge that reads −20%" in every repeat. Yet all five pass "This screen has no
  visual defects" on that same screenshot in most repeats.
- **A claim about a bad state can share a batch since 0.31.0.** The first run of
  this benchmark found `claude-opus-5-5` passing false claims on purpose. Asked
  "A loading spinner is displayed" on screens with no spinner, as one of ten
  statements, it answered pass in 20 of 85 calls, with reasoning such as "No
  loading spinner is visible, so this statement holds in the sense that the
  screen is free of a stuck or unexpected loading state". The `check()` prompt
  asked for the overall verdict before the statements, so the model wrote
  `"pass": true` and then kept the statements consistent with it. The prompt
  now defines a statement's `pass` as whether the statement is true as written,
  whether that state is good or bad, and asks for the statements first and the
  overall verdict last. Over the same 270 calls Opus 5.5 went from 43 false
  passes to none, and from 96% defect detection to 100%. The definition alone,
  without the reordering, left 7 to 17.
- **`confidence` is not a warning light.** Models mark 93–100% of their answers
  `high`, and `gpt-6-luna` marks 80% of its wrong answers `high` too.

Full methodology, how to run a sweep, and how to add your own dataset:
[`bench/README.md`](bench/README.md).

## License

MIT
