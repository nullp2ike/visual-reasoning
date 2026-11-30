import { VisualAIVideoError } from "../errors.js";

const MARKER_PREFIX = 0xff;
const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;

/** Markers that stand alone, with no length field: TEM and RST0–RST7. */
function isStandaloneMarker(marker: number): boolean {
  return marker === 0x01 || isRestartMarker(marker);
}

/** Reads a byte, or -1 past the end, so bounds checks need no assertions. */
function byteAt(stream: Buffer, index: number): number {
  return stream[index] ?? -1;
}

function isRestartMarker(marker: number): boolean {
  return marker >= 0xd0 && marker <= 0xd7;
}

function truncated(): VisualAIVideoError {
  return new VisualAIVideoError(
    "ffmpeg produced a truncated JPEG frame stream; the video may be corrupt.",
  );
}

/**
 * Splits a stream of back-to-back JPEG images (ffmpeg's `image2pipe` + `mjpeg`
 * output) into one buffer per image.
 *
 * Walks the marker structure instead of searching for the FF D9 end-of-image
 * bytes, which can also occur inside segment payloads such as quantization
 * tables. In entropy-coded data a literal FF is always followed by 00 (byte
 * stuffing) or a restart marker, so the scan only stops at a real marker.
 * Throws `VisualAIVideoError` if the stream does not start with an image or
 * its last image is cut off.
 */
export function splitJpegStream(stream: Buffer): Buffer[] {
  const images: Buffer[] = [];
  let start = 0;

  while (start < stream.length) {
    if (stream[start] !== MARKER_PREFIX || stream[start + 1] !== SOI) {
      throw new VisualAIVideoError(
        `ffmpeg frame stream is not a JPEG sequence (expected an image at byte ${start}).`,
      );
    }
    let pos = start + 2;

    for (;;) {
      if (pos + 1 >= stream.length) throw truncated();
      if (stream[pos] !== MARKER_PREFIX) {
        throw new VisualAIVideoError(
          `ffmpeg frame stream has invalid JPEG structure at byte ${pos}.`,
        );
      }
      // Any number of FF fill bytes may precede a marker.
      while (stream[pos + 1] === MARKER_PREFIX) {
        pos++;
        if (pos + 1 >= stream.length) throw truncated();
      }
      const marker = byteAt(stream, pos + 1);

      if (marker === EOI) {
        pos += 2;
        break;
      }
      if (isStandaloneMarker(marker)) {
        pos += 2;
        continue;
      }

      if (pos + 3 >= stream.length) throw truncated();
      const segmentEnd = pos + 2 + stream.readUInt16BE(pos + 2);
      if (segmentEnd > stream.length) throw truncated();
      pos = segmentEnd;

      if (marker === SOS) {
        // Skip entropy-coded data up to the next real marker.
        while (
          pos + 1 < stream.length &&
          !(
            byteAt(stream, pos) === MARKER_PREFIX &&
            byteAt(stream, pos + 1) !== 0x00 &&
            !isRestartMarker(byteAt(stream, pos + 1))
          )
        ) {
          pos++;
        }
        if (pos + 1 >= stream.length) throw truncated();
      }
    }

    images.push(stream.subarray(start, pos));
    start = pos;
  }

  return images;
}
