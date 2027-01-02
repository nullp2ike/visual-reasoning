import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { runPool } from "../bench/shared/util.js";
import { ReasoningEffort, drawIssueBoxes, visualAI } from "../src/index.js";

const USAGE = `Find visual issues in screenshots and draw them on a copy of each image.

  pnpm find-issues <image...> [--model a,b] [--prompt "..." | --prompt-file f] [--effort e] [--out dir]

  --model        Model id(s), comma-separated. Default: the library's default model.
  --prompt       What to ask. Default: "What looks visually broken on this page?"
  --prompt-file  Read the question from a file instead.
  --effort       Reasoning effort: ${Object.values(ReasoningEffort).join(", ")}. Default: medium.
  --max-tokens   Output token budget per call. Default: 16384.
  --concurrency  Calls in flight at once. Default: 6.
  --coordinates  auto (default), normalized or pixels: what the model answers in.
  --out          Output folder. Default: beside each image.

Writes <image>.<model>.issues.png and .json for every image and model.`;

const DEFAULT_PROMPT = "What looks visually broken on this page?";

const { values, positionals } = parseArgs({
  // pnpm passes a literal "--" through when one is typed before the arguments.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  allowPositionals: true,
  options: {
    model: { type: "string" },
    prompt: { type: "string" },
    "prompt-file": { type: "string" },
    effort: { type: "string", default: ReasoningEffort.MEDIUM },
    "max-tokens": { type: "string", default: "16384" },
    concurrency: { type: "string", default: "6" },
    coordinates: { type: "string", default: "auto" },
    out: { type: "string" },
    help: { type: "boolean", default: false },
  },
});

function positiveInteger(flag: "max-tokens" | "concurrency"): number {
  const value = Number(values[flag]);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`--${flag} must be a positive integer, got ${values[flag]}`);
  }
  return value;
}

async function findIssues(
  imagePath: string,
  model: string | undefined,
  prompt: string,
): Promise<void> {
  const { coordinates } = values;
  if (coordinates !== "auto" && coordinates !== "normalized" && coordinates !== "pixels") {
    throw new Error(`--coordinates must be auto, normalized or pixels, got ${coordinates}`);
  }
  const reasoningEffort = Object.values(ReasoningEffort).find((e) => e === values.effort);
  if (!reasoningEffort) throw new Error(`Unknown --effort ${values.effort}`);
  const image = await readFile(imagePath);
  const ai = visualAI({ model, reasoningEffort, maxTokens: positiveInteger("max-tokens") });
  const result = await ai.ask(image, prompt, { boxes: { coordinates } });

  const outDir = values.out ?? dirname(imagePath);
  await mkdir(outDir, { recursive: true });
  const name = [
    basename(imagePath, extname(imagePath)),
    ...(model ? [model.replaceAll("/", "__")] : []),
    "issues",
  ].join(".");
  const annotated = join(outDir, `${name}.png`);
  await writeFile(annotated, await drawIssueBoxes(image, result.issues));
  await writeFile(join(outDir, `${name}.json`), JSON.stringify(result, null, 2) + "\n");

  const cost = result.usage?.estimatedCost;
  console.log(
    `\n${basename(imagePath)} · ${model ?? "default model"} · ` +
      `${result.usage?.durationSeconds?.toFixed(1) ?? "?"}s` +
      `${cost === undefined ? "" : ` · $${cost.toFixed(4)}`}\n  → ${annotated}`,
  );
  if (result.issues.length === 0) console.log("  No issues found.");
  result.issues.forEach((issue, i) => {
    const place = issue.boxes?.length ? "" : " (no place on the image)";
    console.log(`  ${i + 1}. [${issue.priority}] ${issue.description}${place}`);
  });
}

if (values.help || positionals.length === 0) {
  console.log(USAGE);
  process.exitCode = values.help ? 0 : 1;
} else {
  const promptFile = values["prompt-file"];
  const prompt = promptFile
    ? (await readFile(promptFile, "utf8")).trim()
    : (values.prompt ?? DEFAULT_PROMPT);
  const models: (string | undefined)[] = values.model
    ? values.model.split(",").map((m) => m.trim())
    : [undefined];
  // Images outermost, so calls in flight together are spread over the providers.
  const jobs = positionals.flatMap((path) => models.map((model) => ({ path, model })));
  await runPool(
    jobs.map(({ path, model }) => async () => {
      try {
        await findIssues(resolve(path), model, prompt);
      } catch (err) {
        // One bad image or model should not cost the results of the others.
        console.error(
          `\n${path} · ${model ?? "default model"}: ${err instanceof Error ? err.message : String(err)}`,
        );
        process.exitCode = 1;
      }
    }),
    positiveInteger("concurrency"),
  );
}
