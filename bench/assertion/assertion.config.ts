import type { ImageDetailLevel, ReasoningEffortLevel } from "../../src/constants.js";
import { benchConfig } from "../bench.config.js";

export interface AssertionBenchConfig {
  /**
   * Default dataset: a directory name under `bench/datasets/`, or a path to a
   * dataset directory anywhere on disk. Override per run with `--dataset`.
   *
   * Deliberately separate from `benchConfig.dataset` and from the
   * `BENCH_DATASET` env var: this benchmark needs `assertions.json`, which a
   * discovery-only dataset does not carry, so `BENCH_DATASET=private` must not
   * reach an assertion run.
   */
  readonly dataset: string;
  /**
   * Models under test when `--models` is omitted. Its own list rather than the
   * discovery roster: every model makes several hundred calls here, so the
   * roster grows deliberately.
   */
  readonly models: readonly string[];
  /** Repeats per model x image for the batched and verdict tracks. */
  readonly repeats: number;
  /** Repeats for the one-statement-per-call track, which only measures the batching effect. */
  readonly singleRepeats: number;
  readonly reasoningEffort: ReasoningEffortLevel;
  readonly imageFidelity: ImageDetailLevel;
  readonly maxTokens: number;
  readonly concurrencyPerProvider: number;
  readonly maxAttempts: number;
}

export const assertionBenchConfig: AssertionBenchConfig = {
  dataset: "golden",
  models: [
    "claude-opus-5-5",
    "gemini-4-neon",
    "gemini-4-hydrogen",
    "claude-haiku-5-5",
    "gpt-6-luna",
    "gpt-6.1-sol",
  ],
  repeats: 5,
  singleRepeats: 3,
  reasoningEffort: benchConfig.reasoningEffort,
  imageFidelity: benchConfig.imageFidelity,
  maxTokens: benchConfig.maxTokens,
  concurrencyPerProvider: benchConfig.concurrencyPerProvider,
  maxAttempts: benchConfig.maxAttempts,
};
