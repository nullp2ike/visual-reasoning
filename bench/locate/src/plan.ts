import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod/v3";
import { DEFAULT_LOCATE_MAX_MATCHES } from "../../../src/constants.js";
import { buildLocatePrompt } from "../../../src/core/prompt.js";
import { BENCH_DIR } from "../../shared/dataset.js";
import { sha256 } from "../../shared/util.js";
import type { Convention, Target, TargetBank } from "./types.js";

/** One `locate()` call: the target asked for, and what identifies it. */
export interface PlannedCall {
  /** The target's id. */
  unit: string;
  description: string;
  targetHash: string;
}

/** One run record's worth of work: every call for an image and rep. */
export interface PlannedCell {
  filename: string;
  rep: number;
  calls: PlannedCall[];
}

/**
 * Identity of a call's content: the id and the text sent. The boxes are left
 * out on purpose, so redrawing a region regrades existing runs and rewording a
 * description re-runs only the calls that carried it.
 */
export function targetHash(target: Pick<Target, "id" | "description">): string {
  return sha256(JSON.stringify({ id: target.id, description: target.description }));
}

/**
 * The calls one image gets: every target on the control, and on a defect image
 * only the targets that override it. `targets` restricts to those ids.
 */
export function callsFor(
  bank: TargetBank,
  filename: string,
  targets?: readonly string[],
): PlannedCall[] {
  return bank.targets
    .filter((t) => !targets || targets.includes(t.id))
    .filter((t) => filename === bank.control || t.overrides.some((o) => o.file === filename))
    .map((t) => ({ unit: t.id, description: t.description, targetHash: targetHash(t) }));
}

export interface PlanOptions {
  reps: number;
  /** Restrict to these images; every image in the bank when omitted. */
  images?: readonly string[];
  /** Restrict to these target ids; every target when omitted. */
  targets?: readonly string[];
}

/** Every cell a sweep covers for one model and convention. Cells with no calls are left out. */
export function planCells(bank: TargetBank, options: PlanOptions): PlannedCell[] {
  const images = [bank.control, ...bank.images.filter((file) => file !== bank.control)].filter(
    (file) => !options.images || options.images.includes(file),
  );
  const cells: PlannedCell[] = [];
  for (const filename of images) {
    const calls = callsFor(bank, filename, options.targets);
    if (calls.length === 0) continue;
    for (let rep = 1; rep <= options.reps; rep++) cells.push({ filename, rep, calls });
  }
  return cells;
}

/**
 * Identifies the library build a call ran under. A label, never a reason to
 * discard a call: a changed prompt hash marks a call outdated, and the version
 * is kept for the record.
 */
export interface LibraryLabel {
  libraryVersion: string;
  libraryPromptHash: string;
}

/** A description no bank would contain, so the hash depends on the prompt template alone. */
const SENTINEL_DESCRIPTION = "§";
/** The pixel prompt states the image size; a fixed one keeps the hash about the template. */
const SENTINEL_SIZE = { width: 1000, height: 1000 };

const cachedLabels = new Map<Convention, LibraryLabel>();

/**
 * The current library version and a hash of its `locate()` prompt for one
 * coordinate convention. Each convention has its own prompt wording, so a
 * change to one leaves the other's runs current.
 */
export function libraryLabel(coordinates: Convention): LibraryLabel {
  const cached = cachedLabels.get(coordinates);
  if (cached) return cached;
  const pkg = z
    .object({ version: z.string() })
    .parse(JSON.parse(readFileSync(join(BENCH_DIR, "..", "package.json"), "utf8")));
  const label = {
    libraryVersion: pkg.version,
    libraryPromptHash: sha256(
      buildLocatePrompt(SENTINEL_DESCRIPTION, {
        coordinates,
        imageSize: SENTINEL_SIZE,
        maxMatches: DEFAULT_LOCATE_MAX_MATCHES,
      }),
    ),
  };
  cachedLabels.set(coordinates, label);
  return label;
}
