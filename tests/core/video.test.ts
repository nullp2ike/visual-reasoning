import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertDurationWithinLimit,
  detectVideoMimeType,
  extractFrames,
  getVideoMimeFromExtension,
  isSupportedVideoMimeType,
  probeDurationSeconds,
  resolveVideoSamplingOptions,
  resolveVideoToPath,
} from "../../src/core/video.js";
import { VisualAIVideoError } from "../../src/errors.js";

const FIXTURES_DIR = join(import.meta.dirname, "../fixtures");
const SMALL_MP4 = join(FIXTURES_DIR, "small.mp4");
const SMALL_WEBM = join(FIXTURES_DIR, "small.webm");
const OVERSIZED_MP4 = join(FIXTURES_DIR, "oversized.mp4");
/**
 * 10 s, 30 fps, 64×64 grey clip whose brightness encodes time: every pixel is
 * round(20 × t), so a decoded frame shows moment `mean luma / 20`. Generated with
 *   ffmpeg -f lavfi -i "nullsrc=s=64x64:r=30:d=10,format=gray,geq=lum='round(T*20)'" \
 *     -pix_fmt yuv420p -c:v libx264 -qp 0 time-encoded.mp4
 */
const TIME_ENCODED_MP4 = join(FIXTURES_DIR, "time-encoded.mp4");

async function shownSeconds(jpeg: Buffer): Promise<number> {
  const { channels } = await sharp(jpeg).greyscale().stats();
  return channels[0]!.mean / 20;
}

describe("detectVideoMimeType", () => {
  it("detects MP4 from ftyp signature", async () => {
    const buf = await readFile(SMALL_MP4);
    expect(detectVideoMimeType(buf)).toBe("video/mp4");
  });

  it("detects WebM from EBML signature", async () => {
    const buf = await readFile(SMALL_WEBM);
    expect(detectVideoMimeType(buf)).toBe("video/webm");
  });

  it("returns null for an image buffer", async () => {
    const buf = await readFile(join(FIXTURES_DIR, "small.png"));
    expect(detectVideoMimeType(buf)).toBeNull();
  });

  it("returns null for buffers shorter than 12 bytes", () => {
    expect(detectVideoMimeType(Buffer.from([0, 0, 0]))).toBeNull();
  });
});

describe("getVideoMimeFromExtension", () => {
  it.each([
    [".mp4", "video/mp4"],
    [".M4V", "video/mp4"],
    [".webm", "video/webm"],
    [".mov", "video/quicktime"],
    [".mkv", "video/x-matroska"],
  ])("maps %s to %s", (ext, expected) => {
    expect(getVideoMimeFromExtension(`clip${ext}`)).toBe(expected);
  });

  it("returns undefined for unsupported extensions", () => {
    expect(getVideoMimeFromExtension("clip.avi")).toBeUndefined();
    expect(getVideoMimeFromExtension("clip.png")).toBeUndefined();
  });
});

describe("isSupportedVideoMimeType", () => {
  it("recognises every supported MIME type", () => {
    expect(isSupportedVideoMimeType("video/mp4")).toBe(true);
    expect(isSupportedVideoMimeType("video/webm")).toBe(true);
    expect(isSupportedVideoMimeType("video/quicktime")).toBe(true);
    expect(isSupportedVideoMimeType("video/x-matroska")).toBe(true);
  });

  it("rejects unrelated MIME types", () => {
    expect(isSupportedVideoMimeType("video/avi")).toBe(false);
    expect(isSupportedVideoMimeType("image/png")).toBe(false);
  });
});

