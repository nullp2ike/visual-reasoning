import { gradeCall } from "../../../bench/locate/src/grade.js";
import type { LoadedTargets } from "../../../bench/locate/src/ground-truth.js";
import { buildScores } from "../../../bench/locate/src/scores.js";
import type {
  Box,
  CallSummary,
  Convention,
  GradedCall,
  Kind,
  Scores,
  Target,
  TargetBank,
} from "../../../bench/locate/src/types.js";

export function box(x: number, y: number, width = 10, height = 10): Box {
  return { x, y, width, height };
}

export function target(overrides: Partial<Target> & { id: string }): Target {
  return {
    kind: "text",
    description: `The ${overrides.id} element`,
    boxes: [box(0, 0)],
    overrides: [],
    ...overrides,
  };
}

/** A small valid bank: one control, two defect images, three targets. */
export function makeBank(overrides: Partial<TargetBank> = {}): TargetBank {
  return {
    schemaVersion: 1,
    revision: 1,
    control: "clean.png",
    images: ["clean.png", "bug_a.png", "bug_b.png"],
    targets: [
      target({
        id: "logo",
        boxes: [box(0, 0)],
        overrides: [{ file: "bug_a.png", boxes: [box(50, 50)], note: "logo moved down" }],
      }),
      target({
        id: "links",
        kind: "multi-match",
        boxes: [box(0, 20), box(0, 40)],
      }),
      target({ id: "cart", kind: "icon", boxes: [] }),
    ],
    ...overrides,
  };
}

// --- Graded calls ---

export interface GradedSpec {
  targetId: string;
  filename?: string;
  rep?: number;
  kind?: Kind;
  /** Candidate points in rank order. */
  points?: readonly (readonly [number, number])[];
  boxes?: readonly Box[];
  series?: string;
  reasoning?: string;
}

/** A graded call, built by grading `points` against `boxes` so the two never disagree. */
export function gradedCall(spec: GradedSpec): GradedCall {
  const candidates = (spec.points ?? []).map(([x, y], i) => ({ label: `m${i + 1}`, x, y }));
  const filename = spec.filename ?? "clean.png";
  return {
    series: spec.series ?? "model-a · normalized",
    filename,
    rep: spec.rep ?? 1,
    targetId: spec.targetId,
    kind: spec.kind ?? "text",
    control: filename === "clean.png",
    grade: gradeCall(candidates, spec.boxes ?? [box(0, 0)]),
    candidates,
    reasoning: spec.reasoning ?? "",
  };
}

export function callSummary(overrides: Partial<CallSummary> = {}): CallSummary {
  const coordinates: Convention = overrides.coordinates ?? "normalized";
  const model = overrides.model ?? "model-a";
  return {
    series: `${model} · ${coordinates}`,
    model,
    provider: "anthropic",
    reasoningEffort: "medium",
    imageFidelity: "auto",
    coordinates,
    filename: "clean.png",
    rep: 1,
    unit: "logo",
    outcome: "ok",
    outdated: false,
    usage: { inputTokens: 1000, outputTokens: 50, estimatedCost: 0.002, durationSeconds: 2 },
    ...overrides,
  };
}

// --- Scores ---

const LOGO = box(0, 0);
const LINKS = [box(0, 20), box(0, 40)];

/**
 * Scores for the fixture bank with two models. `sharp` is right everywhere in
 * the default convention; `dull` misses the logo, clicks the absent cart once
 * and lists the links out of order. `sharp` also ran in pixels, on the control only.
 */
export function scoresFixture(): Scores {
  const bank = makeBank();
  const loaded: LoadedTargets = {
    bank,
    imageSizes: new Map(bank.images.map((f) => [f, { width: 100, height: 200 }])),
    imageSha256: new Map(),
  };
  const sharp = "sharp · normalized";
  const sharpPixels = "sharp · pixels";
  const dull = "dull · normalized";
  const moved = [box(50, 50)];
  const graded = [
    ...[1, 2].flatMap((rep) => [
      gradedCall({ series: sharp, targetId: "logo", rep, points: [[5, 5]], boxes: [LOGO] }),
      gradedCall({
        series: sharp,
        targetId: "links",
        kind: "multi-match",
        rep,
        points: [
          [5, 25],
          [5, 45],
        ],
        boxes: LINKS,
      }),
      gradedCall({ series: sharp, targetId: "cart", kind: "icon", rep, points: [], boxes: [] }),
      gradedCall({
        series: sharp,
        targetId: "logo",
        filename: "bug_a.png",
        rep,
        points: [[55, 55]],
        boxes: moved,
      }),
    ]),
    gradedCall({ series: sharpPixels, targetId: "logo", points: [[90, 90]], boxes: [LOGO] }),
    gradedCall({ series: sharpPixels, targetId: "cart", kind: "icon", points: [], boxes: [] }),
    gradedCall({
      series: dull,
      targetId: "logo",
      rep: 1,
      points: [[90, 90]],
      boxes: [LOGO],
      reasoning: "The logo is at the bottom <right>.",
    }),
    gradedCall({ series: dull, targetId: "logo", rep: 2, points: [[5, 5]], boxes: [LOGO] }),
    gradedCall({
      series: dull,
      targetId: "links",
      kind: "multi-match",
      points: [
        [5, 45],
        [5, 25],
      ],
      boxes: LINKS,
    }),
    gradedCall({
      series: dull,
      targetId: "cart",
      kind: "icon",
      points: [[70, 70]],
      boxes: [],
      reasoning: "Top right icon looks like a cart.",
    }),
    gradedCall({
      series: dull,
      targetId: "logo",
      filename: "bug_a.png",
      points: [[5, 5]],
      boxes: moved,
    }),
  ];
  return buildScores({
    dataset: "tmp",
    loaded,
    generatedAt: "2026-12-21T00:00:00.000Z",
    graded,
    calls: [
      callSummary({ model: "sharp" }),
      callSummary({ model: "sharp", coordinates: "pixels" }),
      callSummary({ model: "dull" }),
      callSummary({ model: "dull", outcome: "error", usage: undefined }),
    ],
  });
}
