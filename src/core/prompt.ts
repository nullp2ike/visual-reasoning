import { LOCATE_NORMALIZED_SCALE } from "../constants.js";
import type { ImageSize, LocateCoordinates } from "../types.js";

const JSON_INSTRUCTIONS = `
IMPORTANT: You MUST respond with valid JSON only. No markdown, no code blocks, no extra text.
`;

const ISSUE_SCHEMA_INSTRUCTIONS = `
Each issue must have:
- "priority": "critical" | "major" | "minor"
- "category": "accessibility" | "missing-element" | "layout" | "content" | "styling" | "functionality" | "performance" | "other"
- "description": what the issue is
- "suggestion": how to fix or improve it
`;

/**
 * What a statement's verdict means. Without it a model can read "pass" as
 * "nothing is wrong here" and pass a false statement whose truth would have
 * been a defect ("A loading spinner is displayed", on a screen with none).
 */
const STATEMENT_VERDICT_RULE = `A statement's "pass" says whether the statement, as written, is true of what is shown, not whether the state it describes is good or bad: "An error message is displayed" passes when an error message is displayed and fails when none is. Do not turn a statement into a negative check or guess at what its author intended`;

/**
 * The overall "pass" comes last on purpose. Providers that take no response
 * schema write the keys in the order shown here, and a model that had already
 * written `"pass": true` passed a false statement further down to keep the
 * result consistent (claude-opus-5-5: 43 false passes in 270 calls with the
 * verdict first, 0 with it last).
 */
const CHECK_OUTPUT_SCHEMA_IMAGE = `IMPORTANT: Follow this evaluation order:
1. First, evaluate EACH statement independently and populate the "statements" array
2. ${STATEMENT_VERDICT_RULE}
3. Include "issues" only for statements that failed
4. Write "reasoning" as a brief overall summary of the evaluation
5. Last, set "pass" to true ONLY if every statement passed (logical AND of all statement results)

Respond with a JSON object matching this exact structure, with the keys in this order:
{
  "statements": [           // one entry per statement, in order — write these FIRST
    {
      "statement": string,  // the original statement text
      "pass": boolean,      // true if the statement, as written, is true of what is shown; false if it is not
      "reasoning": string,  // explanation for this statement
      "confidence": "high" | "medium" | "low"
        // high = clearly visible/absent with no ambiguity
        // medium = present but partially obscured, small, or borderline
        // low = cannot determine with certainty from the screenshot
    }
  ],
  "issues": [...],          // one issue per failing statement (empty if all pass)
  "reasoning": string,      // brief overall summary of the evaluation
  "pass": boolean           // true ONLY if ALL statements passed — derive from the statements array, write it LAST
}
${ISSUE_SCHEMA_INSTRUCTIONS}

Only include issues for statements that fail. If all statements pass, issues should be an empty array.

Example for a failing check:
{
  "statements": [
    { "statement": "The page header is visible", "pass": true, "reasoning": "Header with logo is clearly visible at the top", "confidence": "high" },
    { "statement": "The submit button is visible", "pass": false, "reasoning": "No submit button found in the visible area of the page", "confidence": "high" }
  ],
  "issues": [
    { "priority": "major", "category": "missing-element", "description": "Submit button is not visible on the page", "suggestion": "Verify the submit button component is rendered and not hidden by CSS" }
  ],
  "reasoning": "The submit button is not visible on the page.",
  "pass": false
}
${JSON_INSTRUCTIONS}`;

/**
 * Video check schema. The wording differs only in what the model is looking
 * at: discrete sampled frames, or a continuous clip it samples itself.
 */
