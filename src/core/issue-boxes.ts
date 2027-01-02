import { VisualAIResponseParseError } from "../errors.js";
import type { ImageSize, IssueBox } from "../types.js";
import { coordinateBounds, type Convention } from "./locate.js";
import type { AskBoxesResponse } from "./response.js";

type RawBox = AskBoxesResponse["issues"][number]["boxes"][number];

export interface BoxMappingContext {
  /** The convention the prompt asked for. */
  coordinates: Convention;
  /** Size of the image the model saw. Pixel answers are in this space. */
  sentSize: ImageSize;
  /** Size of the image the caller passed in. Returned boxes are in this space. */
  originalSize: ImageSize;
}

/** One axis of a box in whole pixels: at least one pixel long, and on the image. */
function toPixelSpan(from: number, to: number, size: number): { start: number; length: number } {
  const start = Math.min(size - 1, Math.round(from * size));
  return { start, length: Math.max(1, Math.round(to * size) - start) };
}

/**
 * Convert the boxes a model gave for one issue to boxes on the caller's image.
 * As with `locate()`, an edge outside the convention's range is rejected rather
 * than clamped: it means the model answered in another convention, and the
 * clamped box would mark the wrong place.
 */
export function toIssueBoxes(
  raw: readonly RawBox[],
  issue: string,
  context: BoxMappingContext,
  rawResponse: string,
): IssueBox[] {
  const { xMax, yMax, range } = coordinateBounds(context.coordinates, context.sentSize);

  return raw.map((box): IssueBox => {
    for (const [edge, value, max] of [
      ["left", box.left, xMax],
      ["top", box.top, yMax],
      ["right", box.right, xMax],
      ["bottom", box.bottom, yMax],
    ] as const) {
      if (!Number.isFinite(value) || value < 0 || value > max) {
        throw new VisualAIResponseParseError(
          `ask() box for issue "${issue}" has ${edge}=${value}, outside ${range}`,
          rawResponse,
        );
      }
    }
    if (box.right < box.left || box.bottom < box.top) {
      throw new VisualAIResponseParseError(
        `ask() box for issue "${issue}" has its edges the wrong way round: ${JSON.stringify(box)}`,
        rawResponse,
      );
    }

    const x = toPixelSpan(box.left / xMax, box.right / xMax, context.originalSize.width);
    const y = toPixelSpan(box.top / yMax, box.bottom / yMax, context.originalSize.height);
    return {
      x: x.start,
      y: y.start,
      width: x.length,
      height: y.length,
      normalized: {
        x: box.left / xMax,
        y: box.top / yMax,
        width: (box.right - box.left) / xMax,
        height: (box.bottom - box.top) / yMax,
      },
    };
  });
}
