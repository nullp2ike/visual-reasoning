import { describe, it, expect, vi, afterAll, afterEach, beforeAll } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import sharp from "sharp";
import { normalizeImage, normalizeImageWithSize } from "../../src/core/image.js";
import { VisualAIImageError } from "../../src/errors.js";

const FIXTURES_DIR = join(import.meta.dirname, "../fixtures");

describe("normalizeImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("Buffer input", () => {
    it("normalizes a PNG buffer", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.png"));
      const result = await normalizeImage(data);
      expect(result.mimeType).toBe("image/png");
      expect(result.data).toBeInstanceOf(Buffer);
      expect(result.base64).toBeTruthy();
    });

    it("normalizes a JPEG buffer", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.jpg"));
      const result = await normalizeImage(data);
      expect(result.mimeType).toBe("image/jpeg");
    });

    it("normalizes a WebP buffer", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.webp"));
      const result = await normalizeImage(data);
      expect(result.mimeType).toBe("image/webp");
    });

    it("normalizes a GIF buffer", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.gif"));
      const result = await normalizeImage(data);
      expect(result.mimeType).toBe("image/gif");
    });

    it("throws on corrupt data", async () => {
      const data = await readFile(join(FIXTURES_DIR, "corrupt.png"));
      await expect(normalizeImage(data)).rejects.toThrow(VisualAIImageError);
    });
  });

  describe("Uint8Array input", () => {
    it("normalizes a Uint8Array", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.png"));
      const uint8 = new Uint8Array(data);
      const result = await normalizeImage(uint8);
      expect(result.mimeType).toBe("image/png");
      expect(result.data).toBeInstanceOf(Buffer);
    });
  });

  describe("file path input", () => {
    it("loads from an absolute file path", async () => {
      const path = join(FIXTURES_DIR, "small.png");
      const result = await normalizeImage(path);
      expect(result.mimeType).toBe("image/png");
      expect(result.base64).toBeTruthy();
    });

    it("detects the mime type of a JPEG file", async () => {
      const result = await normalizeImage(join(FIXTURES_DIR, "small.jpg"));
      expect(result.mimeType).toBe("image/jpeg");
    });

    it("throws on nonexistent file", async () => {
      await expect(normalizeImage(join(FIXTURES_DIR, "nonexistent.png"))).rejects.toThrow(
        VisualAIImageError,
      );
    });

    it("loads from a ./ relative file path", async () => {
      const result = await normalizeImage("./tests/fixtures/small.png");
      expect(result.mimeType).toBe("image/png");
    });

    it("loads from a ../ relative file path", async () => {
      // Step out of the checkout and back in by its own folder name, whatever that is
      // (worktrees are not named visual-reasoning).
      const repoDir = basename(process.cwd());
      const result = await normalizeImage(`../${repoDir}/tests/fixtures/small.png`);
      expect(result.mimeType).toBe("image/png");
    });
  });

  describe("URL input", () => {
    it("fetches and normalizes an image from a URL", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.png"));
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(data, {
          status: 200,
          headers: { "content-type": "image/png; charset=utf-8" },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const result = await normalizeImage("https://example.com/image.png");

      expect(result.mimeType).toBe("image/png");
      expect(result.data).toEqual(data);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://example.com/image.png",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    it("wraps fetch errors as VisualAIImageError", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("The operation timed out")));

      await expect(normalizeImage("https://example.com/slow.png")).rejects.toThrow(
        "Failed to fetch image from URL: https://example.com/slow.png — The operation timed out",
      );
    });

    it("throws on non-200 responses", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(new Response("missing", { status: 404, statusText: "Not Found" })),
      );

      await expect(normalizeImage("https://example.com/missing.png")).rejects.toThrow(
        "Failed to fetch image from URL: https://example.com/missing.png — HTTP 404",
      );
    });

    it("falls back to magic-byte detection when content-type is unsupported", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.png"));
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(data, {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          }),
        ),
      );

      const result = await normalizeImage("https://example.com/fallback");
      expect(result.mimeType).toBe("image/png");
    });
  });

  describe("base64 input", () => {
    it("decodes raw base64", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.png"));
      const base64 = data.toString("base64");
      const result = await normalizeImage(base64);
      expect(result.mimeType).toBe("image/png");
    });

    it("decodes raw base64 PNG containing / characters", async () => {
      // Real screenshots from browser.takeScreenshot() are large and contain /
      const data = await readFile(join(FIXTURES_DIR, "oversized.png"));
      const base64 = data.toString("base64");
      expect(base64).toContain("/"); // Confirms the base64 has / chars
      const result = await normalizeImage(base64);
      expect(result.mimeType).toBe("image/png");
      expect(result.data).toBeInstanceOf(Buffer);
    });

    it("decodes raw base64 JPEG (starts with /9j/)", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.jpg"));
      const base64 = data.toString("base64");
      expect(base64.startsWith("/9j/")).toBe(true);
      const result = await normalizeImage(base64);
      expect(result.mimeType).toBe("image/jpeg");
    });

    it("decodes raw base64 WebP", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.webp"));
      const base64 = data.toString("base64");
      const result = await normalizeImage(base64);
      expect(result.mimeType).toBe("image/webp");
    });

    it("decodes raw base64 GIF", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.gif"));
      const base64 = data.toString("base64");
      const result = await normalizeImage(base64);
      expect(result.mimeType).toBe("image/gif");
    });

    it("decodes data URL", async () => {
      const data = await readFile(join(FIXTURES_DIR, "small.png"));
      const dataUrl = `data:image/png;base64,${data.toString("base64")}`;
      const result = await normalizeImage(dataUrl);
      expect(result.mimeType).toBe("image/png");
    });

    it("throws on invalid base64", async () => {
      await expect(normalizeImage("data:image/png;base64,!!!invalid")).rejects.toThrow(
        VisualAIImageError,
      );
    });

    it("throws when base64 decodes to an empty image", async () => {
      await expect(normalizeImage("data:image/png;base64,A")).rejects.toThrow(
        "Empty image data after base64 decode",
      );
    });
  });

  describe("content that does not match its label", () => {
    let dir: string;
    let avif: Buffer;
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="9" height="9"/></svg>',
    );

    beforeAll(async () => {
      dir = await mkdtemp(join(tmpdir(), "image-label-"));
      avif = await sharp({ create: { width: 20, height: 20, channels: 3, background: "red" } })
        .avif({ effort: 0 })
        .toBuffer();
    });

    afterAll(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    const inputsLabelledJpeg: [string, (data: Buffer) => Promise<string>][] = [
      [
        "file path",
        async (data) => {
          const path = join(dir, "labelled.jpg");
          await writeFile(path, data);
          return path;
        },
      ],
      [
        "URL",
        (data) => {
          const response = new Response(new Uint8Array(data), {
            headers: { "content-type": "image/jpeg" },
          });
          vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
          return Promise.resolve("https://example.com/labelled.jpg");
        },
      ],
      ["data URL", (data) => Promise.resolve(`data:image/jpeg;base64,${data.toString("base64")}`)],
    ];

    describe.each(inputsLabelledJpeg)("%s", (_name, toInput) => {
      it("rejects an AVIF labelled as JPEG before decoding it", async () => {
        await expect(normalizeImageWithSize(await toInput(avif))).rejects.toThrow(
          "Unable to detect image format from file content",
        );
      });

      it("rejects an SVG labelled as JPEG before decoding it", async () => {
        await expect(normalizeImageWithSize(await toInput(svg))).rejects.toThrow(
          "Unable to detect image format from file content",
        );
      });

      it("reports the real type of a PNG labelled as JPEG", async () => {
        const png = await readFile(join(FIXTURES_DIR, "small.png"));
        const result = await normalizeImage(await toInput(png));
        expect(result.mimeType).toBe("image/png");
        expect(result.data).toEqual(png);
      });
    });
  });

  describe("invalid input", () => {
    it("rejects unrecognized strings", async () => {
      await expect(normalizeImage("definitely-not-an-image")).rejects.toThrow(
        'Unrecognized image input: "definitely-not-an-image"',
      );
    });

    it("rejects unsupported runtime input types", async () => {
      const invalidInput = 123 as unknown as Parameters<typeof normalizeImage>[0];
      await expect(normalizeImage(invalidInput)).rejects.toThrow(
        "Invalid image input: expected Buffer, Uint8Array, file path, URL, or base64 string",
      );
    });
  });

  describe("auto-resize", () => {
    it("resizes oversized images", async () => {
      const path = join(FIXTURES_DIR, "oversized.png");
      const result = await normalizeImage(path);
      const sharp = (await import("sharp")).default;
      const meta = await sharp(result.data).metadata();
      expect(meta.width).toBeLessThanOrEqual(1568);
      expect(meta.height).toBeLessThanOrEqual(1568);
    });

    it("does not resize small images", async () => {
      const path = join(FIXTURES_DIR, "small.png");
      const original = await readFile(path);
      const result = await normalizeImage(path);
      expect(result.data.length).toBe(original.length);
    });

    it("honors a custom maxDimension below the default", async () => {
      const path = join(FIXTURES_DIR, "oversized.png"); // 2000x2000
      const result = await normalizeImage(path, 512);
      const sharp = (await import("sharp")).default;
      const meta = await sharp(result.data).metadata();
      expect(meta.width).toBeLessThanOrEqual(512);
      expect(meta.height).toBeLessThanOrEqual(512);
    });

    it("honors a custom maxDimension above the default without upscaling", async () => {
      const path = join(FIXTURES_DIR, "oversized.png"); // 2000x2000
      const result = await normalizeImage(path, 3000);
      const sharp = (await import("sharp")).default;
      const meta = await sharp(result.data).metadata();
      // A cap above the source keeps full resolution (never enlarges past 2000)
      // — and notably larger than the 1568 default would have produced.
      expect(meta.width).toBe(2000);
      expect(meta.height).toBe(2000);
    });
  });
});