function buildCheckOutputSchemaVideo(unit: "frame" | "moment"): string {
  const anyPoint = unit === "frame" ? "ANY frame of the timeline" : "ANY moment of the video";
  const bestPoint =
    unit === "frame"
      ? "the timestamp of the frame that most clearly demonstrates it"
      : "the timestamp of the moment that most clearly demonstrates it";
  const citing = unit === "frame" ? "citing frame timestamps" : "citing timestamps";
  const exampleWhere = unit === "frame" ? "at the 3.5s frame" : "at 3.5s";
  return `IMPORTANT: Follow this evaluation order:
1. First, evaluate EACH statement independently across the entire timeline and populate the "statements" array
2. ${STATEMENT_VERDICT_RULE}
3. A statement passes if it is true at ${anyPoint}, unless the wording explicitly says otherwise (e.g. "throughout", "at all times")
4. For each statement that passes, set "timestampSeconds" to ${bestPoint} (or where it first becomes true). Use null when the statement fails or applies across the whole clip.
5. Include "issues" only for statements that failed
6. Write "reasoning" as a brief overall summary of the evaluation
7. Last, set "pass" to true ONLY if every statement passed (logical AND of all statement results)

Respond with a JSON object matching this exact structure, with the keys in this order:
{
  "statements": [           // one entry per statement, in order — write these FIRST
    {
      "statement": string,  // the original statement text
      "pass": boolean,      // true if the statement, as written, is true at any point in the timeline; false if it is not
      "reasoning": string,  // explanation for this statement, ${citing} where relevant
      "confidence": "high" | "medium" | "low",
      "timestampSeconds": number | null
        // seconds from the start of the clip where the statement is most clearly true,
        // or null if it failed / applies across the whole clip
    }
  ],
  "issues": [...],          // one issue per failing statement (empty if all pass)
  "reasoning": string,      // brief overall summary of the evaluation
  "pass": boolean           // true ONLY if ALL statements passed — derive from the statements array, write it LAST
}
${ISSUE_SCHEMA_INSTRUCTIONS}

Only include issues for statements that fail. If all statements pass, issues should be an empty array.

Example for a passing video check:
{
  "statements": [
    { "statement": "A success toast with text 'Saved' appears", "pass": true, "reasoning": "A green toast labeled 'Saved' is visible in the bottom-right ${exampleWhere}", "confidence": "high", "timestampSeconds": 3.5 }
  ],
  "issues": [],
  "reasoning": "The success toast appeared briefly around 3.5s.",
  "pass": true
}
${JSON_INSTRUCTIONS}`;
}

const CHECK_OUTPUT_SCHEMA_VIDEO = buildCheckOutputSchemaVideo("frame");
const CHECK_OUTPUT_SCHEMA_NATIVE_VIDEO = buildCheckOutputSchemaVideo("moment");

const ASK_OUTPUT_SCHEMA_IMAGE = `Respond with a JSON object matching this exact structure:
{
  "summary": string,        // high-level analysis summary
  "issues": [...]           // list of issues/findings, can be empty
}
${ISSUE_SCHEMA_INSTRUCTIONS}

Prioritize issues by severity:
- "critical": blocks functionality, breaks accessibility, data loss risk
- "major": significant usability or visual problem
- "minor": cosmetic issue, minor improvement suggestion

Example:
{
  "summary": "Found 2 issues: a critical accessibility problem and a minor cosmetic issue.",
  "issues": [
    { "priority": "critical", "category": "accessibility", "description": "Submit button has insufficient color contrast", "suggestion": "Increase contrast so text is clearly readable against the background" },
    { "priority": "minor", "category": "content", "description": "Placeholder text 'Lorem ipsum' visible in sidebar", "suggestion": "Replace with actual content or remove the placeholder section" }
  ]
}
${JSON_INSTRUCTIONS}`;

export interface AskBoxesPromptOptions {
  /** The convention the model answers in. */
  readonly coordinates: Exclude<LocateCoordinates, "auto">;
  /** Pixel size of the image as sent. Stated in the prompt for the pixel convention only. */
  readonly imageSize: ImageSize;
}

