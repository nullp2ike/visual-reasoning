import type { ImageDetailLevel, ReasoningEffortLevel } from "../../src/constants.js";
import { benchConfig } from "../bench.config.js";

export interface LocateBenchConfig {
  /**
   * Default dataset: a directory name under `bench/datasets/`, or a path to a
   * dataset directory anywhere on disk. Override per run with `--dataset`.
   *
   * Deliberately separate from `benchConfig.dataset` and from the
   * `BENCH_DATASET` env var: this benchmark needs `targets.json`, which a
   * discovery-only dataset does not carry.
   */
  readonly dataset: string;
  /**
   * Models under test when `--models` is omitted. Its own list rather than the
   * discovery roster: every model makes several hundred calls here, so the
   * roster grows deliberately.
   */
  readonly models: readonly string[];
  /** Repeats per model x target x image. */
  readonly repeats: number;
  /** Repeats for `--pilot`, which compares coordinate conventions on the control image only. */
  readonly pilotRepeats: number;
  readonly reasoningEffort: ReasoningEffortLevel;
  readonly imageFidelity: ImageDetailLevel;
  readonly maxTokens: number;
  readonly concurrencyPerProvider: number;
  readonly maxAttempts: number;
}

export const locateBenchConfig: LocateBenchConfig = {
  dataset: "golden",
  models: [
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-fable-5",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-opus-4-8",
    "claude-sonnet-5-5",
    "claude-sonnet-5",
    "claude-sonnet-4-6",
    "claude-haiku-5-5",
    "claude-haiku-4-5",
  ],
  repeats: 5,
  pilotRepeats: 2,
  reasoningEffort: benchConfig.reasoningEffort,
  imageFidelity: benchConfig.imageFidelity,
  maxTokens: benchConfig.maxTokens,
  concurrencyPerProvider: benchConfig.concurrencyPerProvider,
  maxAttempts: benchConfig.maxAttempts,
};
