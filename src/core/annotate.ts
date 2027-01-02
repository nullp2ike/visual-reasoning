import sharp from "sharp";
import { VisualAIImageError } from "../errors.js";
import type { AskIssue, ImageInput, ImageSize, IssuePriority } from "../types.js";
import { normalizeImageWithSize } from "./image.js";

/** Box colours, by the issue's priority. */
export const PRIORITY_COLOURS: Readonly<Record<IssuePriority, string>> = {
  critical: "#d50000",
  major: "#f57c00",
  minor: "#1565c0",
};

interface BadgeColour {
  fill: string;
  /** Colour of the number, and of the badge's border. */
  text: string;
}

/**
 * Badge colours, by the issue's position in the list, so the boxes of one issue
 * can be matched at a glance. None is close to a priority colour. Later issues
 * reuse them from the start; the number still tells those apart.
 */
export const BADGE_COLOURS: readonly BadgeColour[] = [
  { fill: "#7b1fa2", text: "#ffffff" },
  { fill: "#ffeb3b", text: "#000000" },
  { fill: "#2e7d32", text: "#ffffff" },
  { fill: "#00e5ff", text: "#000000" },
  { fill: "#111111", text: "#ffffff" },
  { fill: "#ffffff", text: "#000000" },
];

function badgeColour(index: number): BadgeColour {
  const colour = BADGE_COLOURS[index % BADGE_COLOURS.length];
  if (!colour) throw new RangeError(`No badge colour for issue ${index}`);
  return colour;
}

/** Outline thickness as a share of the image's shorter side, so it reads the same at any size. */
const STROKE_RATIO = 1 / 270;
const MIN_STROKE = 2;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * The rectangle to stroke for a box: just outside it, because a tight box often
 * touches the text it marks, but never past the edge of the image.
 */
function outlineRect(normalized: Rect, image: ImageSize, stroke: number): Rect {
  const inset = stroke / 2;
  const x = Math.max(inset, normalized.x * image.width - stroke);
  const y = Math.max(inset, normalized.y * image.height - stroke);
  const right = Math.min(
    image.width - inset,
    (normalized.x + normalized.width) * image.width + stroke,
  );
  const bottom = Math.min(
    image.height - inset,
    (normalized.y + normalized.height) * image.height + stroke,
  );
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * Put a badge just above its box, or inside the top edge where there is no room
 * above, moving it right past badges already placed. When the row is full the
 * badge stays at the box and may cover another.
 */
function placeBadge(box: Rect, badge: ImageSize, image: ImageSize, placed: readonly Rect[]): Rect {
  const home: Rect = {
    x: Math.max(0, Math.min(box.x, image.width - badge.width)),
    y: box.y >= badge.height ? box.y - badge.height : box.y,
    ...badge,
  };
  let candidate = home;
  for (;;) {
    const current = candidate;
    const blocker = placed.find((other) => overlaps(current, other));
    if (!blocker) return candidate;
    candidate = { ...candidate, x: blocker.x + blocker.width };
    if (candidate.x + badge.width > image.width) return home;
  }
}

/** A transparent SVG the size of the image, outlining and numbering every box. */
export function issueBoxesSvg(image: ImageSize, issues: readonly AskIssue[]): string {
  const stroke = Math.max(
    MIN_STROKE,
    Math.round(Math.min(image.width, image.height) * STROKE_RATIO),
  );
  const fontSize = stroke * 7;
  const outlines: string[] = [];
  const badges: string[] = [];
  const placed: Rect[] = [];

  issues.forEach((issue, index) => {
    const colour = PRIORITY_COLOURS[issue.priority];
    const { fill, text } = badgeColour(index);
    const label = String(index + 1);
    const badgeSize = {
      width: Math.round(fontSize * (0.7 + 0.6 * label.length)),
      height: Math.round(fontSize * 1.3),
    };
    for (const { normalized } of issue.boxes ?? []) {
      const box = outlineRect(normalized, image, stroke);
      const badge = placeBadge(box, badgeSize, image, placed);
      placed.push(badge);
      outlines.push(
        `<rect class="box" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" ` +
          `fill="${colour}" fill-opacity="0.08" stroke="${colour}" stroke-width="${stroke}"/>`,
      );
      badges.push(
        `<rect class="badge" x="${badge.x}" y="${badge.y}" width="${badge.width}" height="${badge.height}" fill="${fill}" stroke="${text}" stroke-width="${stroke / 2}"/>` +
          `<text x="${badge.x + badge.width / 2}" y="${badge.y + fontSize}" text-anchor="middle" ` +
          `font-family="Helvetica, Arial, sans-serif" font-size="${fontSize}" font-weight="700" fill="${text}">${label}</text>`,
      );
    }
  });

  // Badges go last so no outline runs over a number.
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${image.width}" height="${image.height}">` +
    outlines.join("") +
    badges.join("") +
    `</svg>`
  );
}

/**
 * Draws the boxes of `ask(image, prompt, { boxes: true })` on the image.
 *
 * Every box is outlined in a colour for its priority (critical red, major
 * orange, minor blue) and numbered with its issue's position in the list, so
 * badge 1 is `issues[0]`. Each number has its own badge colour, shared by all
 * boxes of that issue. Issues without boxes are not drawn but still count.
 * The image may be another size than the one passed to `ask()`.
 *
 * @param image Image source as a buffer, URL, file path, or base64 string.
 * @param issues The `issues` of an `ask()` result.
 * @returns The marked-up image as PNG bytes, the same size as the input.
 * @throws {VisualAIImageError} When the image cannot be loaded or decoded.
 * @example
 * ```ts
 * const { issues } = await client.ask(screenshot, "What looks visually broken?", { boxes: true });
 * await writeFile("issues.png", await drawIssueBoxes(screenshot, issues));
 * ```
 */
export async function drawIssueBoxes(
  image: ImageInput,
  issues: readonly AskIssue[],
): Promise<Buffer> {
  const { image: loaded, originalSize } = await normalizeImageWithSize(image, Infinity);
  try {
    return await sharp(loaded.data)
      .composite([{ input: Buffer.from(issueBoxesSvg(originalSize, issues)) }])
      .png()
      .toBuffer();
  } catch (err) {
    throw new VisualAIImageError(
      `Failed to draw issue boxes: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