function buildBoxCoordinatesRule({ coordinates, imageSize }: AskBoxesPromptOptions): string {
  if (coordinates === "pixels") {
    return `The image is ${imageSize.width} pixels wide and ${imageSize.height} pixels tall. Give the edges as whole pixel coordinates in this image: (0, 0) is the top-left corner, "left" and "right" go up to ${imageSize.width}, "top" and "bottom" go up to ${imageSize.height}.`;
  }
  return `Give the edges as whole numbers from 0 to ${LOCATE_NORMALIZED_SCALE}, relative to the image: "left" and "right" run from 0 at the left edge to ${LOCATE_NORMALIZED_SCALE} at the right edge, "top" and "bottom" from 0 at the top edge to ${LOCATE_NORMALIZED_SCALE} at the bottom edge.`;
}

/** `ASK_OUTPUT_SCHEMA_IMAGE` with each issue also placed on the image. */
function buildAskOutputSchemaBoxes(options: AskBoxesPromptOptions): string {
  return `Respond with a JSON object matching this exact structure:
{
  "summary": string,        // high-level analysis summary
  "issues": [...]           // list of issues/findings, can be empty
}
${ISSUE_SCHEMA_INSTRUCTIONS.trimEnd()}
- "boxes": where the issue is visible, as a list of { "left": number, "top": number, "right": number, "bottom": number }

Prioritize issues by severity:
- "critical": blocks functionality, breaks accessibility, data loss risk
- "major": significant usability or visual problem
- "minor": cosmetic issue, minor improvement suggestion

Rules for "boxes":
- Draw each box tightly around the affected element itself: the text, icon, badge, image or button that is wrong, not the card or section that contains it.
- Use one box per affected element. If the issue is about how several elements relate (duplicated, overlapping, misaligned), box each of them.
- If something is missing, box the empty place where it should be.
- If the issue has no particular place on the image, use an empty list. Do not guess a place.
- ${buildBoxCoordinatesRule(options)}

Example:
{
  "summary": "Found 2 issues: a critical accessibility problem and a minor performance concern.",
  "issues": [
    { "priority": "critical", "category": "accessibility", "description": "Submit button has insufficient color contrast", "suggestion": "Increase contrast so text is clearly readable against the background", "boxes": [{ "left": 120, "top": 540, "right": 380, "bottom": 590 }] },
    { "priority": "minor", "category": "performance", "description": "The page appears to have been captured before it finished loading", "suggestion": "Wait for the content to load before showing the page", "boxes": [] }
  ]
}
${JSON_INSTRUCTIONS}`;
}

const ASK_OUTPUT_SCHEMA_VIDEO = `Respond with a JSON object matching this exact structure:
{
  "summary": string,            // high-level summary of what happens across the timeline
  "issues": [...],              // list of issues/findings, can be empty
  "frameReferences": number[]   // 0-based indices of frames the answer relies on (in order)
}
${ISSUE_SCHEMA_INSTRUCTIONS}

Prioritize issues by severity (critical / major / minor) as for image input.
Cite frame indices in "frameReferences" so the user can locate the moments you describe.
${JSON_INSTRUCTIONS}`;

const ASK_OUTPUT_SCHEMA_NATIVE_VIDEO = `Respond with a JSON object matching this exact structure:
{
  "summary": string,                // high-level summary of what happens across the video
  "issues": [...],                  // list of issues/findings, can be empty
  "timestampReferences": number[]   // seconds from the start of the clip of the moments the answer relies on (in order)
}
${ISSUE_SCHEMA_INSTRUCTIONS}

Prioritize issues by severity (critical / major / minor) as for image input.
Cite timestamps in "timestampReferences" so the user can locate the moments you describe.
${JSON_INSTRUCTIONS}`;

const COMPARE_OUTPUT_SCHEMA = `Respond with a JSON object matching this exact structure:
{
  "pass": boolean,          // true if no critical or major changes found
  "reasoning": string,      // overall summary of changes detected
  "changes": [              // list of all visual differences detected (empty if images are identical)
    {
      "description": string,  // what changed between the images
      "severity": "critical" | "major" | "minor"
        // critical = element removed, layout broken, functionality lost
        // major = significant visual change that may be unintentional
        // minor = small stylistic difference (color, spacing, font)
    }
  ]
}

If the images appear identical, set pass to true, explain in reasoning, and return an empty changes array.
${JSON_INSTRUCTIONS}`;

