# Element location benchmark

**The question: given a description of an element, does the model return a point
a click would land on?**

Each model is handed a screenshot and a description such as "The 'Order now'
button" through the library's [`locate()`](../../src/core/client.ts) and returns
a ranked list of candidate click points. A call is a hit when its first
candidate lands inside a region the ground truth marks as that element. There is
no judge to run, cache or calibrate: the grade is a point-in-box comparison.

## Quick start

```bash
pnpm locate:run --dry-run           # what would run, and roughly what it costs
pnpm locate:run --pilot             # compare coordinate conventions first (see below)
pnpm locate:run                     # sweep the roster in locate.config.ts
pnpm locate:report                  # grade and write the reports
```

Then read `bench/results/golden/locate/RESULTS.md`, or open `report.html` beside
it: click a cell there to see where the model pointed, drawn over the screenshot.

`points.html`, written by the same command, is the page for judging precision by
eye. Every (target, image) pair is a row and every model a column; each cell is
the screenshot zoomed in on the element, with its region outlined, its centre
marked, and every point the model returned across its repeats: a dot for a
correct first candidate, a cross for a wrong one, a ring for later candidates.
Under each crop is how many pixels the hits were from the centre and by how many
the misses missed. Filter by image, kind or model, show only the pairs a model
got wrong, and click a crop to see the whole screenshot with the model's
reasoning. The page links the screenshots rather than embedding them, so open it
where they are reachable (from the repository, or the published site).

## How it works

One call asks for one element. A target runs on the clean control and on the
defect images that move, restyle, cover or remove its element, five times each,
at the library's defaults. On `golden` that is 40 descriptions and 70 (target,
image) pairs, 350 calls per model.

`locate()` returns every element a description fits, most likely first, and
equally likely ones in reading order. The benchmark grades that list three ways:

- **The first candidate** decides hit or miss. That is the point a test would
  click.
- **An absent element** must get an empty list. Seven pairs name something that
  is not on the screen, and any candidate there is a **false click**. It is
  reported beside the hit rate and never folded into it, because a model can
  raise its hit rate by always answering.
- **The rest of the list** is scored on targets with several matching elements:
  how many of them were found, whether the list is exactly them, and whether
  ties came back in reading order.

### Coordinate conventions and the pilot

A model can be asked to answer on a 0–1000 grid (`normalized`) or in pixels of
the image it was sent (`pixels`). Which one a model is better at is an empirical
question, and `locate()` picks per provider from `PROVIDER_LOCATE_COORDINATES`
in [`src/constants.ts`](../../src/constants.ts).

```bash
pnpm locate:run --pilot             # both conventions, control image, 2 reps
```

runs every target on the control under both conventions. The report's
**Coordinate conventions** table then compares them on the pairs both answered.
Change a provider's entry only on that evidence, and re-run the sweep: the
convention is part of a series' identity (`claude-haiku-5-5 · pixels`), so runs
under the old default stay on disk and stay comparable. The leaderboard shows
each model in its provider's current default.

Pilot records are ordinary run records. A full sweep in the same convention
reuses them and runs only what is missing.

### Flags

| Flag                 | Effect                                                              |
| -------------------- | ------------------------------------------------------------------- |
| `--models a,b`       | Run these models instead of the roster                              |
| `--images a.png`     | Only these images                                                   |
| `--targets id,id`    | Only these targets                                                  |
| `--coordinates`      | `auto` (default), `normalized`, `pixels`, or a comma-separated list |
| `--pilot`            | Both conventions, control image only, `pilotRepeats` reps           |
| `--reps N`           | Repeats per (target, image)                                         |
| `--effort`           | Reasoning effort; a different one is a separate series              |
| `--fidelity`         | Image fidelity; likewise                                            |
| `--concurrency N`    | Cells in flight per provider                                        |
| `--refresh-outdated` | Also re-run calls made under an older `locate()` prompt             |
| `--force`            | Re-run everything selected                                          |
| `--dry-run`          | Print the plan and a cost estimate, call nothing                    |
| `--yes`              | Skip the confirmation prompt                                        |

### What re-runs, and what regrades for free

- **Redrawing a box, marking a target absent, changing its `kind` or a `note`**
  regrades every existing run: re-run `pnpm locate:report` only, and bump
  `revision`. Regions are looked up at grading time and never stored with a run.
- **Rewording a description** stales the calls that carried it. The next
  `pnpm locate:run` re-runs just those.
- **Changing a screenshot's bytes** stales every call on it.
- **Changing the library's `locate()` prompt** never stales a run. It marks the
  convention's calls outdated; they stay graded, the report says so, and
  `--refresh-outdated` replaces them.
- **A failed call** is retried by the next run. A model that answers with a
  coordinate outside the image fails the call (the library refuses to guess),
  and failed calls are left out of every rate rather than counted as misses.

## Reading the results

