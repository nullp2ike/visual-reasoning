import { defectImages } from "./ground-truth.js";
import { isComplete } from "./metrics.js";
import { buildDefectGrid, buildPivot, buildSkips } from "./pivot.js";
import { money, num, pct, pctInterval, points, verdictText } from "./format.js";
import { CATEGORIES, type Scores, type SeriesMetrics } from "./types.js";

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export interface AssertionReportOptions {
  /** Path from the page to the directory holding the screenshots. Defaults to `.`. */
  imageBase?: string;
  /** Links shown under the title, e.g. to the defect discovery report on the same site. */
  links?: readonly { label: string; href: string }[];
}

/** Colour class for "correct of total": all, none, or the model disagreeing with itself. */
function shade(correct: number, total: number): string {
  if (total === 0) return "c-na";
  if (correct === total) return "c-all";
  return correct === 0 ? "c-none" : "c-mixed";
}

function row(cells: readonly string[], tag: "td" | "th" = "td"): string {
  return `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join("")}</tr>`;
}

function leaderboardRow(m: SeriesMetrics): string {
  const tier =
    m.tier === null
      ? '<span class="tier t-none">partial</span>'
      : `<span class="tier">${m.tier}</span>`;
  return row([
    tier,
    `<b>${escapeHtml(m.series)}</b><div class="sub">${escapeHtml(m.provider)} · ${escapeHtml(m.reasoningEffort)}</div>`,
    `<b>${escapeHtml(pctInterval(m.score, m.scoreLow, m.scoreHigh))}</b>`,
    escapeHtml(pctInterval(m.defectDetection, m.defectDetectionLow, m.defectDetectionHigh)),
    pct(m.baselineAccuracy),
    pct(m.falsePassRateDefects),
    pct(m.falseFailRate),
    pct(m.flipFlakiness),
    escapeHtml(verdictText(m)),
    pct(m.nearMissAccuracy),
    num(m.latencyMedianSeconds, 1, "s"),
    money(m.meanCostPerCall, 4),
    money(m.totalCost, 2),
    m.failedCalls ? String(m.failedCalls) : "",
    m.invalidCalls ? String(m.invalidCalls) : "",
  ]);
}

/**
 * Build the self-contained assertion report. Everything is rendered here from
 * the scores file; the inline script only opens and closes the drill-downs.
 * Screenshots are linked through `imageBase`, never inlined, so the page stays
 * small and no dataset name is baked into it.
 */