const DEFAULT_CHECK_ROLE =
  "You are a visual QA assistant. Evaluate the provided image precisely and objectively.";

const DEFAULT_CHECK_ROLE_VIDEO =
  "You are a visual QA assistant. Evaluate the provided sequence of video frames precisely and objectively, treating them as a chronological timeline.";

const DEFAULT_ASK_ROLE =
  "You are a visual QA assistant. Analyze the provided image based on the user's request.";

const DEFAULT_ASK_ROLE_VIDEO =
  "You are a visual QA assistant. Analyze the provided sequence of video frames as a chronological timeline based on the user's request.";

const DEFAULT_CHECK_ROLE_NATIVE_VIDEO =
  "You are a visual QA assistant. Evaluate the provided video recording precisely and objectively, treating it as a chronological timeline.";

const DEFAULT_ASK_ROLE_NATIVE_VIDEO =
  "You are a visual QA assistant. Analyze the provided video recording as a chronological timeline based on the user's request.";

/**
 * Describes the media accompanying a prompt so the builders can adapt the
 * role, schema, and timeline guidance accordingly.
 */
export type MediaContext =
  | { kind: "image" }
  | {
      kind: "video";
      frameTimestamps: readonly number[];
      durationSeconds: number;
      /** Sampled frames omitted because they matched the preceding kept frame. */
      droppedUnchanged?: number;
    }
  | {
      /** The video itself was attached; the provider samples it. */
      kind: "native-video";
      durationSeconds: number;
    };

function buildNativeVideoSection(durationSeconds: number): string {
  return `Video recording:
- Total duration: ${durationSeconds.toFixed(2)}s

The attached file is the complete video recording. Treat it as a chronological timeline and refer to moments by timestamp (seconds from the start of the clip) where helpful.`;
}

function buildVideoTimelineSection(
  frameTimestamps: readonly number[],
  durationSeconds: number,
  droppedUnchanged = 0,
): string {
  const formatted = frameTimestamps.map((t, i) => `  ${i}: ${t.toFixed(2)}s`).join("\n");
  const attached = frameTimestamps.length;
  const sampledLine =
    droppedUnchanged > 0
      ? `- ${attached + droppedUnchanged} frames sampled (in chronological order); ${droppedUnchanged} ` +
        `${droppedUnchanged === 1 ? "was" : "were"} dropped because ` +
        `${droppedUnchanged === 1 ? "it" : "they"} did not visibly change from the preceding kept frame, ` +
        `so ${attached} ${attached === 1 ? "image is" : "images are"} attached`
      : `- ${attached} frames sampled (in chronological order)`;
  const droppedGuidance =
    droppedUnchanged > 0
      ? ` Frames sampled between two consecutive listed timestamps looked the same as the earlier listed frame, and frames sampled after the last listed timestamp looked the same as the last attached image until the clip ended at ${durationSeconds.toFixed(2)}s.`
      : "";
  return `Video timeline:
- Total duration: ${durationSeconds.toFixed(2)}s
${sampledLine}
- Frame index → timestamp:
${formatted}

Treat the attached images as a chronological timeline. The first image is the earliest frame, the last is the latest. Refer to frames by timestamp where helpful.${droppedGuidance}`;
}

const COMPARE_ROLE =
  "You are performing a visual regression test. Compare the BEFORE image (baseline) to the AFTER image (current) and identify all visual differences. Flag changes that appear unintentional or problematic.";

const COMPARE_EDGE_RULES: readonly string[] = [
  "The BEFORE image is the baseline/expected state.",
  "Flag removals and layout changes as higher severity. Color and spacing changes are lower severity unless they break readability.",
  "If the images appear identical, report no changes and pass.",
];

