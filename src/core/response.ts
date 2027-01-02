import { z } from "zod/v3";
import { VisualAIResponseParseError } from "../errors.js";
import {
  AskResultSchema,
  CheckResultSchema,
  CompareResultSchema,
  IssueSchema,
  StatementResultSchema,
} from "../types.js";
import type { AskResult, CheckResult, CompareResult } from "../types.js";

function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/s.exec(trimmed);
  return match?.[1] ?? trimmed;
}

export const CheckResponseSchema = CheckResultSchema.omit({ usage: true });
/**
 * What video `check()` requests from strict structured-output providers: the
 * parse schema's fields with the keys in the order the check prompt asks for,
 * the statements first and the overall verdict last. Such a provider writes
 * keys in schema order, and a model that has already written `"pass": true`
 * tends to pass a false statement further down to stay consistent with it (see
 * `CHECK_OUTPUT_SCHEMA_IMAGE`). Parsing keeps `CheckResponseSchema`, so the key
 * order of a returned result is unchanged.
 */
export const CheckVideoResponseSchema = z.object({
  statements: CheckResponseSchema.shape.statements,
  issues: CheckResponseSchema.shape.issues,
  reasoning: CheckResponseSchema.shape.reasoning,
  pass: CheckResponseSchema.shape.pass,
});
/**
 * What image `check()` and the image-only check helpers request from strict
 * structured-output providers. Only the video check prompts ask for a
 * per-statement `timestampSeconds`; requiring it on image calls made
 * nemotron-3.5-super-vl loop in whitespace until the output budget ran out
 * (6 of 12 `elementsVisible()` calls, against 0 of 12 without it), the same
 * failure `AskImageResponseSchema` fixed for `ask()`. Video checks keep it in
 * `CheckVideoResponseSchema`, and parsing uses `CheckResponseSchema` for every kind.
 */
export const CheckImageResponseSchema = CheckVideoResponseSchema.extend({
  statements: z.array(StatementResultSchema.omit({ timestampSeconds: true })),
});
/** `boxes` is left out: only `AskBoxesResponseSchema` asks for it, in the model's coordinates. */
export const AskResponseSchema = AskResultSchema.omit({ usage: true }).extend({
  issues: z.array(IssueSchema),
});
/**
 * What `ask()` requests from strict structured-output providers, one schema per
 * media kind so the schema never requires a field its prompt does not mention.
 * The image prompt describes only `summary` and `issues`; requiring the
 * video-only `frameReferences` as well made gpt-6.1-sol and gpt-6-astra stall
 * in endless whitespace after `issues` until `max_output_tokens` ran out (7 of
 * 20 and 3 of 12 calls, against 0 of 60 and 0 of 12 without it). Sampled-frame
 * video prompts ask for `frameReferences` and native video prompts for
 * `timestampReferences`, so each keeps only its own. Parsing still uses
 * `AskResponseSchema`, where both fields are optional.
 */
export const AskImageResponseSchema = AskResponseSchema.omit({
  frameReferences: true,
  timestampReferences: true,
});
export const AskFramesResponseSchema = AskResponseSchema.omit({ timestampReferences: true });
export const AskNativeVideoResponseSchema = AskResponseSchema.omit({ frameReferences: true });
/**
 * What image `ask()` requests and parses when the caller wants boxes. `boxes`
 * comes last in an issue so the model has described the issue before it places
 * it, and the edges are named because models disagree on the order of a bare
 * four-number array (Gemini's own format puts y first).
 */
export const AskBoxesResponseSchema = AskImageResponseSchema.extend({
  issues: z.array(
    IssueSchema.extend({
      boxes: z.array(
        z.object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() }),
      ),
    }),
  ),
});
export type AskBoxesResponse = z.infer<typeof AskBoxesResponseSchema>;
export const CompareResponseSchema = CompareResultSchema.omit({ usage: true });
/**
 * What `locate()` asks the model for: coordinates in whichever convention the
 * prompt named, converted to image pixels by `toLocateMatches`. Key order is
 * the order a strict structured-output provider writes them in, so the model
 * decides which elements match (`reasoning`) before it commits to a point, and
 * names each match (`label`) before pointing at it.
 */