export function buildAssertionReportHtml(
  scores: Scores,
  options: AssertionReportOptions = {},
): string {
  const { bank } = scores;
  const series = scores.series.map((m) => m.series);
  const grid = buildDefectGrid(scores);
  const pivot = buildPivot(scores);
  const skips = buildSkips(scores);
  const defects = defectImages(bank).length;
  const payload = {
    imageBase: (options.imageBase ?? ".").replace(/\/+$/, ""),
    series,
    grid,
    pivot,
  };
  // "</script>" inside the JSON would end the script block early.
  const json = JSON.stringify(payload).replace(/</g, "\\u003c");

  const links = (options.links ?? [])
    .map((l) => `<a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`)
    .join(" · ");

  const notices: string[] = [];
  if (scores.staleCalls > 0) {
    notices.push(
      `<b>${scores.staleCalls} stale call(s) ignored.</b> The statements or images changed since they were made. Re-run <code>pnpm assertion:run</code>.`,
    );
  }
  const outdated = scores.series.filter((m) => m.outdatedCalls > 0);
  if (outdated.length > 0) {
    notices.push(
      `<b>Calls made under an older <code>check()</code> prompt are included</b> for ${outdated.map((m) => `${escapeHtml(m.series)} (${m.outdatedCalls})`).join(", ")}. Re-run with <code>--refresh-outdated</code> to replace them.`,
    );
  }
  const partial = scores.series.filter((m) => !isComplete(m));
  if (partial.length > 0) {
    notices.push(
      `<b>Partial series, shown but not ranked:</b> ${partial.map((m) => `${escapeHtml(m.series)} (${pct(m.coverage)} of cells)`).join(", ")}.`,
    );
  }

  const seriesHeads = series.map((s) => `<th>${escapeHtml(s)}</th>`).join("");

  let lastImage = "";
  const gridRows = grid
    .map((r, index) => {
      const head =
        r.filename === lastImage
          ? ""
          : `<tr class="imghead"><td colspan="${2 + series.length}">${escapeHtml(r.filename)}</td></tr>`;
      lastImage = r.filename;
      const cells = series
        .map((s, seriesIndex) => {
          const c = r.cells[s];
          if (!c || c.total === 0) return '<td class="c-na">–</td>';
          return `<td class="cell ${shade(c.correct, c.total)}" data-grid="${index}" data-series="${seriesIndex}">${c.correct}/${c.total}</td>`;
        })
        .join("");
      const expected = r.expected
        ? '<span class="badge b-pass">pass</span>'
        : '<span class="badge b-fail">fail</span>';
      return `${head}<tr><td>${escapeHtml(r.statement)}</td><td>${expected}</td>${cells}</tr>`;
    })
    .join("");

  const pivotRows = pivot
    .map((r, index) => {
      const cells = series
        .map((s, seriesIndex) => {
          const c = r.cells[s];
          if (!c || c.files === 0) return '<td class="c-na">–</td>';
          return `<td class="cell ${shade(c.files - c.wrongFiles, c.files)}" data-pivot="${index}" data-series="${seriesIndex}">${c.wrongFiles}/${c.files}</td>`;
        })
        .join("");
      return `<tr><td>${escapeHtml(r.statement)}</td><td>${escapeHtml(r.category)}</td>${cells}</tr>`;
    })
    .join("");

  const usedCategories = CATEGORIES.filter((c) =>
    scores.series.some((m) => m.categories[c] !== undefined),
  );
  const categoryRows = usedCategories
    .map((category) =>
      row([
        escapeHtml(category),
        ...scores.series.map((m) => {
          const c = m.categories[category];
          return c === undefined ? "–" : `${c.caught} of ${c.total}`;
        }),
      ]),
    )
    .join("");

  const withSingle = scores.series.filter((m) => m.singleDefectDetection !== null);
  const batchingRows = withSingle
    .map((m) =>
      row([
        escapeHtml(m.series),
        pct(m.singleDefectDetection),
        pct(m.batchedDefectDetectionMatched),
        points(m.singleDefectDetection, m.batchedDefectDetectionMatched),
        pct(m.singleBaselineAccuracy),
        pct(m.batchedBaselineAccuracyMatched),
        points(m.singleBaselineAccuracy, m.batchedBaselineAccuracyMatched),
      ]),
    )
    .join("");

  const confidenceRows = scores.series
    .map((m) =>
      row([
        escapeHtml(m.series),
        pct(m.highConfidenceShare),
        pct(m.accuracyHighConfidence),
        pct(m.accuracyOtherConfidence),
        pct(m.wrongAnswersHighConfidenceShare),
      ]),
    )
    .join("");

  const skipRows = skips
    .map((r) =>
      row([
        escapeHtml(r.statement),
        escapeHtml(r.filename),
        escapeHtml(r.reason),
        ...series.map((s) => {
          const c = r.cells[s];
          return !c || c.total === 0 ? "–" : `${c.passes}/${c.total} pass`;
        }),
      ]),
    )
    .join("");

  const referenceRows = scores.references
    .map(
      (r) =>
        `<tr class="ref" title="${escapeHtml(r.description)}">${[
          "",
          `<i>${escapeHtml(r.label)}</i><div class="sub">${escapeHtml(r.description)}</div>`,
          pct(r.score),
          pct(r.defectDetection),
          pct(r.baselineAccuracy),
          pct(r.falsePassRateDefects),
          pct(r.falseFailRate),
          ...Array.from({ length: 8 }, () => ""),
        ]
          .map((c) => `<td>${c}</td>`)
          .join("")}</tr>`,
    )
    .join("");

  const empty = '<p class="empty">No graded runs.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Assertion accuracy benchmark — ${escapeHtml(scores.dataset)}</title>
<style>
  :root { --ok:#15803d; --bad:#b91c1c; --muted:#6b7280; --line:#e5e7eb; --accent:#1d4ed8; }
  * { box-sizing: border-box; }
  body { font:14px/1.5 -apple-system,"Segoe UI",Roboto,sans-serif; margin:0; color:#111827; background:#fafafa; }
  main { max-width:1400px; margin:0 auto; padding:24px; }
  h1 { font-size:22px; margin-bottom:4px; } h2 { font-size:18px; margin-top:34px; } h3 { font-size:15px; margin:0 0 6px; }
  .meta { color:var(--muted); font-size:12px; margin-bottom:10px; }
  code { background:#e0e7ff; padding:1px 4px; border-radius:3px; }
  #about { max-width:900px; background:#eef2ff; border:1px solid #c7d2fe; border-radius:8px; padding:12px 18px; margin:12px 0; }
  #about p { margin:6px 0; }
  .warn { background:#fef3c7; border:1px solid #fcd34d; color:#78350f; border-radius:6px; padding:8px 12px; margin:10px 0; max-width:900px; }
  .scroll { overflow-x:auto; }
  table { border-collapse:collapse; width:100%; background:#fff; }
  th,td { border:1px solid var(--line); padding:6px 10px; text-align:right; white-space:nowrap; }
  th { background:#f3f4f6; }
  th:first-child, td:first-child { text-align:left; }
  #leaderboard td:nth-child(2), #leaderboard th:nth-child(2) { text-align:left; }
  .sub { color:var(--muted); font-size:11px; font-weight:400; white-space:normal; }
  .tier { display:inline-block; min-width:22px; text-align:center; background:#1d4ed8; color:#fff; border-radius:10px; padding:0 7px; font-weight:600; }
  .tier.t-none { background:#9ca3af; }
  tr.ref td { color:var(--muted); background:#f9fafb; }
  .wide td:first-child { white-space:normal; min-width:260px; max-width:520px; }
  tr.imghead td { background:#eef2ff; font-weight:600; color:#3730a3; }
  td.cell { cursor:pointer; font-variant-numeric:tabular-nums; }
  td.cell:hover, td.cell.open { outline:2px solid var(--accent); outline-offset:-2px; }
  .c-all { background:#dcfce7; color:#14532d; }
  .c-none { background:#fee2e2; color:#7f1d1d; }
  .c-mixed { background:#fef9c3; color:#713f12; font-weight:600; }
  .c-na { background:#f9fafb; color:var(--muted); }
  .badge { display:inline-block; font-size:10px; font-weight:600; text-transform:uppercase; border-radius:3px; padding:0 5px; }
  .b-pass { background:#dcfce7; color:#14532d; } .b-fail { background:#fee2e2; color:#7f1d1d; }
  .legend { font-size:12px; color:var(--muted); margin:6px 0 12px; max-width:900px; }
  .legend span { display:inline-block; border-radius:3px; padding:1px 7px; margin-right:6px; }
  tr.detail td { text-align:left; white-space:normal; background:#f8fafc; padding:14px 18px; }
  .exp { display:flex; gap:18px; align-items:flex-start; }
  .exp-main { flex:1 1 auto; min-width:0; }
  .exp-shot { flex:0 0 280px; }
  .exp-shot img { width:100%; border:1px solid var(--line); border-radius:4px; background:#fff; display:block; }
  .exp-shot .cap { color:var(--muted); font-size:12px; margin-top:6px; word-break:break-all; }
  @media (max-width:760px){ .exp{flex-direction:column-reverse;} .exp-shot{flex-basis:auto;width:100%;max-width:320px;} }
  .rep { border:1px solid var(--line); border-radius:6px; background:#fff; padding:8px 12px; margin:8px 0; }
  .rep .hdr { font-weight:600; margin-bottom:2px; }
  .empty { color:var(--muted); font-style:italic; }
</style>
</head>
<body>
<main>
<h1>Assertion accuracy benchmark</h1>
<div class="meta">Dataset <code>${escapeHtml(scores.dataset)}</code> · ${bank.images.length} image(s), ${defects} with one seeded defect ·
  ${bank.statements.length} statement(s), bank revision ${bank.revision} · ${series.length} model(s) ·
  visual-ai-assertions ${escapeHtml(scores.libraryVersion)} · generated ${escapeHtml(scores.generatedAt)}</div>
${links ? `<div class="meta">${links}</div>` : ""}

<section id="about">
  <p><b>Given an explicit claim about a screenshot, does the model confirm or reject it correctly?</b>
  Each model receives statements such as &ldquo;The promotional banner contains an Order now button&rdquo;
  through <code>check()</code> and answers pass or fail to each. The answer is compared with the ground truth, so there is no judge.</p>
  <p>The same statements are sent for every image. Only their truth differs: each defect image changes the
  answer to one or two of them. <b>Defect detection</b> looks at exactly those statements, because an accuracy
  over all of them is dominated by the ones no defect touches.</p>
  <p><b>Read the tiers, not the order.</b> Each image carries one defect and repeats of a call mostly agree, so the
  ranking rests on ${defects} independent observations. A tier is its best model plus every model that cannot be told
  apart from it: scored on the same resampled images, the gap between them is not reliably above zero.</p>
</section>
${notices.map((n) => `<div class="warn">${n}</div>`).join("\n")}

<h2>Leaderboard</h2>
${
  series.length === 0
    ? empty
    : `<div class="scroll"><table id="leaderboard"><thead>${row(
        [
          "Tier",
          "Model",
          "Score",
          "Defect detection",
          "Baseline acc.",
          "False pass (defects)",
          "False fail",
          "Flip flakiness",
          "Page verdict",
          "Near-miss",
          "Latency med",
          "Cost/call",
          "Total",
          "Failed",
          "Invalid",
        ],
        "th",
      )}</thead><tbody>${scores.series.map(leaderboardRow).join("")}${referenceRows}</tbody></table></div>
<div class="legend">
  <b>Score</b> is the mean of defect detection and baseline accuracy; brackets are each model&rsquo;s own 95% interval from resampling images.
  <b>Defect detection</b>: per defect image, the share of the statements its defect flips that were answered correctly.
  <b>Baseline acc.</b>: accuracy on statements the image&rsquo;s defect does not touch.
  <b>False pass (defects)</b>: statements a defect makes false, answered pass &mdash; a test going green when it should fail.
  <b>False fail</b>: true statements answered fail.
  <b>Page verdict</b>: &ldquo;This screen has no visual defects&rdquo;, sent on its own; the rate is over defect images, the clean control is a raw count.
  Rows in grey are models that never look at the image.
</div>`
}

<h2>Defect grid</h2>
<div class="legend">
  <span class="c-all">5/5</span>correct in every rep
  <span class="c-mixed">3/5</span>the model disagreed with itself
  <span class="c-none">0/5</span>wrong in every rep.
  Each row is a statement whose truth the image&rsquo;s defect changes. Click a cell for the reasoning behind wrong answers.
</div>
${
  grid.length === 0
    ? empty
    : `<div class="scroll"><table id="grid" class="wide"><thead><tr><th>Statement</th><th>Correct answer</th>${seriesHeads}</tr></thead><tbody>${gridRows}</tbody></table></div>`
}

<h2>Defects caught by category</h2>
<div class="legend">Defect-flipped statements answered correctly in most reps, of those in the category. Counts, not percentages: a category holds only a few defects.</div>
${
  categoryRows === ""
    ? empty
    : `<div class="scroll"><table id="categories"><thead><tr><th>Category</th>${seriesHeads}</tr></thead><tbody>${categoryRows}</tbody></table></div>`
}

<h2>Batched vs one statement per call</h2>
<div class="legend">The same (image, statement) pairs asked alone and as part of a batch. A positive difference means the model did better when the statement was the only one in the call.</div>
${
  batchingRows === ""
    ? '<p class="empty">The single-statement track has not run.</p>'
    : `<div class="scroll"><table id="batching"><thead>${row(
        [
          "Model",
          "Defect statements: alone",
          "in a batch",
          "Difference",
          "Unaffected statements: alone",
          "in a batch",
          "Difference",
        ],
        "th",
      )}</thead><tbody>${batchingRows}</tbody></table></div>`
}

<h2>Confidence</h2>
<div class="legend">Whether the confidence a model attaches to an answer tells you anything. A model whose wrong answers are mostly marked &ldquo;high&rdquo; gives no warning before it is wrong.</div>
${
  confidenceRows === ""
    ? empty
    : `<div class="scroll"><table id="confidence"><thead>${row(
        [
          "Model",
          "Answers marked &ldquo;high&rdquo;",
          "Accuracy when &ldquo;high&rdquo;",
          "Accuracy otherwise",
          "Wrong answers marked &ldquo;high&rdquo;",
        ],
        "th",
      )}</thead><tbody>${confidenceRows}</tbody></table></div>`
}

<h2>Per-statement audit</h2>
<div class="legend">Cell: images where at least one rep answered wrongly / images where no defect touches the statement. Worst first.
  A statement several models get wrong on many unaffected images is badly worded. Click a cell to list the images.</div>
${
  series.length === 0
    ? empty
    : `<div class="scroll"><table id="pivot" class="wide"><thead><tr><th>Statement</th><th>Category</th>${seriesHeads}</tr></thead><tbody>${pivotRows}</tbody></table></div>`
}

<h2>Skipped cells</h2>
${
  skipRows === ""
    ? '<p class="empty">The bank grades every statement on every image.</p>'
    : `<div class="legend">Statements the bank does not grade on an image because the claim is ambiguous there. They are still sent, so every image gets the same bank, but their answers count nowhere.</div>
<div class="scroll"><table id="skips" class="wide"><thead><tr><th>Statement</th><th>Image</th><th>Why it is not graded</th>${seriesHeads}</tr></thead><tbody>${skipRows}</tbody></table></div>`
}
</main>

<script id="data" type="application/json">${json}</script>
<script>
const DATA = JSON.parse(document.getElementById("data").textContent);
const esc = t => String(t ?? "").replace(/[&<>"]/g, ch => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[ch]));

/** Close any open drill-down; open this cell's unless it was the one already open. */
function toggleDetail(td, buildHtml) {
  const wasOpen = td.classList.contains("open");
  document.querySelectorAll("tr.detail").forEach(r => r.remove());
  document.querySelectorAll("td.cell.open").forEach(c => c.classList.remove("open"));
  if (wasOpen) return;
  td.classList.add("open");
  const tr = td.closest("tr");
  const detail = document.createElement("tr");
  detail.className = "detail";
  const cell = document.createElement("td");
  cell.colSpan = tr.children.length;
  cell.innerHTML = buildHtml();
  detail.appendChild(cell);
  tr.after(detail);
}
function shotHtml(filename) {
  return '<div class="exp-shot"><img src="' + esc(DATA.imageBase + "/" + filename) + '" alt="' + esc(filename) +
    '"><div class="cap">' + esc(filename) + "</div></div>";
}

document.addEventListener("click", ev => {
  const td = ev.target.closest("td.cell");
  if (!td) return;
  const series = DATA.series[Number(td.dataset.series)];
  if (td.dataset.grid !== undefined) {
    toggleDetail(td, () => {
      const row = DATA.grid[Number(td.dataset.grid)];
      const cell = row.cells[series];
      const body = cell.wrong.length === 0
        ? '<div class="empty">Correct in all ' + cell.total + " rep(s).</div>"
        : cell.wrong.map(w => '<div class="rep"><div class="hdr">rep ' + w.rep + " · answered " +
            (row.expected ? "fail" : "pass") + ", should be " + (row.expected ? "pass" : "fail") +
            '</div><div>' + esc(w.why) + "</div></div>").join("") +
          (cell.total - cell.correct > cell.wrong.length
            ? '<div class="meta">Reasoning is kept for the first ' + cell.wrong.length + " wrong answer(s) only.</div>" : "");
      return '<div class="exp"><div class="exp-main"><h3>' + esc(row.statement) + '</h3><div class="meta">' +
        esc(series) + " · " + cell.correct + "/" + cell.total + " correct</div>" + body + "</div>" +
        shotHtml(row.filename) + "</div>";
    });
  } else if (td.dataset.pivot !== undefined) {
    toggleDetail(td, () => {
      const row = DATA.pivot[Number(td.dataset.pivot)];
      const cell = row.cells[series];
      const body = cell.failing.length === 0
        ? '<div class="empty">Correct in every rep, on every unaffected image.</div>'
        : cell.failing.map(f => '<div class="rep"><div class="hdr">' + esc(f.filename) + "</div><div>" +
            f.correct + "/" + f.total + " reps correct</div></div>").join("");
      return '<div class="exp"><div class="exp-main"><h3>' + esc(row.statement) + '</h3><div class="meta">' +
        esc(series) + "</div>" + body + "</div></div>";
    });
  }
});
</script>
</body>
</html>
`;
}