export interface CheckPromptOptions {
  readonly role?: string;
  readonly instructions?: readonly string[];
  readonly media?: MediaContext;
}

export interface AskPromptOptions {
  readonly instructions?: readonly string[];
  readonly media?: MediaContext;
  /** Ask for a bounding box per issue. Image input only. */
  readonly boxes?: AskBoxesPromptOptions;
}

export interface ComparePromptOptions {
  readonly userPrompt?: string;
  readonly instructions?: readonly string[];
}

function buildInstructionsSection(instructions: readonly string[]): string {
  return (
    "Additional instructions:\n" + instructions.map((instruction) => `- ${instruction}`).join("\n")
  );
}

export function buildCheckPrompt(
  statements: string | string[],
  options?: CheckPromptOptions,
): string {
  const stmts = Array.isArray(statements) ? statements : [statements];
  const statementsBlock = stmts.map((s, i) => `${i + 1}. "${s}"`).join("\n");
  const media = options?.media;
  const defaultRole =
    media?.kind === "video"
      ? DEFAULT_CHECK_ROLE_VIDEO
      : media?.kind === "native-video"
        ? DEFAULT_CHECK_ROLE_NATIVE_VIDEO
        : DEFAULT_CHECK_ROLE;

  const sections = [options?.role ?? defaultRole];

  if (media?.kind === "video") {
    sections.push(
      buildVideoTimelineSection(
        media.frameTimestamps,
        media.durationSeconds,
        media.droppedUnchanged,
      ),
    );
  } else if (media?.kind === "native-video") {
    sections.push(buildNativeVideoSection(media.durationSeconds));
  }

  if (options?.instructions && options.instructions.length > 0) {
    sections.push(buildInstructionsSection(options.instructions));
  }

  sections.push(`Statements to evaluate:\n${statementsBlock}`);
  sections.push(
    media?.kind === "video"
      ? CHECK_OUTPUT_SCHEMA_VIDEO
      : media?.kind === "native-video"
        ? CHECK_OUTPUT_SCHEMA_NATIVE_VIDEO
        : CHECK_OUTPUT_SCHEMA_IMAGE,
  );

  return sections.join("\n\n");
}

export function buildAskPrompt(userPrompt: string, options?: AskPromptOptions): string {
  const media = options?.media;
  const sections = [
    media?.kind === "video"
      ? DEFAULT_ASK_ROLE_VIDEO
      : media?.kind === "native-video"
        ? DEFAULT_ASK_ROLE_NATIVE_VIDEO
        : DEFAULT_ASK_ROLE,
  ];

  if (media?.kind === "video") {
    sections.push(
      buildVideoTimelineSection(
        media.frameTimestamps,
        media.durationSeconds,
        media.droppedUnchanged,
      ),
    );
  } else if (media?.kind === "native-video") {
    sections.push(buildNativeVideoSection(media.durationSeconds));
  }

  if (options?.instructions && options.instructions.length > 0) {
    sections.push(buildInstructionsSection(options.instructions));
  }

  sections.push(`User request: ${userPrompt}`);
  sections.push(
    media?.kind === "video"
      ? ASK_OUTPUT_SCHEMA_VIDEO
      : media?.kind === "native-video"
        ? ASK_OUTPUT_SCHEMA_NATIVE_VIDEO
        : options?.boxes
          ? buildAskOutputSchemaBoxes(options.boxes)
          : ASK_OUTPUT_SCHEMA_IMAGE,
  );

  return sections.join("\n\n");
}

const LOCATE_ROLE =
  "You are a UI automation assistant. Find the element described below in the provided screenshot and give the point where a click or tap would activate it.";

export interface LocatePromptOptions {
  /** The convention the model answers in. */
  readonly coordinates: Exclude<LocateCoordinates, "auto">;
  /** Pixel size of the image as sent. Stated in the prompt for the pixel convention only. */
  readonly imageSize: ImageSize;
  readonly maxMatches: number;
  readonly instructions?: readonly string[];
}

