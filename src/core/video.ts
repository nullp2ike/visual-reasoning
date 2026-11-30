import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { Writable } from "node:stream";
import { VisualAIVideoError } from "../errors.js";
import type { Frame, SupportedVideoMimeType, VideoSamplingOptions } from "../types.js";
import { decodeBase64, isDataUrl, isFilePath, parseDataUrl } from "./input-detect.js";
import { splitJpegStream } from "./jpeg-stream.js";

const FRAME_MAX_DIMENSION = 1568;
/** Default frame-sampling rate, shared by video sampling and pre-sampled frame inputs. */
export const DEFAULT_FPS = 1;
const DEFAULT_MAX_FRAMES = 10;
const DEFAULT_MAX_DURATION_SECONDS = 10;
/** Hard upper bound on caller-supplied frame counts to keep memory bounded. */
export const MAX_FRAMES_HARD_CAP = 60;
const FFPROBE_TIMEOUT_MS = 15_000;
const FFMPEG_RUN_TIMEOUT_MS = 60_000;
/** Folder for the temporary copy of an in-memory video; overridden by `video.tempDir`. */
export const TEMP_DIR_ENV = "VISUAL_AI_TEMP_DIR";

/** Where an in-memory video input is staged before ffmpeg reads it. */
export interface VideoStagingOptions {
  /** Takes precedence over `VISUAL_AI_TEMP_DIR`; both fall back to `os.tmpdir()`. */
  readonly tempDir?: string;
}

const VIDEO_EXTENSIONS: Record<string, SupportedVideoMimeType> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".qt": "video/quicktime",
  ".mkv": "video/x-matroska",
};

const VIDEO_MIME_TYPES: ReadonlySet<SupportedVideoMimeType> = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
]);

export function isSupportedVideoMimeType(value: string): value is SupportedVideoMimeType {
  return VIDEO_MIME_TYPES.has(value as SupportedVideoMimeType);
}

export function getVideoMimeFromExtension(filePath: string): SupportedVideoMimeType | undefined {
  const ext = extname(filePath).toLowerCase();
  return VIDEO_EXTENSIONS[ext];
}

/**
 * Detects supported video MIME types from the leading bytes of a buffer.
 * Returns `null` if no signature matches.
 */
export function detectVideoMimeType(data: Buffer): SupportedVideoMimeType | null {
  if (data.length < 12) return null;

  // ISO BMFF: bytes 4..7 == "ftyp"
  if (data[4] === 0x66 && data[5] === 0x74 && data[6] === 0x79 && data[7] === 0x70) {
    // Brand "qt  " distinguishes QuickTime from MP4 family.
    if (data[8] === 0x71 && data[9] === 0x74 && data[10] === 0x20 && data[11] === 0x20) {
      return "video/quicktime";
    }
    return "video/mp4";
  }

  // EBML header (Matroska / WebM): 0x1A 0x45 0xDF 0xA3
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) {
    return "video/webm";
  }

  return null;
}

/**
 * Resolves a video `MediaInput` to an on-disk path that ffmpeg can read.
 * Accepts file paths, data URLs, base64 strings, Buffer, and Uint8Array.
 * URLs are not supported for video inputs — fetch the bytes yourself first.
 *
 * A file path is returned as is. Any other input is written to a temporary
 * file, because MP4 files often keep their index at the end and ffmpeg can
 * only reach it by seeking, which a pipe does not allow. The folder is
 * `staging.tempDir`, else `VISUAL_AI_TEMP_DIR`, else `os.tmpdir()`.
 */
export async function resolveVideoToPath(
  input: Buffer | Uint8Array | string,
  staging: VideoStagingOptions = {},
): Promise<{ path: string; mimeType: SupportedVideoMimeType; cleanup: () => Promise<void> }> {
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) {
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    const mimeType = detectVideoMimeType(buf);
    if (!mimeType) {
      throw new VisualAIVideoError("Unable to detect video format from buffer contents");
    }
    return writeBufferToTemp(buf, mimeType, staging);
  }

  if (typeof input !== "string") {
    throw new VisualAIVideoError(
      "Invalid video input: expected Buffer, Uint8Array, file path, data URL, or base64 string",
    );
  }

  if (isDataUrl(input)) {
    const parsed = parseDataUrl(input);
    if (!parsed) {
      throw new VisualAIVideoError("Invalid data URL format");
    }
    if (!isSupportedVideoMimeType(parsed.mimeType)) {
      throw new VisualAIVideoError(`Unsupported video format: ${parsed.mimeType}`);
    }
    let buf: Buffer;
    try {
      buf = decodeBase64(parsed.base64Payload);
    } catch {
      throw new VisualAIVideoError("Invalid base64 payload in data URL");
    }
    return writeBufferToTemp(buf, parsed.mimeType, staging);
  }

  if (isFilePath(input)) {
    const mimeType = getVideoMimeFromExtension(input);
    if (!mimeType) {
      throw new VisualAIVideoError(
        `Unsupported video file extension: ${input}. Supported: .mp4, .webm, .mov, .mkv`,
      );
    }
    return { path: input, mimeType, cleanup: async () => {} };
  }

  // Treat as raw base64 of a video.
  let buf: Buffer;
  try {
    buf = decodeBase64(input);
  } catch {
    throw new VisualAIVideoError(
      `Unrecognized video input: "${input.slice(0, 80)}". ` +
        `Expected a file path, data URL, or base64-encoded video string.`,
    );
  }
  const mimeType = detectVideoMimeType(buf);
  if (!mimeType) {
    throw new VisualAIVideoError(
      `Unrecognized video input: "${input.slice(0, 80)}". ` +
        `Expected a file path, data URL, or base64-encoded video string.`,
    );
  }
  return writeBufferToTemp(buf, mimeType, staging);
}

