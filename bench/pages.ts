import { existsSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assertionResultsDir, ASSERTIONS_FILE } from "./assertion/src/ground-truth.js";
import { buildAssertionReportHtml } from "./assertion/src/html.js";
import { scoresPath } from "./assertion/src/report.js";
import { ScoresSchema, type Scores } from "./assertion/src/types.js";
import { assertPublishable, buildSite, type SiteSummary } from "./discovery/src/site.js";
import { locateResultsDir, TARGETS_FILE } from "./locate/src/ground-truth.js";
import { buildLocateReportHtml } from "./locate/src/html.js";
import { buildLocatePointsHtml } from "./locate/src/points-html.js";
import { POINTS_LABEL, POINTS_PAGE, scoresPath as locateScoresPath } from "./locate/src/report.js";
import {
  ScoresSchema as LocateScoresSchema,
  type Scores as LocateScores,
} from "./locate/src/types.js";
import { activeDataset, selectDataset } from "./shared/dataset.js";
import { readJsonIfExists } from "./shared/util.js";

/** Where the assertion report lives on the published site, beside the discovery report. */
export const ASSERTION_DIR = "assertion";

/** Where the element location report lives on the published site. */
export const LOCATE_DIR = "locate";

const SCREENSHOTS_DIR = "screenshots";

interface BenchLink {
  label: string;
  href: string;
}
const DISCOVERY_LABEL = "Defect discovery benchmark";
const ASSERTION_LABEL = "Assertion accuracy benchmark";
const LOCATE_LABEL = "Element location benchmark";

export interface PagesSummary {
  discovery: SiteSummary;
  /** False when the dataset has no assertion scores yet; the site is then discovery only. */
  assertion: boolean;
  /** False when the dataset has no element location scores yet. */
  locate: boolean;
}

/** The dataset's committed assertion scores, or undefined if that benchmark has not run on it. */
async function loadAssertionScores(): Promise<Scores | undefined> {
  const dataset = activeDataset();
  if (!existsSync(join(dataset.dir, ASSERTIONS_FILE))) return undefined;
  const raw = await readJsonIfExists(scoresPath(assertionResultsDir(dataset)));
  return raw === undefined ? undefined : ScoresSchema.parse(raw);
}

/** The dataset's committed element location scores, or undefined if that benchmark has not run on it. */
async function loadLocateScores(): Promise<LocateScores | undefined> {
  const dataset = activeDataset();
  if (!existsSync(join(dataset.dir, TARGETS_FILE))) return undefined;
  const raw = await readJsonIfExists(locateScoresPath(locateResultsDir(dataset)));
  return raw === undefined ? undefined : LocateScoresSchema.parse(raw);
}

/** Copy the screenshots a report shows into the site, leaving ones already there alone. */
async function ensureScreenshots(
  outDir: string,
  datasetDir: string,
  files: readonly string[],
): Promise<void> {
  await mkdir(join(outDir, SCREENSHOTS_DIR), { recursive: true });
  for (const file of files) {
    const target = join(outDir, SCREENSHOTS_DIR, file);
    if (!existsSync(target)) await copyFile(join(datasetDir, file), target);
  }
}

/**
 * Write the assertion report into a built discovery site. It reuses the
 * screenshots that site already holds, copying only ones it is missing.
 * `siblings` are the other reports published beside it, linked from its header.
 */
export async function writeAssertionPage(
  outDir: string,
  scores: Scores,
  datasetDir: string,
  siblings: readonly BenchLink[] = [],
): Promise<void> {
  await mkdir(join(outDir, ASSERTION_DIR), { recursive: true });
  await ensureScreenshots(outDir, datasetDir, scores.bank.images);
  await writeFile(
    join(outDir, ASSERTION_DIR, "index.html"),
    buildAssertionReportHtml(scores, {
      imageBase: `../${SCREENSHOTS_DIR}`,
      links: [{ label: DISCOVERY_LABEL, href: "../" }, ...siblings],
    }),
    "utf8",
  );
}

/**
 * Write the element location report and its points page into a built discovery
 * site, as `writeAssertionPage` does.
 */
export async function writeLocatePage(
  outDir: string,
  scores: LocateScores,
  datasetDir: string,
  siblings: readonly BenchLink[] = [],
): Promise<void> {
  await mkdir(join(outDir, LOCATE_DIR), { recursive: true });
  await ensureScreenshots(outDir, datasetDir, scores.bank.images);
  await writeFile(
    join(outDir, LOCATE_DIR, "index.html"),
    buildLocateReportHtml(scores, {
      imageBase: `../${SCREENSHOTS_DIR}`,
      links: [
        { label: POINTS_LABEL, href: POINTS_PAGE },
        { label: DISCOVERY_LABEL, href: "../" },
        ...siblings,
      ],
    }),
    "utf8",
  );
  await writeFile(
    join(outDir, LOCATE_DIR, POINTS_PAGE),
    buildLocatePointsHtml(scores, {
      imageBase: `../${SCREENSHOTS_DIR}`,
      links: [{ label: LOCATE_LABEL, href: "./" }],
    }),
    "utf8",
  );
}

/**
 * Build the whole published site for the active dataset: the discovery report
 * at the root, and the assertion and element location reports under
 * `assertion/` and `locate/` when they have scores.
 *
 * The order matters. `buildSite` clears the output directory, so the other
 * pages are written after it. All are built from committed scores alone; the
 * Pages checkout leaves run records out.
 */
export async function buildPages(outDir: string): Promise<PagesSummary> {
  const dataset = activeDataset();
  assertPublishable(dataset.id);
  const assertion = await loadAssertionScores();
  const locate = await loadLocateScores();
  const discovery = await buildSite(outDir, {
    benchLinks: [
      ...(assertion ? [{ label: ASSERTION_LABEL, href: `${ASSERTION_DIR}/` }] : []),
      ...(locate ? [{ label: LOCATE_LABEL, href: `${LOCATE_DIR}/` }] : []),
    ],
  });
  if (assertion) {
    await writeAssertionPage(
      outDir,
      assertion,
      dataset.dir,
      locate ? [{ label: LOCATE_LABEL, href: `../${LOCATE_DIR}/` }] : [],
    );
  }
  if (locate) {
    await writeLocatePage(
      outDir,
      locate,
      dataset.dir,
      assertion ? [{ label: ASSERTION_LABEL, href: `../${ASSERTION_DIR}/` }] : [],
    );
  }
  return { discovery, assertion: assertion !== undefined, locate: locate !== undefined };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      // Explicit default: BENCH_DATASET often names the private dataset, and
      // publishing must never follow it.
      dataset: { type: "string", default: "golden" },
      out: { type: "string", default: "_site" },
    },
  });
  assertPublishable(values.dataset);
  const dataset = selectDataset(values.dataset);
  console.log(`Dataset: ${dataset.id} (${dataset.dir})`);
  const summary = await buildPages(resolve(values.out));
  console.log(
    `Wrote ${summary.discovery.judges.length} discovery report(s), ` +
      `${summary.assertion ? "the assertion report" : "no assertion report (no scores yet)"}, ` +
      `${summary.locate ? "the element location report" : "no element location report (no scores yet)"} ` +
      `and ${summary.discovery.screenshots} screenshot(s) -> ${summary.discovery.outDir}`,
  );
}

// Compared by full path: this file imports modules that guard on their own file name.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
