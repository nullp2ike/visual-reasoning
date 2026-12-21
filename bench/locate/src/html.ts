import { money, num, pct, pctInterval, points } from "../../assertion/src/format.js";
import { plannedCells } from "./ground-truth.js";
import { isComplete, leaderboardSeries, ranks } from "./metrics.js";
import { buildConventionComparison, buildGrid } from "./pivot.js";
import { KINDS, type Scores, type SeriesMetrics } from "./types.js";

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export interface LocateReportOptions {
  /** Path from the page to the directory holding the screenshots. Defaults to `.`. */
  imageBase?: string;
  /** Links shown under the title, e.g. to the other benchmarks on the same site. */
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

function seriesCell(m: SeriesMetrics): string {
  return `<b>${escapeHtml(m.series)}</b><div class="sub">${escapeHtml(m.provider)} · ${escapeHtml(m.reasoningEffort)}</div>`;
}

function leaderboardRow(m: SeriesMetrics, rank: string): string {
  const badge =
    rank === "partial"
      ? '<span class="rank r-none">partial</span>'
      : `<span class="rank">${rank}</span>`;
  return row([
    badge,
    seriesCell(m),
    `<b>${escapeHtml(pctInterval(m.hitRate, m.hitRateLow, m.hitRateHigh))}</b>`,
    pct(m.falseClickRate),
    pct(m.falseNotFoundRate),
    pct(m.hitRateControl),
    pct(m.hitRateDefect),
    pct(m.flakiness),
    num(m.meanCentreOffset, 2),
    num(m.medianMissDistance, 0, " px"),
    num(m.latencyMedianSeconds, 1, "s"),
    money(m.meanCostPerCall, 4),
    money(m.totalCost, 2),
    m.failedCalls ? String(m.failedCalls) : "",
  ]);
}

/**
 * Build the self-contained location report. Tables are rendered here from the
 * scores file; the inline script only draws the drill-down, where a cell's
 * candidate points are laid over the screenshot. Screenshots are linked
 * through `imageBase`, never inlined.
 */
export function buildLocateReportHtml(scores: Scores, options: LocateReportOptions = {}): string {
  const { bank } = scores;
  const board = leaderboardSeries(scores);
  const rank = ranks(board);
  const series = scores.series.map((m) => m.series);
  const grid = buildGrid(scores);
  const conventions = buildConventionComparison(scores);
  const planned = plannedCells(bank);
  const absent = planned.filter((c) => c.boxes.length === 0).length;

  const payload = {
    imageBase: (options.imageBase ?? ".").replace(/\/+$/, ""),
    series,
    sizes: scores.imageSizes,
    grid: grid.map((r) => ({
      d: r.description,
      f: r.filename,
      n: r.note,
      b: r.boxes.map((b) => [b.x, b.y, b.width, b.height]),
      c: Object.fromEntries(
        series.flatMap((s, index) => {
          const c = r.cells[s];
          return c ? [[index, c.reps]] : [];
        }),
      ),
    })),
  };
  // "</script>" inside the JSON would end the script block early.
  const json = JSON.stringify(payload).replace(/</g, "\\u003c");

  const links = (options.links ?? [])
    .map((l) => `<a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`)
    .join(" · ");

  const notices: string[] = [];
  if (scores.staleCalls > 0) {
    notices.push(
      `<b>${scores.staleCalls} stale call(s) ignored.</b> The descriptions or images changed since they were made. Re-run <code>pnpm locate:run</code>.`,
    );
  }
  const outdated = scores.series.filter((m) => m.outdatedCalls > 0);
  if (outdated.length > 0) {
    notices.push(
      `<b>Calls made under an older <code>locate()</code> prompt are included</b> for ${outdated.map((m) => `${escapeHtml(m.series)} (${m.outdatedCalls})`).join(", ")}. Re-run with <code>--refresh-outdated</code> to replace them.`,
    );
  }
  const partial = board.filter((m) => !isComplete(m));
  if (partial.length > 0) {
    notices.push(
      `<b>Partial series, shown but not ranked:</b> ${partial.map((m) => `${escapeHtml(m.series)} (${pct(m.coverage)} of pairs)`).join(", ")}.`,
    );
  }

  const kindRows = board
    .map((m) =>
      row([
        escapeHtml(m.series),
        ...KINDS.map((k) => {
          const kind = m.kinds[k];
          return kind === undefined || kind.cells === 0
            ? "–"
            : `${pct(kind.hitRate)} <span class="sub">(${kind.cells})</span>`;
        }),
      ]),
    )
    .join("");

  const listRows = board
    .map((m) =>
      row([
        escapeHtml(m.series),
        pct(m.completeness),
        pct(m.exactListRate),
        pct(m.tieOrderRate),
        pct(m.spuriousRate),
      ]),
    )
    .join("");

  const conventionRows = conventions
    .map((r) =>
      row([
        escapeHtml(r.label),
        String(r.cells),
        pct(r.normalizedHitRate),
        pct(r.pixelsHitRate),
        points(r.pixelsHitRate, r.normalizedHitRate),
        pct(r.normalizedFalseClickRate),
        pct(r.pixelsFalseClickRate),
      ]),
    )
    .join("");

  const seriesHeads = series.map((s) => `<th>${escapeHtml(s)}</th>`).join("");
  let lastImage = "";
  const gridRows = grid
    .map((r, index) => {
      const head =
        r.filename === lastImage
          ? ""
          : `<tr class="imghead"><td colspan="${3 + series.length}">${escapeHtml(r.filename)}</td></tr>`;
      lastImage = r.filename;
      const cells = series
        .map((s, seriesIndex) => {
          const c = r.cells[s];
          if (!c || c.total === 0) return '<td class="c-na">–</td>';
          return `<td class="cell ${shade(c.correct, c.total)}" data-grid="${index}" data-series="${seriesIndex}">${c.correct}/${c.total}</td>`;
        })
        .join("");
      const expected =
        r.boxes.length === 0
          ? '<span class="badge b-absent">absent</span>'
          : r.boxes.length === 1
            ? "1"
            : String(r.boxes.length);
      return `${head}<tr><td>${escapeHtml(r.description)}</td><td>${escapeHtml(r.kind)}</td><td>${expected}</td>${cells}</tr>`;
    })
    .join("");

  const empty = '<p class="empty">No graded runs.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Element location benchmark — ${escapeHtml(scores.dataset)}</title>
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
  .rank { display:inline-block; min-width:22px; text-align:center; background:#1d4ed8; color:#fff; border-radius:10px; padding:0 7px; font-weight:600; }
  .rank.r-none { background:#9ca3af; }
  .wide td:first-child { white-space:normal; min-width:260px; max-width:520px; }
  tr.imghead td { background:#eef2ff; font-weight:600; color:#3730a3; }
  td.cell { cursor:pointer; font-variant-numeric:tabular-nums; }
  td.cell:hover, td.cell.open { outline:2px solid var(--accent); outline-offset:-2px; }
  .c-all { background:#dcfce7; color:#14532d; }
  .c-none { background:#fee2e2; color:#7f1d1d; }
  .c-mixed { background:#fef9c3; color:#713f12; font-weight:600; }
  .c-na { background:#f9fafb; color:var(--muted); }
  .badge { display:inline-block; font-size:10px; font-weight:600; text-transform:uppercase; border-radius:3px; padding:0 5px; }
  .b-absent { background:#e5e7eb; color:#374151; }
  .legend { font-size:12px; color:var(--muted); margin:6px 0 12px; max-width:900px; }
  .legend span { display:inline-block; border-radius:3px; padding:1px 7px; margin-right:6px; }
  tr.detail td { text-align:left; white-space:normal; background:#f8fafc; padding:14px 18px; }
  .exp { display:flex; gap:18px; align-items:flex-start; }
  .exp-main { flex:1 1 auto; min-width:0; }
  .exp-shot { flex:0 0 340px; }
  .shot { position:relative; border:1px solid var(--line); border-radius:4px; overflow:hidden; background:#fff; }
  .shot img { width:100%; display:block; }
  .shot svg { position:absolute; inset:0; width:100%; height:100%; }
  .exp-shot .cap { color:var(--muted); font-size:12px; margin-top:6px; word-break:break-all; }
  @media (max-width:760px){ .exp{flex-direction:column-reverse;} .exp-shot{flex-basis:auto;width:100%;max-width:340px;} }
  .rep { border:1px solid var(--line); border-radius:6px; background:#fff; padding:8px 12px; margin:8px 0; }
  .rep .hdr { font-weight:600; margin-bottom:2px; }
  .rep .ok { color:var(--ok); } .rep .bad { color:var(--bad); }
  .empty { color:var(--muted); font-style:italic; }
</style>
</head>
<body>
<main>
<h1>Element location benchmark</h1>
<div class="meta">Dataset <code>${escapeHtml(scores.dataset)}</code> · ${bank.targets.length} target description(s) over ${bank.images.length} image(s) ·
  ${planned.length} (target, image) pair(s), ${absent} with the element absent · bank revision ${bank.revision} · ${series.length} series ·
  visual-ai-assertions ${escapeHtml(scores.libraryVersion)} · generated ${escapeHtml(scores.generatedAt)}</div>
${links ? `<div class="meta">${links}</div>` : ""}

<section id="about">
  <p><b>Given a description of an element, does the model click the right place?</b>
  Each model receives a screenshot and a description such as &ldquo;The Order now button&rdquo; through
  <code>locate()</code> and returns the points it would click, best candidate first. A call is a hit when its
  first point lands inside the element&rsquo;s clickable region. A person drew those regions by hand, so there is no judge.</p>
  <p>Some descriptions name an element that is <b>not on the screen</b>. The right answer there is no point at all,
  and answering anyway is a <b>false click</b>. It is reported beside the hit rate, never folded into it:
  a model can raise its hit rate by always answering.</p>
  <p>Every screenshot here is one mobile layout, clean or with one seeded defect. Read the results as how well a
  model locates elements on this screen, not on any screen.</p>
</section>
${notices.map((n) => `<div class="warn">${n}</div>`).join("\n")}

<h2>Leaderboard</h2>
${
  board.length === 0
    ? '<p class="empty">No graded runs in a provider&rsquo;s default coordinate convention.</p>'
    : `<div class="scroll"><table id="leaderboard"><thead>${row(
        [
          "#",
          "Model · convention",
          "Hit rate",
          "False click",
          "False not-found",
          "Hit: control",
          "Hit: defect images",
          "Flaky",
          "Centre offset",
          "Median miss",
          "Latency med",
          "Cost/call",
          "Total",
          "Failed",
        ],
        "th",
      )}</thead><tbody>${board.map((m, i) => leaderboardRow(m, rank[i] ?? "")).join("")}</tbody></table></div>
<div class="legend">
  Each model appears in the coordinate convention <code>locate()</code> uses for its provider.
  <b>Hit rate</b>: the element is on screen and the first point lands inside it, averaged over (target, image) pairs; brackets are a 95% interval from resampling those pairs.
  <b>False click</b>: the element is absent and the model returned a point anyway.
  <b>False not-found</b>: the element is on screen and the model returned nothing.
  <b>Hit: defect images</b>: screenshots whose defect moved, shrank, restyled or covered the element.
  <b>Flaky</b>: pairs where repeats of the same call disagreed.
  <b>Centre offset</b>: for hits, 0 is the centre of the region and 1 its edge.
  <b>Median miss</b>: for misses, pixels to the nearest pixel of the region.
  <b>Failed</b>: calls that errored, including coordinates outside the image; excluded from every rate.
</div>`
}

<h2>Hit rate by kind of description</h2>
<div class="legend">In brackets, the (target, image) pairs behind the rate.
  <b>text</b>: named by its visible label. <b>icon</b>: a glyph with no text. <b>disambiguation</b>: one of several look-alikes.
  <b>purpose</b>: named by what it does. <b>multi-match</b>: the description fits several elements equally, and hitting any of them first counts.</div>
${
  kindRows === ""
    ? empty
    : `<div class="scroll"><table id="kinds"><thead>${row(["Model · convention", ...KINDS], "th")}</thead><tbody>${kindRows}</tbody></table></div>`
}

<h2>Candidate lists</h2>
<div class="legend"><code>locate()</code> returns every element a description fits, best first, and equally good ones in reading order.
  <b>Completeness</b>: share of the matching elements some candidate hit.
  <b>Exact list</b>: one candidate per matching element, in order, and nothing else.
  <b>Reading order</b>: of calls that hit two or more elements, the share listing them top to bottom, then left to right.
  The first three look only at targets with several matching elements.
  <b>Spurious candidates</b>: hits that also carried a candidate landing on nothing, or a second one on the same element.</div>
${
  listRows === ""
    ? empty
    : `<div class="scroll"><table id="lists"><thead>${row(
        [
          "Model · convention",
          "Completeness",
          "Exact list",
          "Reading order",
          "Spurious candidates",
        ],
        "th",
      )}</thead><tbody>${listRows}</tbody></table></div>`
}

<h2>Coordinate conventions</h2>
<div class="legend">The same model asked to answer on a 0&ndash;1000 grid, and in pixels of the image it was sent.
  Only (target, image) pairs both runs answered are compared. A positive difference favours pixels.</div>
${
  conventionRows === ""
    ? '<p class="empty">No model has run under both conventions.</p>'
    : `<div class="scroll"><table id="conventions"><thead>${row(
        [
          "Model",
          "Pairs compared",
          "Hit rate: normalized",
          "pixels",
          "Difference",
          "False click: normalized",
          "pixels",
        ],
        "th",
      )}</thead><tbody>${conventionRows}</tbody></table></div>`
}

<h2>Per-target grid</h2>
<div class="legend">
  <span class="c-all">5/5</span>correct in every rep
  <span class="c-mixed">3/5</span>the model disagreed with itself
  <span class="c-none">0/5</span>wrong in every rep.
  Correct means a hit where the element is on screen, and no candidate where it is absent.
  <b>Expected</b> is how many elements match. Click a cell to see where the model pointed.
</div>
${
  grid.length === 0 || series.length === 0
    ? empty
    : `<div class="scroll"><table id="grid" class="wide"><thead><tr><th>Target</th><th>Kind</th><th>Expected</th>${seriesHeads}</tr></thead><tbody>${gridRows}</tbody></table></div>`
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

/** The screenshot with the matching regions outlined and every rep's candidates on top. */
function shotHtml(row, reps) {
  const size = DATA.sizes[row.f] || { width: 1000, height: 1000 };
  const unit = size.width / 100;
  const boxes = row.b.map(b => '<rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] +
    '" fill="#1d4ed8" fill-opacity="0.12" stroke="#1d4ed8" stroke-width="' + unit * 0.5 + '"/>').join("");
  const dots = reps.map(rep => rep.points.map((p, rank) => {
    const colour = rep.correct ? "#15803d" : "#b91c1c";
    return rank === 0
      ? '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + unit * 1.6 + '" fill="' + colour + '" stroke="#fff" stroke-width="' + unit * 0.5 + '"/>'
      : '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + unit * 1.3 + '" fill="#fff" fill-opacity="0.7" stroke="' + colour + '" stroke-width="' + unit * 0.5 + '"/>';
  }).join("")).join("");
  return '<div class="exp-shot"><div class="shot"><img src="' + esc(DATA.imageBase + "/" + row.f) + '" alt="' + esc(row.f) +
    '"><svg viewBox="0 0 ' + size.width + " " + size.height + '" preserveAspectRatio="none">' + boxes + dots +
    '</svg></div><div class="cap">' + esc(row.f) + " · blue: where a click counts · filled dot: first candidate · ring: later candidates</div></div>";
}

document.addEventListener("click", ev => {
  const td = ev.target.closest("td.cell");
  if (!td || td.dataset.grid === undefined) return;
  const index = Number(td.dataset.series);
  toggleDetail(td, () => {
    const row = DATA.grid[Number(td.dataset.grid)];
    const reps = row.c[index] || [];
    const absent = row.b.length === 0;
    const body = reps.map(rep => {
      const verdict = absent
        ? (rep.correct ? "returned nothing" : "false click")
        : (rep.correct ? "hit" : rep.points.length === 0 ? "returned nothing" : "miss");
      const where = rep.points.map(p => "(" + p.x + ", " + p.y + ")").join(" · ");
      return '<div class="rep"><div class="hdr">rep ' + rep.rep + ' · <span class="' + (rep.correct ? "ok" : "bad") + '">' +
        verdict + "</span>" + (where ? " · " + where : "") + "</div>" + (rep.why ? "<div>" + esc(rep.why) + "</div>" : "") + "</div>";
    }).join("");
    return '<div class="exp"><div class="exp-main"><h3>' + esc(row.d) + '</h3><div class="meta">' + esc(DATA.series[index]) +
      (absent ? " · the element is not on this screen" : " · " + row.b.length + " matching element(s)") + "</div>" +
      (row.n ? '<div class="meta">On this image: ' + esc(row.n) + "</div>" : "") + body + "</div>" + shotHtml(row, reps) + "</div>";
  });
});
</script>
</body>
</html>
`;
}