describe("resolveVideoToPath", () => {
  it("returns a file path unchanged for a known video extension", async () => {
    const result = await resolveVideoToPath(SMALL_MP4);
    try {
      expect(result.path).toBe(SMALL_MP4);
      expect(result.mimeType).toBe("video/mp4");
    } finally {
      await result.cleanup();
    }
  });

  it("rejects file paths with unsupported extensions", async () => {
    await expect(resolveVideoToPath("./clip.avi")).rejects.toThrow(VisualAIVideoError);
  });

  it("writes a Buffer to a temporary file when given raw bytes", async () => {
    const data = await readFile(SMALL_WEBM);
    const result = await resolveVideoToPath(data);
    try {
      expect(result.mimeType).toBe("video/webm");
      expect(result.path).not.toBe(SMALL_WEBM);
      const written = await readFile(result.path);
      expect(written.length).toBe(data.length);
    } finally {
      await result.cleanup();
    }
  });

  it("rejects buffers that don't match a known video signature", async () => {
    const data = await readFile(join(FIXTURES_DIR, "small.png"));
    await expect(resolveVideoToPath(data)).rejects.toThrow(VisualAIVideoError);
  });

  it("decodes a data URL", async () => {
    const data = await readFile(SMALL_MP4);
    const dataUrl = `data:video/mp4;base64,${data.toString("base64")}`;
    const result = await resolveVideoToPath(dataUrl);
    try {
      expect(result.mimeType).toBe("video/mp4");
    } finally {
      await result.cleanup();
    }
  });

  it("rejects data URLs with unsupported MIME types", async () => {
    await expect(resolveVideoToPath("data:video/avi;base64,AAAA")).rejects.toThrow(
      VisualAIVideoError,
    );
  });

  describe("temporary folder for in-memory video", () => {
    let scratch: string;
    const savedEnv = process.env.VISUAL_AI_TEMP_DIR;

    beforeEach(async () => {
      scratch = await mkdtemp(join(tmpdir(), "visual-ai-test-"));
      delete process.env.VISUAL_AI_TEMP_DIR;
    });

    afterEach(async () => {
      if (savedEnv === undefined) delete process.env.VISUAL_AI_TEMP_DIR;
      else process.env.VISUAL_AI_TEMP_DIR = savedEnv;
      await rm(scratch, { recursive: true, force: true });
    });

    it("stages the copy inside tempDir and removes it on cleanup", async () => {
      const data = await readFile(SMALL_WEBM);
      const result = await resolveVideoToPath(data, { tempDir: scratch });
      expect(result.path.startsWith(scratch)).toBe(true);
      expect((await readFile(result.path)).length).toBe(data.length);
      await result.cleanup();
      expect(await readdir(scratch)).toEqual([]);
    });

    it("uses VISUAL_AI_TEMP_DIR when no tempDir is passed", async () => {
      process.env.VISUAL_AI_TEMP_DIR = scratch;
      const result = await resolveVideoToPath(await readFile(SMALL_WEBM));
      try {
        expect(result.path.startsWith(scratch)).toBe(true);
      } finally {
        await result.cleanup();
      }
    });

    it("prefers tempDir over VISUAL_AI_TEMP_DIR", async () => {
      process.env.VISUAL_AI_TEMP_DIR = join(scratch, "from-env");
      const fromOption = join(scratch, "from-option");
      const result = await resolveVideoToPath(await readFile(SMALL_WEBM), {
        tempDir: fromOption,
      });
      try {
        expect(result.path.startsWith(fromOption)).toBe(true);
      } finally {
        await result.cleanup();
      }
    });

    it("creates a configured tempDir that does not exist yet", async () => {
      const nested = join(scratch, "a", "b");
      const result = await resolveVideoToPath(await readFile(SMALL_WEBM), { tempDir: nested });
      try {
        expect(result.path.startsWith(nested)).toBe(true);
      } finally {
        await result.cleanup();
      }
    });

    it("throws VisualAIVideoError naming the folder when it cannot be written", async () => {
      // A folder cannot be created under a regular file, on any platform.
      const file = join(scratch, "not-a-dir");
      await writeFile(file, "x");
      const blocked = join(file, "sub");
      const attempt = resolveVideoToPath(await readFile(SMALL_WEBM), { tempDir: blocked });
      await expect(attempt).rejects.toThrow(VisualAIVideoError);
      await expect(
        resolveVideoToPath(await readFile(SMALL_WEBM), { tempDir: blocked }),
      ).rejects.toThrow(/not-a-dir.*VISUAL_AI_TEMP_DIR/s);
    });

    it("rejects an empty tempDir", async () => {
      await expect(
        resolveVideoToPath(await readFile(SMALL_WEBM), { tempDir: "  " }),
      ).rejects.toThrow(VisualAIVideoError);
    });

    it("never touches a temporary folder for a file path input", async () => {
      const file = join(scratch, "not-a-dir");
      await writeFile(file, "x");
      const result = await resolveVideoToPath(SMALL_MP4, { tempDir: join(file, "sub") });
      expect(result.path).toBe(SMALL_MP4);
    });
  });
});

describe("probeDurationSeconds", () => {
  it("reports the duration of a 2 s video within tolerance", async () => {
    const duration = await probeDurationSeconds(SMALL_MP4);
    expect(duration).toBeGreaterThan(1.5);
    expect(duration).toBeLessThan(2.5);
  });

  it("throws VisualAIVideoError on a path that isn't a video", async () => {
    await expect(probeDurationSeconds(join(FIXTURES_DIR, "small.png"))).rejects.toThrow(
      VisualAIVideoError,
    );
  });
});

