import { DEFAULT_MAX_IMAGE_DIMENSION } from "../constants.js";
import { VisualAIVideoError } from "../errors.js";
import { readFile } from "node:fs/promises";
import type {
  Frame,
  FramesInput,
  ImageInput,
  MediaInput,
  NormalizedImage,
  NormalizedVideo,
  TimestampedFrameInput,
  VideoSamplingOptions,
} from "../types.js";
import { saveDebugFrames } from "./debug-frames.js";
import { dedupeFrames, resolveDedupeOptions } from "./frame-dedupe.js";
import { normalizeImage } from "./image.js";
import {
  decodeBase64,
  isDataUrl,
  isFilePath,
  looksLikeVideoBase64,
  parseDataUrl,
} from "./input-detect.js";
import {
  DEFAULT_FPS,
  MAX_FRAMES_HARD_CAP,
  detectVideoMimeType,
  assertDurationWithinLimit,
  extractFrames,
  getVideoMimeFromExtension,
  probeDurationSeconds,
  resolveVideoSamplingOptions,
  resolveVideoToPath,
} from "./video.js";

export type NormalizedMedia =
  | { kind: "image"; image: NormalizedImage }
  | {
      kind: "video";
      /** Frames to send to the provider, after unchanged frames were dropped. */
      frames: Frame[];
      durationSeconds: number;
      /** Sampled frames dropped because they matched the preceding kept frame. */
      droppedUnchanged: number;
    }
  | {
      kind: "native-video";
      /** The video itself, to be sent to a provider that accepts video input. */
      video: NormalizedVideo;
    };

// Only the first 12 bytes (16 base64 chars) are needed to sniff a magic-byte signature.
const VIDEO_MAGIC_BYTE_PREFIX_LEN = 16;

/**
 * Heuristically determines whether `input` is a video. Returns `true` only
 * when we have strong evidence: a recognized extension, a `data:video/*`
 * URL, or video magic bytes in the first 12 bytes of binary input. Anything
 * ambiguous returns `false` so the image pipeline gets a chance.
 *
 * URL inputs are not classified as video — the library does not fetch
 * remote videos.
 */