describe("normalizeImageWithSize", () => {
  it("reports equal sizes for an image that needs no resize", async () => {
    const result = await normalizeImageWithSize(join(FIXTURES_DIR, "small.png"));
    expect(result.originalSize).toEqual({ width: 10, height: 10 });
    expect(result.sentSize).toEqual({ width: 10, height: 10 });
    expect(result.image.mimeType).toBe("image/png");
  });

  it("reports both sizes for an image that is resized", async () => {
    const result = await normalizeImageWithSize(join(FIXTURES_DIR, "oversized.png"));
    expect(result.originalSize).toEqual({ width: 2000, height: 2000 });
    expect(result.sentSize).toEqual({ width: 1568, height: 1568 });
    const sharp = (await import("sharp")).default;
    const meta = await sharp(result.image.data).metadata();
    expect({ width: meta.width, height: meta.height }).toEqual(result.sentSize);
  });

  it("keeps the aspect ratio of a tall screenshot and honours maxDimension", async () => {
    const sharp = (await import("sharp")).default;
    const tall = await sharp({
      create: { width: 1080, height: 2400, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer();
    expect((await normalizeImageWithSize(tall)).sentSize).toEqual({ width: 706, height: 1568 });
    expect((await normalizeImageWithSize(tall, 800)).sentSize).toEqual({ width: 360, height: 800 });
  });

  it("reads the size of a JPEG and a GIF", async () => {
    for (const name of ["small.jpg", "small.gif"]) {
      const result = await normalizeImageWithSize(join(FIXTURES_DIR, name));
      expect(result.originalSize.width).toBeGreaterThan(0);
      expect(result.sentSize).toEqual(result.originalSize);
    }
  });

  it("fails with an image error for bytes that are not an image", async () => {
    await expect(normalizeImageWithSize(join(FIXTURES_DIR, "corrupt.png"))).rejects.toThrow(
      VisualAIImageError,
    );
  });
});
