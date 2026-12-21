import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { assertDatasetHasFile, datasetFrom, type Dataset } from "../../shared/dataset.js";
import { sha256 } from "../../shared/util.js";
import { locateBenchConfig } from "../locate.config.js";
import { TargetBankSchema, type Box, type Target, type TargetBank } from "./types.js";

/** The ground-truth file a dataset must carry to be usable by this benchmark. */
export const TARGETS_FILE = "targets.json";

export interface ImageSize {
  width: number;
  height: number;
}

/** One call the benchmark makes: a target on an image, with the regions that match there. */
export interface Cell {
  target: Target;
  file: string;
  /** Matching regions in expected candidate order; empty where the element is absent. */
  boxes: readonly Box[];
  /** Why this defect image is run for the target; `null` on the control. */
  note: string | null;
}

/** True when two boxes share at least one pixel. Boxes that only touch do not. */
export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The regions matching a target on an image: its override there, else the control's. */
export function boxesFor(target: Target, file: string): readonly Box[] {
  const override = target.overrides.find((o) => o.file === file);
  return override?.boxes ?? target.boxes;
}

/** Every call a sweep makes: each target on the control, then on the images that override it. */
export function plannedCells(bank: TargetBank): Cell[] {
  const cells: Cell[] = [];
  for (const target of bank.targets) {
    cells.push({ target, file: bank.control, boxes: target.boxes, note: null });
    for (const override of target.overrides) {
      cells.push({
        target,
        file: override.file,
        boxes: boxesFor(target, override.file),
        note: override.note,
      });
    }
  }
  return cells;
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

function normaliseDescription(description: string): string {
  return description.toLowerCase().replace(/\s+/g, " ").trim();
}

function boxListProblems(where: string, boxes: readonly Box[]): string[] {
  const problems: string[] = [];
  // A point in two boxes could not be attributed to one element.
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a && b && boxesIntersect(a, b)) {
        problems.push(`${where}: boxes ${i + 1} and ${j + 1} overlap`);
      }
    }
  }
  // List order is the expected candidate order, and the likeliest match leads it.
  const firstSecondary = boxes.findIndex((b) => b.primary !== true);
  if (firstSecondary !== -1 && boxes.slice(firstSecondary).some((b) => b.primary === true)) {
    problems.push(`${where}: primary boxes must be listed first`);
  }
  return problems;
}

/**
 * Everything wrong with a bank that Zod's shape check cannot see. Each rule
 * closes a way the benchmark could quietly measure the wrong thing; an empty
 * list means the bank is usable.
 */
export function bankProblems(bank: TargetBank): string[] {
  const problems: string[] = [];
  const images = new Set(bank.images);

  for (const file of duplicates(bank.images)) problems.push(`image listed twice: ${file}`);
  if (!images.has(bank.control)) {
    problems.push(`control "${bank.control}" is not in images`);
  }
  for (const id of duplicates(bank.targets.map((t) => t.id))) {
    problems.push(`target id used twice: ${id}`);
  }
  // Two targets with one description would be the same call graded two ways.
  for (const text of duplicates(bank.targets.map((t) => normaliseDescription(t.description)))) {
    const ids = bank.targets
      .filter((t) => normaliseDescription(t.description) === text)
      .map((t) => t.id);
    problems.push(`targets share a description: ${ids.join(", ")}`);
  }

  for (const t of bank.targets) {
    const files = t.overrides.map((o) => o.file);
    for (const file of new Set(files)) {
      if (file === bank.control) {
        // `boxes` is defined as the truth on the control.
        problems.push(`${t.id}: the control cannot be overridden; change "boxes" instead`);
      } else if (!images.has(file)) {
        problems.push(`${t.id}: unknown image "${file}"`);
      }
    }
    for (const file of duplicates(files)) problems.push(`${t.id}: overrides lists ${file} twice`);

    problems.push(...boxListProblems(`${t.id} on ${bank.control}`, t.boxes));
    for (const o of t.overrides) {
      if (o.boxes) problems.push(...boxListProblems(`${t.id} on ${o.file}`, o.boxes));
    }

    if (t.kind === "multi-match") {
      if (t.boxes.length < 2) {
        problems.push(`${t.id}: a multi-match target needs two or more boxes on the control`);
      }
    } else if (t.boxes.length > 1 && !t.boxes.some((b) => b.primary === true)) {
      // Otherwise the description is under-specified and belongs to multi-match.
      problems.push(
        `${t.id}: several boxes on the control but no primary; mark one or make it multi-match`,
      );
    }
  }

  return problems;
}