function buildLocateCoordinatesSection(
  coordinates: Exclude<LocateCoordinates, "auto">,
  imageSize: ImageSize,
): string {
  if (coordinates === "pixels") {
    return `Coordinates: the image is ${imageSize.width} pixels wide and ${imageSize.height} pixels tall. Give "x" and "y" as whole pixel coordinates in this image. (0, 0) is the top-left corner; "x" grows to the right up to ${imageSize.width} and "y" grows downward up to ${imageSize.height}.`;
  }
  return `Coordinates: give "x" and "y" as whole numbers from 0 to ${LOCATE_NORMALIZED_SCALE}, relative to the image. "x" is the horizontal position, 0 at the left edge and ${LOCATE_NORMALIZED_SCALE} at the right edge. "y" is the vertical position, 0 at the top edge and ${LOCATE_NORMALIZED_SCALE} at the bottom edge.`;
}

/**
 * Prompt for `locate()`. The JSON keys are listed in the order the response
 * schema requests them: the reasoning settles which elements match before any
 * coordinate is written, and each match is named before it is pointed at.
 */
export function buildLocatePrompt(description: string, options: LocatePromptOptions): string {
  const cap = `up to ${options.maxMatches} ${options.maxMatches === 1 ? "match" : "matches"}`;
  const sections = [LOCATE_ROLE];

  if (options.instructions && options.instructions.length > 0) {
    sections.push(buildInstructionsSection(options.instructions));
  }

  sections.push(`Element to locate: ${description}`);
  sections.push(`Rules:
- Return one match for every element on screen that fits the description, ${cap}. If the description fits several elements, return each of them; if it singles one out, return only that one.
- Order matches from most to least likely. Order equally likely matches top to bottom, then left to right.
- Return at most one match per element.
- For each match give the centre of the element's clickable area: the middle of the button, field, chip, tab, link or card. Not its edge, and not a point that is merely near it.
- If no element on screen fits the description, return an empty "matches" array. Do not guess, and do not return a similar or nearby element instead.`);
  sections.push(buildLocateCoordinatesSection(options.coordinates, options.imageSize));
  sections.push(`Respond with a JSON object matching this exact structure:
{
  "reasoning": string,   // one or two sentences: which elements fit the description, or why none does
  "matches": [           // most likely first; empty if nothing fits
    {
      "label": string,   // short name of the matched element, enough to tell matches apart
      "x": number,
      "y": number
    }
  ]
}
${JSON_INSTRUCTIONS}`);

  return sections.join("\n\n");
}

export function buildAiDiffPrompt(): string {
  return `You are given two screenshots of the same page or component.
Generate a single annotated image that clearly highlights the visual differences between the first and second images.
- Overlay semi-transparent red rectangles or outlines on areas that changed
- Keep unchanged areas visible but slightly dimmed
- The output image should match the dimensions of the input images
- Focus on meaningful visual differences: layout shifts, missing elements, color changes, text differences`;
}

export function buildAiDiffCodeExecutionPrompt(): string {
  return `${buildAiDiffPrompt()}

Write Python code using PIL/Pillow for image processing and matplotlib for rendering to accomplish the above.
Your code MUST load both input images and display the result using matplotlib.`;
}

export function buildComparePrompt(options?: ComparePromptOptions): string {
  const evaluation = options?.userPrompt
    ? `User request: ${options.userPrompt}`
    : "Identify all visual differences between the baseline and current screenshot. Flag any changes that appear unintentional or problematic.";

  const instructions = options?.instructions
    ? [...COMPARE_EDGE_RULES, ...options.instructions]
    : COMPARE_EDGE_RULES;

  const sections = [
    COMPARE_ROLE,
    buildInstructionsSection(instructions),
    evaluation,
    COMPARE_OUTPUT_SCHEMA,
  ];

  return sections.join("\n\n");
}
