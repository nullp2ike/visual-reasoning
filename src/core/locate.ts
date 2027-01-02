import { LOCATE_NORMALIZED_SCALE, PROVIDER_LOCATE_COORDINATES } from "../constants.js";
import { VisualAIConfigError, VisualAIResponseParseError } from "../errors.js";
import type { ImageSize, LocateCoordinates, LocateMatch, ProviderName } from "../types.js";
import type { LocateResponse } from "./response.js";

export type Convention = Exclude<LocateCoordinates, "auto">;

/** The convention a `locate()` or `ask({ boxes })` call uses: the caller's choice, or the provider's default. */
export function resolveLocateCoordinates(
  requested: LocateCoordinates | undefined,
  provider: ProviderName,
): Convention {
  // Widened to string so a value outside the union still gets a clear error at runtime.
  const value: string = requested ?? "auto";
  if (value === "auto") return PROVIDER_LOCATE_COORDINATES[provider];
  if (value === "normalized" || value === "pixels") return value;
  throw new VisualAIConfigError(
    `Invalid locate coordinates: ${value}. Expected "auto", "normalized", or "pixels".`,
  );
}

/** The range a convention allows on each axis, and how to describe it in an error. */
export function coordinateBounds(
  coordinates: Convention,
  sentSize: ImageSize,
): { xMax: number; yMax: number; range: string } {
  if (coordinates === "pixels") {
    return {
      xMax: sentSize.width,
      yMax: sentSize.height,
      range: `the ${sentSize.width}x${sentSize.height} image`,
    };
  }
  return {
    xMax: LOCATE_NORMALIZED_SCALE,
    yMax: LOCATE_NORMALIZED_SCALE,
    range: `0-${LOCATE_NORMALIZED_SCALE}`,
  };
}

export interface LocateMappingContext {
  /** The convention the prompt asked for. */
  coordinates: Convention;
  /** Size of the image the model saw. Pixel answers are in this space. */
  sentSize: ImageSize;
  /** Size of the image the caller passed in. Returned points are in this space. */
  originalSize: ImageSize;
  maxMatches: number;
}

/**
 * Convert the model's answers to points on the caller's image. A coordinate
 * outside the range its convention allows is rejected rather than clamped: it
 * means the model answered in another convention, and a clamped point would be
 * a confident click in the wrong place.
 */
export function toLocateMatches(
  raw: LocateResponse["matches"],
  context: LocateMappingContext,
  rawResponse: string,
): LocateMatch[] {
  const { coordinates, sentSize, originalSize } = context;
  const { xMax, yMax, range } = coordinateBounds(coordinates, sentSize);

  const matches = raw.map((match): LocateMatch => {
    for (const [axis, value, max] of [
      ["x", match.x, xMax],
      ["y", match.y, yMax],
    ] as const) {
      if (!Number.isFinite(value) || value < 0 || value > max) {
        throw new VisualAIResponseParseError(
          `locate() match "${match.label}" has ${axis}=${value}, outside ${range}`,
          rawResponse,
        );
      }
    }
    const normalized = { x: match.x / xMax, y: match.y / yMax };
    return {
      label: match.label,
      point: {
        // The far edge maps one past the last pixel; keep the point on the image.
        x: Math.min(originalSize.width - 1, Math.round(normalized.x * originalSize.width)),
        y: Math.min(originalSize.height - 1, Math.round(normalized.y * originalSize.height)),
      },
      normalized,
    };
  });
  return matches.slice(0, context.maxMatches);
}