/** Boxes that do not fit inside the image they are drawn on. */
export function boundsProblems(
  bank: TargetBank,
  imageSizes: ReadonlyMap<string, ImageSize>,
): string[] {
  const problems: string[] = [];
  for (const cell of plannedCells(bank)) {
    const size = imageSizes.get(cell.file);
    if (!size) continue;
    cell.boxes.forEach((b, i) => {
      if (b.x + b.width > size.width || b.y + b.height > size.height) {
        problems.push(
          `${cell.target.id} on ${cell.file}: box ${i + 1} reaches outside the ` +
            `${size.width}x${size.height} image`,
        );
      }
    });
  }
  return problems;
}

/** Parse and validate a bank, failing with every problem at once. */
export function parseTargets(raw: unknown): TargetBank {
  const parsed = TargetBankSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid ${TARGETS_FILE}:\n- ${issues.join("\n- ")}`);
  }
  const problems = bankProblems(parsed.data);
  if (problems.length > 0) {
    throw new Error(`Invalid ${TARGETS_FILE}:\n- ${problems.join("\n- ")}`);
  }
  return parsed.data;
}

export interface LoadedTargets {
  bank: TargetBank;
  /** Pixel size of each listed image, by filename. Boxes are in these pixels. */
  imageSizes: ReadonlyMap<string, ImageSize>;
  /** sha256 of each listed image's bytes, by filename. */
  imageSha256: ReadonlyMap<string, string>;
}

/** Load a dataset's bank, failing if a listed image is missing or a box falls outside one. */
export async function loadTargets(datasetDir: string): Promise<LoadedTargets> {
  const path = join(datasetDir, TARGETS_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read ${path}: ${reason}`);
  }
  const bank = parseTargets(raw);

  const missing = bank.images.filter((file) => !existsSync(join(datasetDir, file)));
  if (missing.length > 0) {
    throw new Error(`${TARGETS_FILE} lists image(s) not in ${datasetDir}: ${missing.join(", ")}`);
  }
  const imageSizes = new Map<string, ImageSize>();
  const imageSha256 = new Map<string, string>();
  for (const file of bank.images) {
    const bytes = await readFile(join(datasetDir, file));
    imageSha256.set(file, sha256(bytes));
    const { width, height } = await sharp(bytes).metadata();
    if (width === undefined || height === undefined) {
      throw new Error(`Cannot read the size of ${join(datasetDir, file)}`);
    }
    imageSizes.set(file, { width, height });
  }
  const outOfBounds = boundsProblems(bank, imageSizes);
  if (outOfBounds.length > 0) {
    throw new Error(`Invalid ${TARGETS_FILE}:\n- ${outOfBounds.join("\n- ")}`);
  }
  return { bank, imageSizes, imageSha256 };
}

/** Pick the dataset for a locate run: `--dataset` if given, else this benchmark's default. */
export function resolveLocateDataset(explicit?: string): Dataset {
  return assertDatasetHasFile(datasetFrom(explicit ?? locateBenchConfig.dataset), TARGETS_FILE);
}

/** Where every locate-bench artifact for a dataset lands: results/<dataset>/locate/. */
export function locateResultsDir(dataset: Dataset): string {
  return join(dataset.resultsDir, "locate");
}
