import type { Cell, ImageSize } from "./ground-truth.js";
import type { Box, Kind } from "./types.js";

/** A distinct box on one image, numbered so the legend can refer to it. */
export interface Region {
  number: number;
  box: Box;
}

/** One target's line in the legend: which numbered regions match it, in candidate order. */
export interface LegendEntry {
  id: string;
  kind: Kind;
  description: string;
  /** Empty where the element is absent from the image. */
  regions: { number: number; primary: boolean }[];
  note: string | null;
}

export interface Overlay {
  regions: Region[];
  entries: LegendEntry[];
}

/** Width of the legend panel drawn to the right of the screenshot. */
export const LEGEND_WIDTH = 1240;

const COLOUR = "#e6007a";
/** Boxes whose tops are within this many pixels are numbered as one row, left to right. */
const ROW_TOLERANCE = 24;
const BADGE_HEIGHT = 34;
const TITLE_HEIGHT = 110;
const ENTRY_HEIGHT = 66;
const NOTE_HEIGHT = 28;
const FONT = "Helvetica, Arial, sans-serif";

function key(box: Box): string {
  return `${box.x},${box.y},${box.width},${box.height}`;
}

function strip(box: Box): Box {
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

/**
 * Top-to-bottom, then left-to-right. Elements of one visual row rarely share an
 * exact top edge (a taller icon starts a few pixels higher), so tops within
 * `ROW_TOLERANCE` of the row's first box count as the same row.
 */
function readingOrder(boxes: readonly Box[]): Box[] {
  const rows: Box[][] = [];
  for (const b of [...boxes].sort((a, c) => a.y - c.y || a.x - c.x)) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && b.y - first.y <= ROW_TOLERANCE) row.push(b);
    else rows.push([b]);
  }
  return rows.flatMap((row) => row.sort((a, c) => a.x - c.x));
}

/**
 * Number the distinct boxes of one image's cells in reading order, and say
 * which numbers each target matches. Several targets often share a box (a tab
 * named by its label, its icon and its purpose), so it is drawn once.
 */
export function buildOverlay(cells: readonly Cell[]): Overlay {
  const distinct = new Map<string, Box>();
  for (const cell of cells) {
    for (const b of cell.boxes) distinct.set(key(b), strip(b));
  }
  const ordered = readingOrder([...distinct.values()]);
  const numbers = new Map(ordered.map((b, i) => [key(b), i + 1]));
  return {
    regions: ordered.map((b, i) => ({ number: i + 1, box: b })),
    entries: cells.map((cell) => ({
      id: cell.target.id,
      kind: cell.target.kind,
      description: cell.target.description,
      regions: cell.boxes.map((b) => ({
        number: numbers.get(key(b)) ?? 0,
        primary: b.primary === true,
      })),
      note: cell.note,
    })),
  };
}

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A transparent SVG the size of the screenshot, outlining and numbering each region. */
export function regionsSvg(image: ImageSize, regions: readonly Region[]): string {
  const parts = regions.map(({ number, box }) => {
    const label = String(number);
    const badgeWidth = 18 + 17 * label.length;
    // Above the box where there is room, so the number never hides the element.
    const badgeY = box.y >= BADGE_HEIGHT ? box.y - BADGE_HEIGHT : box.y;
    const badgeX = Math.min(box.x, image.width - badgeWidth);
    return (
      `<rect class="region" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" ` +
      `fill="${COLOUR}" fill-opacity="0.08" stroke="${COLOUR}" stroke-width="4"/>` +
      `<rect class="badge" x="${badgeX}" y="${badgeY}" width="${badgeWidth}" height="${BADGE_HEIGHT}" fill="${COLOUR}"/>` +
      `<text x="${badgeX + badgeWidth / 2}" y="${badgeY + 26}" text-anchor="middle" ` +
      `font-family="${FONT}" font-size="26" font-weight="700" fill="#fff">${label}</text>`
    );
  });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${image.width}" height="${image.height}">` +
    parts.join("") +
    `</svg>`
  );
}

/** Height the legend needs for these entries. */
export function legendHeight(entries: readonly LegendEntry[]): number {
  const notes = entries.filter((e) => e.note !== null).length;
  return TITLE_HEIGHT + entries.length * ENTRY_HEIGHT + notes * NOTE_HEIGHT + 20;
}

/** The legend panel: one block per target, naming the numbered regions that match it. */
export function legendSvg(title: string, entries: readonly LegendEntry[]): string {
  const height = legendHeight(entries);
  const lines: string[] = [
    `<text x="30" y="50" font-family="${FONT}" font-size="32" font-weight="700" fill="#111">${escapeXml(title)}</text>`,
    `<text x="30" y="86" font-family="${FONT}" font-size="22" fill="#555">` +
      `[regions in candidate order, * = the first candidate must land here] id · kind</text>`,
  ];
  let y = TITLE_HEIGHT;
  for (const entry of entries) {
    const numbers =
      entry.regions.length === 0
        ? "absent"
        : entry.regions.map((r) => `${r.number}${r.primary ? "*" : ""}`).join(", ");
    lines.push(
      `<text x="30" y="${y + 24}" font-family="${FONT}" font-size="24" font-weight="700" ` +
        `fill="${entry.regions.length === 0 ? "#b00020" : "#111"}">` +
        escapeXml(`[${numbers}] ${entry.id}`) +
        `<tspan font-weight="400" fill="#777"> · ${entry.kind}</tspan></text>`,
      `<text x="30" y="${y + 52}" font-family="${FONT}" font-size="22" fill="#333">${escapeXml(entry.description)}</text>`,
    );
    y += ENTRY_HEIGHT;
    if (entry.note !== null) {
      lines.push(
        `<text x="30" y="${y + 14}" font-family="${FONT}" font-size="20" font-style="italic" fill="#8a5a00">${escapeXml(entry.note)}</text>`,
      );
      y += NOTE_HEIGHT;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${LEGEND_WIDTH}" height="${height}">` +
    `<rect width="${LEGEND_WIDTH}" height="${height}" fill="#fff"/>` +
    lines.join("") +
    `</svg>`
  );
}