export const LocateResponseSchema = z.object({
  reasoning: z.string(),
  matches: z.array(z.object({ label: z.string(), x: z.number(), y: z.number() })),
});
export type LocateResponse = z.infer<typeof LocateResponseSchema>;

/**
 * Control characters other than tab, newline and carriage return. Nothing a
 * model says about a screenshot legitimately contains them, but two routes have
 * been observed emitting them anyway:
 *
 * - Kimi via OpenRouter writes them raw inside string literals, which strict
 *   JSON.parse rejects outright, failing an otherwise good response.
 * - Muse Spark via OpenRouter mangles non-ASCII characters into escaped control
 *   characters: "−" arrives as \u0002 followed by the digits, "é" as \u0000
 *   followed by "e9". Those parse cleanly and then reach the caller as garbage
 *   inside `statements[].statement`, where Zod cannot catch them because any
 *   string validates.
 *
 * The original character cannot be recovered, so it is dropped. That leaves
 * "20%" rather than "−20%", which is wrong but printable, searchable, and safe
 * to log; the control byte was none of those.
 */
// eslint-disable-next-line no-control-regex
const STRAY_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/**
 * Parse JSON, retrying once with raw control characters replaced by spaces.
 * The retry is safe: between tokens a control character is whitespace, and
 * inside a string it stands in for text that was already unreadable.
 */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (first) {
    try {
      // eslint-disable-next-line no-control-regex
      return JSON.parse(text.replace(/[\u0000-\u001f]/g, " ")) as unknown;
    } catch {
      throw first;
    }
  }
}

/**
 * Return the first balanced top-level `{...}` in `text`, or undefined if there
 * is none. The scan is string-aware, so braces and escaped quotes inside string
 * values do not affect the depth. Used when a model appends (or prepends) prose
 * to an otherwise complete object, such as a "Correction: ..." note after it.
 */
function extractFirstObject(text: string): string | undefined {
  const start = text.indexOf("{");
  if (start === -1) return undefined;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return undefined;
}

