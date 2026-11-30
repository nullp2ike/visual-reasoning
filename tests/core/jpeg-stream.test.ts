import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { splitJpegStream } from "../../src/core/jpeg-stream.js";
import { VisualAIVideoError } from "../../src/errors.js";

async function realJpeg(gray: number): Promise<Buffer> {
  return sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: gray, g: gray, b: gray } },
  })
    .jpeg({ quality: 80 })
    .toBuffer();
}

/**
 * A structurally valid marker sequence (not a decodable image), shaped to trip
 * a naive split on the FF D9 byte pair:
 * - an APP0 segment whose payload contains FF D9
 * - entropy-coded data with a stuffed FF 00 and a restart marker FF D0
 */
function trickyJpeg(fill: number): Buffer {
  // prettier-ignore
  return Buffer.from([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x06, 0xff, 0xd9, 0xff, 0xd9, // APP0, length 6, payload FF D9 FF D9
    0xff, 0xda, 0x00, 0x03, 0x01, // SOS, length 3
    fill, 0xff, 0x00, fill, 0xff, 0xd0, fill, // entropy data with FF 00 and RST0
    0xff, 0xd9, // EOI
  ]);
}

describe("splitJpegStream", () => {
  it("returns no frames for an empty stream", () => {
    expect(splitJpegStream(Buffer.alloc(0))).toEqual([]);
  });

  it("splits concatenated real JPEGs back into the original images", async () => {
    const images = await Promise.all([realJpeg(10), realJpeg(120), realJpeg(240)]);
    const frames = splitJpegStream(Buffer.concat(images));
    expect(frames).toHaveLength(3);
    frames.forEach((frame, i) => {
      expect(frame.equals(images[i]!)).toBe(true);
    });
  });

  it("is not fooled by FF D9 inside a segment, stuffed bytes, or restart markers", () => {
    const a = trickyJpeg(0x11);
    const b = trickyJpeg(0x22);
    const frames = splitJpegStream(Buffer.concat([a, b]));
    expect(frames).toHaveLength(2);
    expect(frames[0]!.equals(a)).toBe(true);
    expect(frames[1]!.equals(b)).toBe(true);
  });

  it("skips fill bytes and standalone markers between segments", () => {
    // prettier-ignore
    const image = Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xff, 0xff, 0xe0, 0x00, 0x03, 0x00, // fill bytes, then APP0 with length 3
      0xff, 0xd0, // standalone RST0 between segments
      0xff, 0xd9, // EOI
    ]);
    const frames = splitJpegStream(Buffer.concat([image, image]));
    expect(frames).toHaveLength(2);
    expect(frames[0]!.equals(image)).toBe(true);
  });

  it("throws VisualAIVideoError on a non-marker byte where a marker should be", () => {
    expect(() => splitJpegStream(Buffer.from([0xff, 0xd8, 0x12, 0x34, 0xff, 0xd9]))).toThrow(
      /invalid JPEG structure/,
    );
  });

  it.each([
    ["fill bytes", [0xff, 0xd8, 0xff, 0xff]],
    ["a segment length", [0xff, 0xd8, 0xff, 0xe0, 0x00]],
    ["a segment body", [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x09, 0x00]],
    ["entropy-coded data", [0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22]],
  ])("throws VisualAIVideoError when the stream ends inside %s", (_where, bytes) => {
    expect(() => splitJpegStream(Buffer.from(bytes))).toThrow(/truncated/);
  });

  it("throws VisualAIVideoError when the last image is truncated", async () => {
    const image = await realJpeg(50);
    const stream = Buffer.concat([image, image.subarray(0, image.length - 10)]);
    expect(() => splitJpegStream(stream)).toThrow(VisualAIVideoError);
  });

  it("throws VisualAIVideoError when the stream does not start with a JPEG", () => {
    expect(() => splitJpegStream(Buffer.from("not a jpeg"))).toThrow(VisualAIVideoError);
  });
});
