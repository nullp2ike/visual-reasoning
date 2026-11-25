# Assertion accuracy benchmark

**The question: given an explicit claim about a screenshot, does the model
confirm or reject it correctly?**

Each model is handed statements such as "The promotional banner contains an
'Order now' button" through the library's [`check()`](../../src/core/client.ts)
and answers pass or fail to each one. The answer is compared with the ground
truth. There is no judge to run, cache or calibrate, and no cost beyond the model
calls.

This is the sibling of [defect discovery](../discovery/README.md), which asks
one open question and lets the model choose what to report. Discovery measures
whether a model _finds_ a defect; this measures whether it _confirms_ one when
asked directly, which is how the library is used in a test suite.

## Quick start

```bash
pnpm assertion:run --dry-run        # what would run, and roughly what it costs
pnpm assertion:run                  # sweep the roster in assertion.config.ts
pnpm assertion:report               # grade and write the reports
```

Then read `bench/results/golden/assertion/RESULTS.md`, or open `report.html`
beside it. The published copy is at
[nullp2ike.github.io/visual-reasoning/assertion/](https://nullp2ike.github.io/visual-reasoning/assertion/).

## How it works

A dataset carries one **statement bank**, and the same bank is sent for every
image. Only the truth differs: each defect image changes the answer to one or two
statements. Because the wording is identical everywhere, a model cannot tell
which screenshot carries a defect from the questions it is asked.

Three kinds of call are made, each a single `check()` with library defaults:

| Track     | What is sent                                                           | Reps | Why                                                                |
| --------- | ---------------------------------------------------------------------- | ---- | ------------------------------------------------------------------ |
| `batched` | The bank, split into batches of about ten statements                   | 5    | How the library is normally used. The leaderboard comes from this. |
| `verdict` | "This screen has no visual defects", alone                             | 5    | The whole-page claim. Kept out of the batches; see below.          |
| `single`  | Each defect-linked statement alone, on its defect image and two others | 3    | Shows whether batching statements changes the answers.             |

Statement order inside a batch is derived from a hash of the statement id and
the rep, so it carries no hint about the expected answers and each statement
meets different neighbours across reps.

**Why the verdict is sent alone.** Beside concrete statements it would be handed
a checklist pointing at the defect, and it would prime the model to hunt for
defects in its neighbours. Its call also passes the two scroll-clipping
exclusions the discovery prompt uses, through `check()`'s `instructions`: the
clean control shows a clipped carousel card and a card cut off by the bottom of
the viewport, and without the exclusions the claim is not clearly true even
there.

## Reading the results

**Read the tiers, not the order.** Each image carries one seeded defect and
repeats of a call mostly agree, so the ranking rests on as many independent
observations as there are defect images: 17 on `golden`. A tier is its best
model plus every model that cannot be told apart from it. The test is paired:
both models are scored on the same resampled images, and they share a tier
unless the leader stays ahead in all but 2.5% of resamples. Each score also
carries its own 95% interval, but tiers do not come from comparing those. A
perfect score has a zero-width interval, which would make a model one missed
repeat behind it look separable.

| Column               | Meaning                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Score                | Mean of defect detection and baseline accuracy. The sort key.                                                                              |
| Defect detection     | Per defect image, the share of the statements that image's defect flips which were answered correctly; averaged over images. The headline. |
| Baseline acc.        | Accuracy on statements the image's defect does not touch. Every defect image is a control for those.                                       |
| False pass (defects) | Of the statements a defect makes false, the share answered pass: a test going green when it should fail.                                   |
| False fail           | Of the true statements, the share answered fail: a test going red for no reason.                                                           |
| Flip flakiness       | Share of defect-flipped (image, statement) pairs answered both ways across reps.                                                           |
| Page verdict         | Share of defect images where the model failed "no visual defects", then the clean control as a raw count of passes.                        |
| Near-miss            | Accuracy on statements that are false everywhere by one detail, such as a wrong promo code.                                                |

The leaderboard also carries three **reference rows**: what a model would score
by answering every image as if it were clean, by passing everything, or by
failing everything. All three land near 50%. They exist because an accuracy over
every statement is dominated by the ones no defect touches: on `golden`, ignoring
the defects entirely still answers about nine statements in ten correctly.

Statements flip in both directions for the same reason. Some are true unless a
defect breaks them ("A notification bell icon is shown"); others are false
unless a defect causes them ("A loading spinner is displayed"). If every flip
went from true to false, a model biased toward failing would be rewarded.

Two audit views sit below the leaderboard:

- The **defect grid** lists each statement a defect flips and how many reps each
  model got right. Click a cell for the reasoning behind wrong answers.
- The **per-statement audit** counts, per statement, the images where a model
  answered wrongly although no defect touches the statement. A statement several
  models get wrong on many unaffected images is badly worded. Fix the wording
  rather than read it as a model failure.

## Ground truth

A dataset is a directory of images plus an `assertions.json`:

```json
{
  "schemaVersion": 1,
  "revision": 1,
  "control": "home_clean.png",
  "images": ["home_clean.png", "home_broken_icon.png"],
  "soloInstructions": [],
  "statements": [
    {
      "id": "bell-icon",
      "category": "element-displayed",
      "batch": 1,
      "statement": "A notification bell icon is shown in the top-right corner of the screen.",
      "default": true,
      "flips": [{ "file": "home_broken_icon.png", "role": "primary" }],
      "skip": []
    }
  ]
}
```

- `default` is the statement's truth on the control, and on every image not
  listed under `flips`.
- `flips` lists the images where the truth is the opposite. `role` is `primary`
  for what a test author would assert about that image's defect, or `collateral`
  for a side effect of it. Only primary flips count toward defect detection.
- `skip` lists images where the claim is ambiguous. The statement is still sent,
  so every image gets the same bank, but its answer counts nowhere. Every skip
  needs a `reason`, and the report lists them all.
- `batch` picks the batched call that carries the statement. `null` sends it
  alone, in the verdict track, with `soloInstructions`.
- `revision` is bumped on any change to truth, roles or skips.

The loader rejects a bank that would measure the wrong thing: duplicate ids,
statements that read the same once punctuation is ignored, a defect image no
batched statement detects, two primary flips for one image in the same batch
(they would hint at each other), and a batch whose answers are all the same on
some image (it could be passed without reading the image).

Write statements a person could check in the screenshot. "No raw translation
keys are shown in place of text" is checkable; "there are no content issues" is
not. Verify every statement against every image by eye before running: truth
cannot be inferred from the name of the defect.

## Re-labelling, rewording and library changes

| Change                                                | Effect on existing runs                                                     |
| ----------------------------------------------------- | --------------------------------------------------------------------------- |
| Edit `default`, `flips`, `role`, `skip` or `category` | None. `assertion:report` regrades them with no model call.                  |
| Reword a statement, or change `batch`                 | Only the calls that carried it are stale. They are ignored and re-run.      |
| Change an image's bytes                               | That image's calls are stale.                                               |
| Change the library's `check()` prompt                 | Calls are marked outdated: still graded, flagged in the report. Not re-run. |

The last row is deliberate. The benchmark this one replaces hashed the library's
fully built prompt, so a one-line wording change there retired every stored run.
Here a prompt change only labels the affected calls. Each call also records the
library version that made it, but a new version alone flags nothing. Pass `--refresh-outdated`
to re-run them when you want the leaderboard to describe the current build.

A series with missing cells is shown as partial and left unranked.

## Flags

`pnpm assertion:run`:

| Flag                     | Meaning                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| `--dataset <id>`         | Dataset id or path. Defaults to `golden`; `BENCH_DATASET` is ignored.         |
| `--models a,b`           | Run these models instead of the roster in `assertion.config.ts`.              |
| `--images a.png,b.png`   | Restrict to these images.                                                     |
| `--track a,b`            | Any of `batched`, `verdict`, `single`. All three by default.                  |
| `--reps <n>`             | Reps for the batched and verdict tracks.                                      |
| `--single-reps <n>`      | Reps for the single track.                                                    |
| `--effort`, `--fidelity` | Reasoning effort and image fidelity. Non-default values get their own series. |
| `--concurrency <n>`      | Concurrent cells per provider.                                                |
| `--refresh-outdated`     | Also re-run calls made under an older `check()` prompt.                       |
| `--dry-run`              | Print what would run and the estimated cost, then stop. Needs no API key.     |
| `--force`                | Re-run everything.                                                            |
| `--yes`                  | Skip the cost confirmation.                                                   |

A sweep is resumable: finished calls are skipped, and a failed call is retried on
the next run without redoing the other calls in its record.

`pnpm assertion:report` takes `--dataset` and `--models`.

## Output

```
bench/results/<dataset>/assertion/
  runs/<model>/<image>/<track>-rep_<n>.json   one record per cell, holding its calls
  scores.json                                 graded results, compact; the published report is built from this
  RESULTS.md
  report.html
```

`scores.json` is committed because the Pages build cannot see `runs/`. It packs
each cell's reps into a short string and keeps reasoning only for wrong answers,
so it stays small.

## Limits

- One screen. Every `golden` image is the same home feed, so the results say how
  models handle these claims on this layout, not in general.
- One clean image. The page verdict's behaviour on a defect-free screen rests on
  a single screenshot, which is why it is reported as a count.
- Seventeen defects. More clean and defect images are the only way to tighten
  the intervals; more reps do not help, because reps mostly agree.