export function isVideoInput(input: MediaInput): boolean {
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) {
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    return detectVideoMimeType(buf) !== null;
  }

  if (typeof input !== "string") return false;

  if (isDataUrl(input)) {
    const parsed = parseDataUrl(input);
    return parsed?.mimeType.startsWith("video/") ?? false;
  }

  if (isFilePath(input)) {
    return getVideoMimeFromExtension(input) !== undefined;
  }

  // Bare base64 string — only treat as video when prefix + decoded magic
  // bytes both agree, to avoid stealing inputs from the image pipeline.
  if (looksLikeVideoBase64(input)) {
    try {
      const buf = decodeBase64(input.slice(0, VIDEO_MAGIC_BYTE_PREFIX_LEN));
      return detectVideoMimeType(buf) !== null;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Narrows an input to the pre-sampled `FramesInput` shape. Buffers, typed
 * arrays, and strings (all valid `MediaInput`s) are excluded so only a plain
 * `{ frames: [...] }` object matches.
 */
export function isFramesInput(input: unknown): input is FramesInput {
  return (
    typeof input === "object" &&
    input !== null &&
    !Buffer.isBuffer(input) &&
    !(input instanceof Uint8Array) &&
    Array.isArray((input as { frames?: unknown }).frames)
  );
}

function isTimestampedFrameInput(
  frame: ImageInput | TimestampedFrameInput,
): frame is TimestampedFrameInput {
  return (
    typeof frame === "object" &&
    !Buffer.isBuffer(frame) &&
    !(frame instanceof Uint8Array) &&
    "image" in frame
  );
}

/**
 * Normalizes pre-sampled frames into the same `{ kind: "video", frames,
 * durationSeconds }` envelope the video path produces, so everything
 * downstream (provider call, timeline prompt, frame metadata, timestamps,
 * frame references) works unchanged. Never loads ffmpeg.
 */
export async function normalizeFrames(
  input: FramesInput,
  maxDimension: number = DEFAULT_MAX_IMAGE_DIMENSION,
): Promise<NormalizedMedia> {
  const rawFrames = input.frames;
  const fps = input.fps ?? DEFAULT_FPS;

  // Validate before decoding any image so a bad option fails fast.
  resolveDedupeOptions(input.dedupe);

  if (rawFrames.length === 0) {
    throw new VisualAIVideoError("frames must be a non-empty array of image inputs");
  }
  if (rawFrames.length > MAX_FRAMES_HARD_CAP) {
    throw new VisualAIVideoError(
      `frames length ${rawFrames.length} exceeds the hard cap of ${MAX_FRAMES_HARD_CAP}. ` +
        `Pass fewer frames or open an issue if you need a larger limit.`,
    );
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new VisualAIVideoError(`Invalid fps: ${fps}. Must be a finite number > 0.`);
  }

  const sampled: Frame[] = await Promise.all(
    rawFrames.map(async (raw, index): Promise<Frame> => {
      const timestamped = isTimestampedFrameInput(raw);
      const imageInput = timestamped ? raw.image : raw;
      const explicit = timestamped ? raw.timestampSeconds : undefined;
      const timestampSeconds = explicit ?? index / fps;
      if (!Number.isFinite(timestampSeconds) || timestampSeconds < 0) {
        throw new VisualAIVideoError(
          `Invalid timestampSeconds for frame ${index}: ${String(timestampSeconds)}. ` +
            `Must be a finite number >= 0.`,
        );
      }
      const image = await normalizeImage(imageInput, maxDimension);
      return {
        data: image.data,
        mimeType: image.mimeType,
        get base64(): string {
          return image.base64;
        },
        timestampSeconds,
        index,
      };
    }),
  );

  // Duration isn't known for a bare frame sequence; use the latest timestamp so
  // the timeline prompt and frame metadata report a sensible span. Computed
  // over every supplied frame so dropping a static tail does not shorten it.
  const durationSeconds = sampled.reduce((max, f) => Math.max(max, f.timestampSeconds), 0);

  const { frames, dropped } = await dedupeFrames(sampled, input.dedupe);
  await saveDebugFrames(frames);
  return { kind: "video", frames, durationSeconds, droppedUnchanged: dropped };
}

/**
 * Prepares a video for native delivery: resolves it to bytes, probes the
 * duration, and enforces `maxDurationSeconds` before any provider call, exactly
 * as frame sampling does. No frames are extracted.
 */
export async function normalizeNativeVideo(
  input: MediaInput,
  videoOptions?: VideoSamplingOptions,
): Promise<NormalizedMedia> {
  const { fps, maxDurationSeconds } = resolveVideoSamplingOptions(videoOptions);
  const { path, mimeType, cleanup } = await resolveVideoToPath(input, {
    tempDir: videoOptions?.tempDir,
  });
  try {
    const durationSeconds = await probeDurationSeconds(path);
    assertDurationWithinLimit(durationSeconds, maxDurationSeconds);
    const data = await readFile(path);
    return { kind: "native-video", video: { data, mimeType, durationSeconds, fps } };
  } finally {
    try {
      await cleanup();
    } catch {
      // Best-effort cleanup; do not mask the original error path.
    }
  }
}

/**
 * Single entry point used by the client. Accepts pre-sampled frames or auto-detects
 * whether `input` is an image or a video, returning a uniform `NormalizedMedia`
 * envelope. With `nativeVideo` set, a video input is prepared for native
 * delivery instead of being sampled into frames; images and pre-sampled frames
 * are unaffected.
 */
export async function normalizeMedia(
  input: MediaInput | FramesInput,
  videoOptions?: VideoSamplingOptions,
  maxDimension: number = DEFAULT_MAX_IMAGE_DIMENSION,
  nativeVideo = false,
): Promise<NormalizedMedia> {
  if (isFramesInput(input)) {
    return normalizeFrames(input, maxDimension);
  }

  if (isVideoInput(input)) {
    if (nativeVideo) {
      return normalizeNativeVideo(input, videoOptions);
    }
    // Validate before touching the filesystem or ffmpeg so a bad option fails fast.
    resolveDedupeOptions(videoOptions?.dedupe);
    const { path, cleanup } = await resolveVideoToPath(input, { tempDir: videoOptions?.tempDir });
    try {
      const { frames: sampled, durationSeconds } = await extractFrames(
        path,
        videoOptions,
        maxDimension,
      );
      const { frames, dropped } = await dedupeFrames(sampled, videoOptions?.dedupe);
      // Debug output shows exactly the frames the model receives.
      await saveDebugFrames(frames);
      return { kind: "video", frames, durationSeconds, droppedUnchanged: dropped };
    } finally {
      try {
        await cleanup();
      } catch {
        // Best-effort cleanup; do not mask the original error path.
      }
    }
  }

  const image = await normalizeImage(input, maxDimension);
  return { kind: "image", image };
}