const WHITESPACE = new Set([" ", "\t", "\n", "\r"]);
const VALUE_START = /^[-0-9"{[tfn]$/;

function nextSignificant(text: string, from: number): number {
  let i = from;
  while (i < text.length && WHITESPACE.has(text[i] ?? "")) i++;
  return i;
}

/**
 * Escape double quotes that a model left unescaped inside string values, as in
 * `"reasoning": "a toast reading "Added" is visible"`. A quote inside a string
 * is taken as its terminator only when what follows is structurally the only
 * thing that can follow a string there:
 *
 * - in a key: `:`
 * - in an object value: `}`, or `,` and then the `"` of the next key
 * - in an array element: `]`, or `,` and then the start of another value
 *
 * Every other quote is escaped. Scanning stops when the top-level value closes,
 * so trailing prose is dropped too. This cannot tell `"Save", "Cancel"` inside
 * a sentence from a string ending followed by a new key, so the result is only
 * trusted if every key in it looks like an identifier (see `hasIdentifierKeys`);
 * a misread quote turns the rest of the sentence into a key with spaces in it.
 */
function repairUnescapedQuotes(text: string): string {
  const start = text.indexOf("{");
  if (start === -1) return text;
  const containers: ("{" | "[")[] = [];
  let out = "";
  let prev = "";
  for (let i = start; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (ch !== '"') {
      out += ch;
      if (ch === "{" || ch === "[") containers.push(ch);
      else if (ch === "}" || ch === "]") {
        containers.pop();
        if (containers.length === 0) return out;
      }
      if (!WHITESPACE.has(ch)) prev = ch;
      continue;
    }

    const container = containers[containers.length - 1];
    const isKey = container === "{" && (prev === "{" || prev === ",");
    out += '"';
    let j = i + 1;
    for (; j < text.length; j++) {
      const c = text[j] ?? "";
      if (c === "\\") {
        out += c + (text[j + 1] ?? "");
        j++;
      } else if (c === '"') {
        if (closesString(text, j, isKey, container)) break;
        out += '\\"';
      } else {
        out += c;
      }
    }
    if (j < text.length) out += '"';
    i = j;
    prev = '"';
  }
  return out;
}

function closesString(
  text: string,
  quote: number,
  isKey: boolean,
  container: "{" | "[" | undefined,
): boolean {
  const next = text[nextSignificant(text, quote + 1)];
  if (next === undefined) return true;
  if (isKey) return next === ":";
  const after = text[nextSignificant(text, nextSignificant(text, quote + 1) + 1)] ?? "";
  if (container === "{") return next === "}" || (next === "," && after === '"');
  if (container === "[") return next === "]" || (next === "," && VALUE_START.test(after));
  return false;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** True if every object key anywhere in `value` is identifier-shaped. */
function hasIdentifierKeys(value: unknown): boolean {
  if (Array.isArray(value)) return value.every((item: unknown) => hasIdentifierKeys(item));
  if (value !== null && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).every(
      ([key, item]) => IDENTIFIER.test(key) && hasIdentifierKeys(item),
    );
  }
  return true;
}

/**
 * Parse a model response that should be one JSON object. Strict parsing (with
 * the control-character retry) runs first, so well-formed responses are never
 * touched. Only if it fails are two observed near-misses recovered: prose
 * around a complete object, and unescaped quotes inside string values. Throws
 * the strict parse error if neither recovery yields a parse.
 */
function parseModelJson(text: string): unknown {
  try {
    return parseJson(text);
  } catch (strictError) {
    const extracted = extractFirstObject(text);
    if (extracted !== undefined && extracted !== text) {
      try {
        return parseJson(extracted);
      } catch {
        // Fall through to the quote repair.
      }
    }
    try {
      const repaired = parseJson(repairUnescapedQuotes(text));
      if (hasIdentifierKeys(repaired)) return repaired;
    } catch {
      // Report the strict error below; it describes the original text.
    }
    throw strictError;
  }
}

/** Drop stray control characters from every string in a parsed JSON value. */
export function stripControlCharacters<T>(value: T): T {
  if (typeof value === "string") return value.replace(STRAY_CONTROL_CHARS, "") as T;
  if (Array.isArray(value)) return value.map((item: unknown) => stripControlCharacters(item)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = stripControlCharacters(item);
    }
    return out as T;
  }
  return value;
}

function parseResponse<T>(raw: string, schema: z.ZodType<T>): T {
  let parsed: unknown;
  try {
    parsed = stripControlCharacters(parseModelJson(stripCodeFences(raw)));
  } catch {
    throw new VisualAIResponseParseError(
      `Failed to parse AI response as JSON: ${raw.slice(0, 200)}`,
      raw,
    );
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new VisualAIResponseParseError(
      `AI response does not match expected schema: ${result.error.message}`,
      raw,
    );
  }

  return result.data;
}

function reconcileCheckResult(result: Omit<CheckResult, "usage">): Omit<CheckResult, "usage"> {
  if (result.statements.length === 0) {
    return result;
  }

  const passCount = result.statements.filter((s) => s.pass).length;
  const total = result.statements.length;
  const computedPass = passCount === total;
  const countPrefix = `${passCount} of ${total} checks passed`;
  const reasoning = `${countPrefix}. ${result.reasoning}`;

  return {
    ...result,
    pass: computedPass,
    reasoning,
  };
}

export function parseCheckResponse(raw: string): Omit<CheckResult, "usage"> {
  const result = parseResponse(raw, CheckResponseSchema);
  return reconcileCheckResult(result);
}

export function parseAskResponse(raw: string): Omit<AskResult, "usage"> {
  const result = parseResponse(raw, AskResponseSchema);
  return {
    ...result,
    frameReferences: result.frameReferences ?? undefined,
    timestampReferences: result.timestampReferences ?? undefined,
  };
}

export function parseAskBoxesResponse(raw: string): AskBoxesResponse {
  return parseResponse(raw, AskBoxesResponseSchema);
}

export function parseCompareResponse(raw: string): Omit<CompareResult, "usage"> {
  return parseResponse(raw, CompareResponseSchema);
}

export function parseLocateResponse(raw: string): LocateResponse {
  return parseResponse(raw, LocateResponseSchema);
}
