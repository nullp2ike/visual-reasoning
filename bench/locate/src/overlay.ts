import { mkdir, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import {
  loadTargets,
  locateResultsDir,
  plannedCells,
  resolveLocateDataset,
} from "./ground-truth.js";
import { LEGEND_WIDTH, buildOverlay, legendHeight, legendSvg, regionsSvg } from "./overlay-svg.js";
import { buildLocateReviewHtml } from "./review-html.js";

/** The interactive review page, written beside the overlay PNGs. */
export const REVIEW_PAGE = "review.html";

/**
 * Draw a dataset's target bank over its screenshots, one PNG per image that any
 * target runs on: the screenshot with every matching region outlined and
 * numbered, and a legend naming the targets each number belongs to. Ground
 * truth is checked by eye against these before a sweep is graded.
 */
export async function writeOverlays(datasetRef?: string, outDir?: string): Promise<string[]> {
  const dataset = resolveLocateDataset(datasetRef);
  const { bank, imageSizes } = await loadTargets(dataset.dir);
  const out = outDir ?? join(locateResultsDir(dataset), "overlays");
  await mkdir(out, { recursive: true });

  const cells = plannedCells(bank);
  const written: string[] = [];
  for (const file of bank.images) {
    const here = cells.filter((c) => c.file === file);
    const size = imageSizes.get(file);
    if (here.length === 0 || !size) continue;

    const overlay = buildOverlay(here);
    const title = `${file} — ${here.length} target${here.length === 1 ? "" : "s"}`;
    const path = join(out, `${basename(file, extname(file))}.overlay.png`);
    await sharp({
      create: {
        width: size.width + LEGEND_WIDTH,
        height: Math.max(size.height, legendHeight(overlay.entries)),
        channels: 3,
        background: "#fff",
      },
    })
      .composite([
        { input: join(dataset.dir, file), left: 0, top: 0 },
        { input: Buffer.from(regionsSvg(size, overlay.regions)), left: 0, top: 0 },
        { input: Buffer.from(legendSvg(title, overlay.entries)), left: size.width, top: 0 },
      ])
      .png()
      .toFile(path);
    written.push(path);
  }
  return written;
}

/**
 * Write the review page for a dataset's target bank: the same regions as the
 * overlay PNGs, but one target at a time, zoomed, with coordinates, a ruler
 * and a place to mark each pair as right or wrong.
 */
export async function writeReviewPage(datasetRef?: string, outDir?: string): Promise<string> {
  const dataset = resolveLocateDataset(datasetRef);
  const { bank, imageSizes } = await loadTargets(dataset.dir);
  const out = outDir ?? join(locateResultsDir(dataset), "overlays");
  await mkdir(out, { recursive: true });
  const path = join(out, REVIEW_PAGE);
  const imageBase = relative(out, dataset.dir).split(sep).join("/") || ".";
  await writeFile(
    path,
    buildLocateReviewHtml({ dataset: dataset.id, bank, imageSizes }, { imageBase }),
    "utf8",
  );
  return path;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { dataset: { type: "string" }, out: { type: "string" } },
  });
  const written = await writeOverlays(values.dataset, values.out);
  for (const path of written) console.log(relative(process.cwd(), path));
  console.log(`\n${written.length} overlay(s) written.`);
  const page = await writeReviewPage(values.dataset, values.out);
  console.log(`Review page: ${relative(process.cwd(), page)}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