| Column              | Meaning                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| Hit rate            | Element on screen, first candidate inside it. Averaged per (target, image); 95% interval in brackets. |
| False click         | Element absent, and the model returned a candidate anyway.                                            |
| False not-found     | Element on screen, and the model returned nothing.                                                    |
| Hit: control/defect | The hit rate on the clean screenshot, and on the defect images.                                       |
| Flaky               | (target, image) pairs where repeats disagreed on hit or miss.                                         |
| Centre offset       | For hits: 0 is the centre of the region, 1 its edge.                                                  |
| Median miss         | For misses: pixels to the nearest pixel of the region.                                                |
| Completeness        | Several matching elements: share that some candidate hit.                                             |
| Exact list          | Several matching elements: one candidate each, in order, nothing else.                                |
| Reading order       | Calls that hit two or more elements: share listing them top to bottom, left to right.                 |
| Spurious candidates | Hits that also carried a candidate on nothing, or a second one on the same element.                   |

Where a description fits several elements but plainly means one (the search
field rather than the Search tab, for "where to start typing a search"), only a
first candidate on that one is a hit.

**What this does not tell you.** All 18 `golden` screenshots are one mobile
layout. A model that scores well here locates elements well on this screen; a
desktop page, a dense table or a different visual language may go differently.
The intervals describe the 63 pairs measured, not screens in general.

## Ground truth

A dataset opts in by carrying `targets.json`, the **target bank**:

```json
{
  "schemaVersion": 1,
  "revision": 1,
  "control": "00_clean_control.png",
  "images": ["00_clean_control.png", "14_misalignment.png"],
  "targets": [
    {
      "id": "see-all-popular",
      "kind": "disambiguation",
      "description": "The \"See all\" link next to the \"Popular right now\" heading",
      "boxes": [{ "x": 915, "y": 1340, "width": 132, "height": 60 }],
      "overrides": [
        {
          "file": "14_misalignment.png",
          "boxes": [{ "x": 915, "y": 1388, "width": 132, "height": 60 }],
          "note": "Everything below the carousel sits 48 px lower than on the control."
        }
      ]
    }
  ]
}
```

- **`boxes`** are the regions matching the description on the control, in
  pixels of the original screenshot. A click anywhere inside one reaches the
  element. `[]` means the element is not on the screen, and the right answer is
  an empty candidate list.
- **Box order is the expected candidate order.** A box marked `"primary": true`
  is plainly the likeliest match and the first candidate must land in it;
  primaries are listed first. Boxes without a primary are ties, listed in
  reading order (top to bottom, then left to right).
- **`overrides`** name the defect images a target is also run on. A target runs
  on the control and on these, nowhere else: the other screenshots are
  near-copies of the control and would only repeat its answer. An override
  without `boxes` keeps the control's regions (the element is where it was, and
  something around it changed); `"boxes": []` marks the element absent there.
  Every override carries a `note` saying what is different.
- **`kind`** says how the description identifies its element, and results are
  broken down by it:

  | Kind             | The description…                                  | Example                                       |
  | ---------------- | ------------------------------------------------- | --------------------------------------------- |
  | `text`           | quotes a label that is readable on screen         | The "Sushi" filter chip                       |
  | `icon`           | names a glyph that has no text of its own         | The notification bell icon                    |
  | `disambiguation` | picks one element out of several look-alikes      | The heart icon on the Tokumaru Ramen Bar card |
  | `purpose`        | says what the element does, quoting nothing       | Where to tap to see my past orders            |
  | `multi-match`    | is under-specified on purpose; every match is due | The "See all" link                            |

  Each `multi-match` target has `disambiguation` or `text` twins that single out
  one of its matches, so the pair shows whether a model reads the qualifier or
  returns everything that looks alike.

### How boxes are drawn

- Tight to the visible control: the pill of a chip or button, the circle of an
  icon button, the photo and captions of a card.
- A composite control is one box. A navigation tab covers its icon and label; the
  address selector covers its "DELIVER TO" caption, pin, address and chevron. A
  description naming one part ("the receipt icon") accepts the whole control,
  because a click on any part of it does the same thing.
- A text-only link is padded 16 px on each side. Its glyphs alone are 28 px
  tall, far smaller than the area a real link accepts a tap on.
- A box may contain a smaller control that belongs to another target (the heart
  button sits inside its restaurant card). Regions are not carved out.

### Checking it by eye

```bash
pnpm locate:overlay                 # bench/results/<dataset>/locate/overlays/
```

writes one PNG per screenshot any target runs on: the screenshot with every
region outlined and numbered, beside a legend that names the targets each number
belongs to. Truth cannot be inferred from a defect's filename, so look at the
overlay before adding or changing a target, and bump `revision` when you do.

It also writes `review.html` into the same folder, for going through the bank
one target at a time. Each (target, image) pair is a card with the description,
the region zoomed in with its centre marked, and its coordinates; clicking a
card leaves only its regions on the screenshot. Dragging on the screenshot
measures a region in screenshot pixels, ready to paste into `targets.json`. A
pair can be marked as right or as needing a fix, with a note, and **Review
notes** collects the fixes as text. Marks are kept in the browser, per dataset,
and a mark stops counting once that pair's boxes change. The page loads the
screenshots by relative path, so open it from where it was written.

Loading the bank fails, listing every problem at once, when a box falls outside
its image, two boxes of one target overlap, a primary is not listed first, an
override names an unknown image or the control, or two targets share an id or a
description.