/** Resolves the staging folder and validates an explicitly configured one. */
function resolveTempDir(staging: VideoStagingOptions): { dir: string; configured: boolean } {
  if (staging.tempDir !== undefined) {
    if (typeof staging.tempDir !== "string" || staging.tempDir.trim() === "") {
      throw new VisualAIVideoError("Invalid video.tempDir: expected a non-empty folder path.");
    }
    return { dir: staging.tempDir, configured: true };
  }
  const fromEnv = process.env[TEMP_DIR_ENV]?.trim();
  if (fromEnv) return { dir: fromEnv, configured: true };
  return { dir: tmpdir(), configured: false };
}

async function writeBufferToTemp(
  data: Buffer,
  mimeType: SupportedVideoMimeType,
  staging: VideoStagingOptions,
): Promise<{ path: string; mimeType: SupportedVideoMimeType; cleanup: () => Promise<void> }> {
  const { dir: baseDir, configured } = resolveTempDir(staging);
  let dir: string | undefined;
  try {
    // A folder the caller chose may not exist yet; the OS temp folder always should.
    if (configured) await mkdir(baseDir, { recursive: true });
    dir = await mkdtemp(join(baseDir, "visual-ai-video-"));
    const path = join(dir, `input${extensionFor(mimeType)}`);
    await writeFile(path, data);
    const stagedDir = dir;
    return {
      path,
      mimeType,
      cleanup: async () => {
        try {
          await rm(stagedDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup; never mask the caller's flow.
        }
      },
    };
  } catch (err) {
    if (dir !== undefined) {
      try {
        await rm(dir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup of the partially-staged dir.
      }
    }
    throw new VisualAIVideoError(
      `Could not write a temporary copy of the video to "${baseDir}": ` +
        `${err instanceof Error ? err.message : String(err)}. ` +
        `Set video.tempDir or ${TEMP_DIR_ENV} to a writable folder, or pass the video as a file path, ` +
        `which needs no temporary copy.`,
    );
  }
}

function extensionFor(mimeType: SupportedVideoMimeType): string {
  switch (mimeType) {
    case "video/mp4":
      return ".mp4";
    case "video/webm":
      return ".webm";
    case "video/quicktime":
      return ".mov";
    case "video/x-matroska":
      return ".mkv";
  }
}

// --- ffmpeg integration ---

interface FfprobeData {
  format?: { duration?: number | string };
}

interface FfmpegCommand {
  outputOptions(options: string[]): FfmpegCommand;
  output(target: string | Writable): FfmpegCommand;
  on(event: "end", listener: () => void): FfmpegCommand;
  on(event: "error", listener: (err: Error) => void): FfmpegCommand;
  run(): void;
  kill(signal?: string): void;
}

interface FfmpegFactory {
  (input: string): FfmpegCommand;
  setFfmpegPath(path: string): void;
  setFfprobePath(path: string): void;
  ffprobe(path: string, callback: (err: Error | null, data: FfprobeData) => void): void;
}

let cachedFactoryPromise: Promise<FfmpegFactory> | undefined;

async function loadFfmpegFactory(): Promise<FfmpegFactory> {
  if (cachedFactoryPromise) return cachedFactoryPromise;

  cachedFactoryPromise = (async (): Promise<FfmpegFactory> => {
    let ffmpegModule: unknown;
    try {
      ffmpegModule = await import("fluent-ffmpeg");
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND") {
        throw new VisualAIVideoError(
          "Could not load fluent-ffmpeg. It ships as a dependency of visual-ai-assertions, " +
            "so this usually means the install was pruned or the platform-specific binary is unavailable. " +
            "Reinstall the package or run: pnpm add fluent-ffmpeg @ffmpeg-installer/ffmpeg @ffprobe-installer/ffprobe",
        );
      }
      throw new VisualAIVideoError(
        `Failed to load fluent-ffmpeg: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const factory = ((ffmpegModule as { default?: unknown }).default ??
      ffmpegModule) as FfmpegFactory;

    try {
      const installer = (await import("@ffmpeg-installer/ffmpeg")) as unknown;
      const path = (
        (installer as { default?: { path?: string } }).default ?? (installer as { path?: string })
      ).path;
      if (path) factory.setFfmpegPath(path);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code !== "ERR_MODULE_NOT_FOUND" && code !== "MODULE_NOT_FOUND") {
        process.stderr.write(
          `[visual-ai-assertions] warning: @ffmpeg-installer/ffmpeg failed to load: ${err instanceof Error ? err.message : String(err)}\n`,
        );
      }
    }

    try {
      const installer = (await import("@ffprobe-installer/ffprobe")) as unknown;
      const path = (
        (installer as { default?: { path?: string } }).default ?? (installer as { path?: string })
      ).path;
      if (path) factory.setFfprobePath(path);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code !== "ERR_MODULE_NOT_FOUND" && code !== "MODULE_NOT_FOUND") {
        process.stderr.write(
          `[visual-ai-assertions] warning: @ffprobe-installer/ffprobe failed to load: ${err instanceof Error ? err.message : String(err)}\n`,
        );
      }
    }

    return factory;
  })();

  try {
    return await cachedFactoryPromise;
  } catch (err) {
    cachedFactoryPromise = undefined;
    throw err;
  }
}

/**
 * Probes a video file's duration in seconds. Throws `VisualAIVideoError` if
 * ffprobe is unavailable, the output is unparseable, or the call exceeds the
 * 15-second wall-clock timeout.
 */
export async function probeDurationSeconds(videoPath: string): Promise<number> {
  const ffmpeg = await loadFfmpegFactory();
  return new Promise<number>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      finish(() => {
        reject(
          new VisualAIVideoError(
            `ffprobe timed out after ${FFPROBE_TIMEOUT_MS}ms while probing ${videoPath}`,
          ),
        );
      });
    }, FFPROBE_TIMEOUT_MS);
    ffmpeg.ffprobe(videoPath, (err, data) => {
      if (err) {
        finish(() => {
          reject(
            new VisualAIVideoError(
              `Failed to probe video metadata: ${err.message}. ` +
                `Ensure ffprobe is installed (e.g. via @ffprobe-installer/ffprobe).`,
            ),
          );
        });
        return;
      }
      const raw = data.format?.duration;
      const duration = typeof raw === "string" ? Number(raw) : raw;
      if (!duration || !Number.isFinite(duration) || duration <= 0) {
        finish(() => {
          reject(new VisualAIVideoError("Video duration could not be determined"));
        });
        return;
      }
      finish(() => {
        resolve(duration);
      });
    });
  });
}

/**
 * Samples frames from a video and returns them as `Frame` objects ready to
 * pass into a provider driver. Frames are extracted as JPEG, downscaled so
 * the longer edge fits within `FRAME_MAX_DIMENSION`, and time-stamped at
 * the centre of each sample window.
 */
export interface ResolvedVideoSamplingOptions {
  readonly fps: number;
  readonly maxFrames: number;
  readonly maxDurationSeconds: number;
}

/**
 * Applies defaults to the numeric sampling options and validates them, throwing
 * `VisualAIVideoError` for anything out of range. Shared by frame extraction
 * and native delivery so both paths reject the same inputs before any I/O.
 */
export function resolveVideoSamplingOptions(
  options: VideoSamplingOptions = {},
): ResolvedVideoSamplingOptions {
  const fps = options.fps ?? DEFAULT_FPS;
  const maxFrames = options.maxFrames ?? DEFAULT_MAX_FRAMES;
  const maxDurationSeconds = options.maxDurationSeconds ?? DEFAULT_MAX_DURATION_SECONDS;

  if (!Number.isFinite(fps) || fps <= 0) {
    throw new VisualAIVideoError(`Invalid fps: ${fps}. Must be a finite number > 0.`);
  }
  if (!Number.isFinite(maxFrames) || maxFrames <= 0) {
    throw new VisualAIVideoError(`Invalid maxFrames: ${maxFrames}. Must be a finite number > 0.`);
  }
  if (maxFrames > MAX_FRAMES_HARD_CAP) {
    throw new VisualAIVideoError(
      `maxFrames ${maxFrames} exceeds the hard cap of ${MAX_FRAMES_HARD_CAP}. ` +
        `Lower maxFrames or open an issue if you need a larger limit.`,
    );
  }
  if (!Number.isFinite(maxDurationSeconds) || maxDurationSeconds <= 0) {
    throw new VisualAIVideoError(
      `Invalid maxDurationSeconds: ${maxDurationSeconds}. Must be a finite number > 0.`,
    );
  }
  return { fps, maxFrames, maxDurationSeconds };
}

/** Throws `VisualAIVideoError` when a probed duration exceeds the configured limit. */
export function assertDurationWithinLimit(
  durationSeconds: number,
  maxDurationSeconds: number,
): void {
  if (durationSeconds > maxDurationSeconds) {
    throw new VisualAIVideoError(
      `Video duration ${durationSeconds.toFixed(2)}s exceeds limit of ${maxDurationSeconds}s. ` +
        `Pass { maxDurationSeconds: N } to override, or trim the source video.`,
    );
  }
}

export async function extractFrames(
  videoPath: string,
  options: VideoSamplingOptions = {},
  maxDimension: number = FRAME_MAX_DIMENSION,
): Promise<{ frames: Frame[]; durationSeconds: number }> {
  const { fps, maxFrames, maxDurationSeconds } = resolveVideoSamplingOptions(options);

  const ffmpeg = await loadFfmpegFactory();
  const durationSeconds = await probeDurationSeconds(videoPath);
  assertDurationWithinLimit(durationSeconds, maxDurationSeconds);
  // Sampling at `fps` would yield ceil(duration × fps) frames. When that exceeds
  // maxFrames, lower the rate so the capped frames span the whole clip instead
  // of only its opening seconds.
  const sampleFps = durationSeconds > 0 ? Math.min(fps, maxFrames / durationSeconds) : fps;

  // Constrain the longer edge to maxDimension for both portrait and landscape inputs.
  const filter =
    `fps=${sampleFps},` +
    `scale='if(gt(iw,ih),min(${maxDimension},iw),-2)':` +
    `'if(gt(iw,ih),-2,min(${maxDimension},ih))':flags=area`;
  // Frames are streamed from ffmpeg's stdout as back-to-back JPEGs, so sampling
  // never needs a writable temporary folder.
  const stream = await runFfmpegToBuffer(ffmpeg, videoPath, [
    "-vf",
    filter,
    "-frames:v",
    String(maxFrames),
    "-f",
    "image2pipe",
    "-c:v",
    "mjpeg",
    "-q:v",
    "3",
  ]);
  const images = splitJpegStream(stream);

  if (images.length === 0) {
    throw new VisualAIVideoError(
      "No frames could be extracted from the video. The source may be corrupt or empty.",
    );
  }

  const frames = images.map((data, index): Frame => {
    const timestampSeconds = Math.min(durationSeconds, (index + 0.5) / sampleFps);
    let cachedBase64: string | undefined;
    return {
      data,
      mimeType: "image/jpeg",
      get base64(): string {
        if (cachedBase64 === undefined) {
          cachedBase64 = data.toString("base64");
        }
        return cachedBase64;
      },
      timestampSeconds,
      index,
    };
  });

  return { frames, durationSeconds };
}

/**
 * Runs ffmpeg with its output on stdout and resolves with every byte written.
 * Waits for both the process to exit successfully and the sink to finish, so
 * no trailing data is lost. The sink never emits "close": fluent-ffmpeg treats
 * a closed output stream as an error unless ffmpeg exits within 20 ms of it.
 */
async function runFfmpegToBuffer(
  ffmpeg: FfmpegFactory,
  videoPath: string,
  outputOptions: string[],
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const sink = new Writable({
    emitClose: false,
    write(chunk: Buffer, _encoding, callback): void {
      chunks.push(chunk);
      callback();
    },
  });
  const sinkFinished = new Promise<void>((resolve) => {
    sink.on("finish", () => {
      resolve();
    });
  });

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cmd = ffmpeg(videoPath);
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      try {
        cmd.kill("SIGKILL");
      } catch {
        // Killing may fail if the child already exited; that's fine.
      }
      finish(() => {
        reject(
          new VisualAIVideoError(
            `ffmpeg frame extraction timed out after ${FFMPEG_RUN_TIMEOUT_MS}ms`,
          ),
        );
      });
    }, FFMPEG_RUN_TIMEOUT_MS);
    cmd
      .outputOptions(outputOptions)
      .output(sink)
      .on("end", () => {
        // The process has exited; its stdout is ending, so the sink finishes shortly.
        sinkFinished.then(
          () => {
            finish(resolve);
          },
          () => undefined,
        );
      })
      .on("error", (err: Error) => {
        finish(() => {
          reject(new VisualAIVideoError(`ffmpeg frame extraction failed: ${err.message}`));
        });
      })
      .run();
  });

  return Buffer.concat(chunks);
}