describe("extractFrames", () => {
  it("samples 2 frames at 1 fps from a 2 s clip with default options", async () => {
    const { frames, durationSeconds } = await extractFrames(SMALL_MP4);
    expect(durationSeconds).toBeGreaterThan(1.5);
    expect(durationSeconds).toBeLessThan(2.5);
    expect(frames).toHaveLength(2);
    expect(frames[0]?.mimeType).toBe("image/jpeg");
    expect(frames[0]?.index).toBe(0);
    expect(frames[1]?.index).toBe(1);
    // Centered timestamps: 0.5s and 1.5s
    expect(frames[0]!.timestampSeconds).toBeCloseTo(0.5, 5);
    expect(frames[1]!.timestampSeconds).toBeCloseTo(1.5, 5);
  });

  it("respects a maxFrames cap", async () => {
    const { frames } = await extractFrames(SMALL_MP4, { fps: 5, maxFrames: 1 });
    expect(frames).toHaveLength(1);
  });

  it("supports a higher fps", async () => {
    const { frames } = await extractFrames(SMALL_MP4, { fps: 2, maxFrames: 4 });
    expect(frames.length).toBeGreaterThanOrEqual(3);
    expect(frames.length).toBeLessThanOrEqual(4);
  });

  it("throws when the video exceeds the configured duration cap", async () => {
    await expect(extractFrames(OVERSIZED_MP4)).rejects.toThrow(/exceeds limit/);
  });

  it("allows raising the duration cap", async () => {
    const { frames, durationSeconds } = await extractFrames(OVERSIZED_MP4, {
      maxDurationSeconds: 30,
      maxFrames: 4,
      fps: 1,
    });
    expect(durationSeconds).toBeGreaterThan(10);
    expect(frames).toHaveLength(4);
  });

  it("spreads frames across the whole clip when fps × duration exceeds maxFrames", async () => {
    // 12 s at 1 fps would be 12 frames; maxFrames 4 lowers the rate to 1/3 fps
    // instead of keeping only the first 4 s.
    const { frames } = await extractFrames(OVERSIZED_MP4, {
      maxDurationSeconds: 30,
      maxFrames: 4,
      fps: 1,
    });
    expect(frames.map((f) => f.timestampSeconds)).toEqual([1.5, 4.5, 7.5, 10.5]);
  });

  it("covers the end of the clip when a high fps would overflow maxFrames", async () => {
    // 2 s at 3 fps would be 6 frames; with maxFrames 3 they must reach past 1.5 s.
    const { frames } = await extractFrames(SMALL_MP4, { fps: 3, maxFrames: 3 });
    expect(frames).toHaveLength(3);
    expect(frames[2]!.timestampSeconds).toBeGreaterThan(1.5);
  });

  describe("on a clip whose frames encode their own time", () => {
    it.each([
      { fps: 1, maxFrames: 10, expected: [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5] },
      // 10 s at 3 fps would be 30 frames: spread to 1 fps rather than stop at 3.3 s.
      { fps: 3, maxFrames: 10, expected: [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5] },
      { fps: 1, maxFrames: 4, expected: [1.25, 3.75, 6.25, 8.75] },
    ])(
      "labels each frame with the moment it shows (fps $fps, maxFrames $maxFrames)",
      async ({ fps, maxFrames, expected }) => {
        const { frames } = await extractFrames(TIME_ENCODED_MP4, { fps, maxFrames });
        expect(frames.map((f) => f.timestampSeconds)).toEqual(expected);
        for (const frame of frames) {
          // One source frame at 30 fps is 0.033 s; allow two plus JPEG rounding.
          expect(Math.abs((await shownSeconds(frame.data)) - frame.timestampSeconds)).toBeLessThan(
            0.1,
          );
        }
      },
    );
  });

  describe("without a writable temporary folder", () => {
    const savedTmp = process.env.TMPDIR;
    let scratch: string;

    beforeEach(async () => {
      scratch = await mkdtemp(join(tmpdir(), "visual-ai-test-"));
      // The OS temp folder resolves under a regular file, so nothing can be created in it.
      await writeFile(join(scratch, "not-a-dir"), "x");
      process.env.TMPDIR = join(scratch, "not-a-dir", "tmp");
    });

    afterEach(async () => {
      if (savedTmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = savedTmp;
      await rm(scratch, { recursive: true, force: true });
    });

    it("samples a file path input without writing anything to disk", async () => {
      expect(tmpdir()).toBe(join(scratch, "not-a-dir", "tmp"));
      const { frames } = await extractFrames(TIME_ENCODED_MP4, { fps: 1, maxFrames: 10 });
      expect(frames).toHaveLength(10);
      expect(frames.map((f) => f.timestampSeconds)).toEqual([
        0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5,
      ]);
    });
  });

  it("keeps the requested fps when the clip fits within maxFrames", async () => {
    const { frames } = await extractFrames(SMALL_MP4, { fps: 3, maxFrames: 6 });
    expect(frames).toHaveLength(6);
    expect(frames[1]!.timestampSeconds - frames[0]!.timestampSeconds).toBeCloseTo(1 / 3, 5);
  });

  it("rejects non-positive option values", async () => {
    await expect(extractFrames(SMALL_MP4, { fps: 0 })).rejects.toThrow(VisualAIVideoError);
    await expect(extractFrames(SMALL_MP4, { maxFrames: 0 })).rejects.toThrow(VisualAIVideoError);
    await expect(extractFrames(SMALL_MP4, { maxDurationSeconds: -1 })).rejects.toThrow(
      VisualAIVideoError,
    );
  });

  it("rejects NaN and Infinity option values", async () => {
    await expect(extractFrames(SMALL_MP4, { fps: NaN })).rejects.toThrow(VisualAIVideoError);
    await expect(extractFrames(SMALL_MP4, { fps: Infinity })).rejects.toThrow(VisualAIVideoError);
    await expect(extractFrames(SMALL_MP4, { maxFrames: NaN })).rejects.toThrow(VisualAIVideoError);
    await expect(extractFrames(SMALL_MP4, { maxDurationSeconds: NaN })).rejects.toThrow(
      VisualAIVideoError,
    );
  });

  it("rejects maxFrames above the hard cap of 60", async () => {
    await expect(extractFrames(SMALL_MP4, { maxFrames: 61 })).rejects.toThrow(
      /exceeds the hard cap/,
    );
  });

  describe("when ffprobe cannot determine duration", () => {
    let stubPath: string;

    beforeEach(async () => {
      stubPath = join(tmpdir(), `visual-ai-empty-${Date.now()}.mp4`);
      await writeFile(stubPath, Buffer.from([0, 0, 0, 0]));
    });

    afterEach(async () => {
      await rm(stubPath, { force: true });
    });

    it("throws VisualAIVideoError", async () => {
      await expect(extractFrames(stubPath)).rejects.toThrow(VisualAIVideoError);
    });
  });
});

describe("resolveVideoSamplingOptions", () => {
  it("applies the documented defaults", () => {
    expect(resolveVideoSamplingOptions()).toEqual({
      fps: 1,
      maxFrames: 10,
      maxDurationSeconds: 10,
    });
    expect(resolveVideoSamplingOptions({ mode: "native", dedupe: false })).toEqual({
      fps: 1,
      maxFrames: 10,
      maxDurationSeconds: 10,
    });
  });

  it("keeps explicit values and rejects invalid ones", () => {
    expect(resolveVideoSamplingOptions({ fps: 2, maxFrames: 20, maxDurationSeconds: 30 })).toEqual({
      fps: 2,
      maxFrames: 20,
      maxDurationSeconds: 30,
    });
    expect(() => resolveVideoSamplingOptions({ fps: Number.NaN })).toThrow(/Invalid fps/);
    expect(() => resolveVideoSamplingOptions({ maxFrames: 0 })).toThrow(/Invalid maxFrames/);
    expect(() => resolveVideoSamplingOptions({ maxFrames: 61 })).toThrow(/hard cap of 60/);
    expect(() => resolveVideoSamplingOptions({ maxDurationSeconds: -5 })).toThrow(
      /Invalid maxDurationSeconds/,
    );
  });
});

describe("assertDurationWithinLimit", () => {
  it("passes at or under the limit and throws VisualAIVideoError above it", () => {
    expect(() => {
      assertDurationWithinLimit(10, 10);
    }).not.toThrow();
    expect(() => {
      assertDurationWithinLimit(10.01, 10);
    }).toThrow(VisualAIVideoError);
    expect(() => {
      assertDurationWithinLimit(12, 10);
    }).toThrow(/12\.00s exceeds limit of 10s/);
  });
});
