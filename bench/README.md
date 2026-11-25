# Benchmarks

Two benchmarks run over the same screenshots, and they ask opposite questions.

|                 | [Defect discovery](discovery/README.md)                    | [Assertion accuracy](assertion/README.md)                           |
| --------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| The question    | Given no hints, does the model find the defect?            | Given an explicit claim, does the model confirm or reject it?       |
| What is sent    | One open prompt through `ask()`                            | True/false statements through `check()`                             |
| Grading         | An LLM judge matches the prose against the expected issues | The boolean is compared with the ground truth; no judge             |
| Ground truth    | `issues_per_file.md` + `prompt.md`                         | `assertions.json`                                                   |
| Headline metric | Recall of seeded defects, weighed against extras           | Defect detection, weighed against accuracy on unaffected statements |

**Defect discovery.** Every model gets one open prompt — "What looks visually
broken on this page?" — and answers in free prose. An LLM judge matches what it
reported against `issues_per_file.md`, the dataset's list of what is wrong with
each screenshot.

| Step   | Command                 | Writes                          |
| ------ | ----------------------- | ------------------------------- |
| Sweep  | `pnpm discovery:run`    | one run record per call         |
| Grade  | `pnpm discovery:score`  | `scores.<judge>.json`           |
| Report | `pnpm discovery:report` | `RESULTS.*.md`, `report.*.html` |

Results land in `results/<dataset>/discovery/`.

**Assertion accuracy.** Every model gets the same bank of statements about each
screenshot and answers pass or fail to each. The truth of a statement changes
only on the image whose seeded defect touches it.

| Step             | Command                 | Writes                                     |
| ---------------- | ----------------------- | ------------------------------------------ |
| Sweep            | `pnpm assertion:run`    | one run record per (image, track, rep)     |
| Grade and report | `pnpm assertion:report` | `scores.json`, `RESULTS.md`, `report.html` |

Results land in `results/<dataset>/assertion/`.

`pnpm bench:site` builds the published site from both: the discovery report at
the root and the assertion report under `assertion/`.

For **video** input — asking a model to list the bugs it sees in a screen
recording — see [`video/README.md`](video/README.md). It is discovery-shaped
(open prompt, free-prose answer) but has no judge yet.

## Layout

```
bench/
  bench.config.ts       models, repeats, effort, fidelity, and the discovery judge
  pages.ts              builds the published site from both benchmarks
  shared/               dataset resolution and small helpers
  discovery/            the defect-discovery benchmark
  assertion/            the assertion-accuracy benchmark, with its own config
  video/                the video bug-hunting harness
  datasets/             ground truth and screenshots (see datasets/README.md)
  results/              per-dataset artifacts, namespaced by benchmark
```

Nothing in either benchmark is specific to one dataset. `golden` (18 screenshots,
one seeded defect each plus a clean control) is tracked and is the default. See
[`datasets/README.md`](datasets/README.md) to add your own.
