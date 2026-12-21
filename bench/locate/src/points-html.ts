import { median } from "../../shared/util.js";
import { escapeHtml } from "./html.js";
import { buildPointsModel, type PointsCell, type PointsRow } from "./points.js";
import { KINDS, type Scores } from "./types.js";

export interface PointsPageOptions {
  /** Path from the page to the directory holding the screenshots. Defaults to `.`. */
  imageBase?: string;
  /** Links shown under the title, e.g. back to the report this page belongs to. */
  links?: readonly { label: string; href: string }[];
}

/** On-page width of one crop, in CSS pixels. Its height follows the row's view. */
const CELL_WIDTH = 200;

// Marks are drawn on arbitrary screenshot pixels, so each carries a white ring.
// A hit and a miss differ in shape as well as colour.
const REGION = "#e6007a";
const HIT = "#0aac23";
const MISS = "#dc3c3d";
const LATER = "#1f2937";

function px(value: number | null): string {
  return value === null ? "–" : `${Math.round(value)} px`;
}

/** One mark, drawn in unit coordinates and scaled to the view; the lightbox rescales it. */
function mark(x: number, y: number, unit: number, title: string, shape: string): string {
  return `<g class="m" transform="translate(${x} ${y}) scale(${unit})"><title>${escapeHtml(title)}</title>${shape}</g>`;
}

const HIT_SHAPE = `<circle r="2.2" fill="${HIT}" stroke="#fff" stroke-width="0.8"/>`;
const MISS_SHAPE =
  `<path d="M-2 -2L2 2M2 -2L-2 2" stroke="#fff" stroke-width="2" stroke-linecap="round"/>` +
  `<path d="M-2 -2L2 2M2 -2L-2 2" stroke="${MISS}" stroke-width="1" stroke-linecap="round"/>`;
const LATER_SHAPE =
  `<circle r="1.5" fill="none" stroke="#fff" stroke-width="1.3"/>` +
  `<circle r="1.5" fill="none" stroke="${LATER}" stroke-width="0.6"/>`;
const CENTRE_SHAPE = `<path d="M-1.6 0H1.6M0 -1.6V1.6" stroke="${REGION}" stroke-width="0.35"/>`;

function cropSvg(row: PointsRow, cell: PointsCell, imageBase: string, label: string): string {
  const { view, image } = row;
  const unit = view.width / 100;
  const height = Math.round((CELL_WIDTH * view.height) / view.width);
  const absent = row.boxes.length === 0;
  const regions = row.boxes
    .map(
      (b) =>
        `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="none" stroke="${REGION}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>` +
        mark(b.x + b.width / 2, b.y + b.height / 2, unit, "centre of the element", CENTRE_SHAPE),
    )
    .join("");
  // Later candidates first, so a first candidate is never hidden under one.
  const later: string[] = [];
  const first: string[] = [];
  for (const rep of cell.reps) {
    rep.points.forEach((p, rank) => {
      const verdict =
        rank > 0 ? `candidate ${rank + 1}` : absent ? "false click" : rep.correct ? "hit" : "miss";
      const title = `rep ${rep.rep} · ${verdict} · (${p.x}, ${p.y})`;
      if (rank > 0) later.push(mark(p.x, p.y, unit, title, LATER_SHAPE));
      else first.push(mark(p.x, p.y, unit, title, rep.correct ? HIT_SHAPE : MISS_SHAPE));
    });
  }
  return (
    `<svg class="crop" role="img" aria-label="${escapeHtml(label)}" width="${CELL_WIDTH}" height="${height}" ` +
    `viewBox="${view.x} ${view.y} ${view.width} ${view.height}" data-full="0 0 ${image.width} ${image.height}">` +
    `<image href="${escapeHtml(`${imageBase}/${row.filename}`)}" width="${image.width}" height="${image.height}"/>` +
    `${regions}${later.join("")}${first.join("")}</svg>`
  );
}

/** The line under a crop: how many reps were right, and by how much they were off. */
function caption(row: PointsRow, cell: PointsCell): string {
  const all = cell.correct === cell.total;
  const status = `<span class="st ${all ? "st-ok" : cell.correct === 0 ? "st-bad" : "st-mixed"}"></span>`;
  const parts: string[] = [];
  if (row.boxes.length === 0) {
    const clicks = cell.total - cell.correct;
    parts.push(
      clicks === 0 ? `no click ${cell.total}/${cell.total}` : `false click ${clicks}/${cell.total}`,
    );
  } else {
    parts.push(`hit ${cell.correct}/${cell.total}`);
    if (cell.centrePx.length > 0) parts.push(`${px(median(cell.centrePx))} off centre`);
    if (cell.missPx.length > 0) parts.push(`missed by ${px(median(cell.missPx))}`);
  }
  if (cell.outside > 0) parts.push(`${cell.outside} outside this view`);
  return `${status}${escapeHtml(parts.join(" · "))}`;
}

/** What the lightbox lists beside the full screenshot: every rep, its points and its reasoning. */
function repList(row: PointsRow, cell: PointsCell): string {
  const absent = row.boxes.length === 0;
  return cell.reps
    .map((rep) => {
      const verdict = absent
        ? rep.correct
          ? "no click"
          : "false click"
        : rep.correct
          ? "hit"
          : rep.points.length === 0
            ? "returned nothing"
            : "miss";
      const where = rep.points.map((p) => `(${p.x}, ${p.y})`).join(" · ");
      return (
        `<div class="rep"><b>rep ${rep.rep}</b> · <span class="${rep.correct ? "ok" : "bad"}">${verdict}</span>` +
        `${where ? ` · ${where}` : ""}${rep.why ? `<div class="why">${escapeHtml(rep.why)}</div>` : ""}</div>`
      );
    })
    .join("");
}

/**
 * Build the points page: for every (target, image) pair, a zoomed crop of the
 * screenshot per series with the element's region outlined and every repeat's
 * candidate points drawn on it. It answers what the leaderboard cannot: not
 * whether a model hit, but where it pointed and how close to the centre.
 *
 * Crops are rendered here as inline SVG that references the screenshot through
 * `imageBase`. The inline script only filters rows and columns and opens a
 * crop as the whole screenshot.
 */
export function buildLocatePointsHtml(scores: Scores, options: PointsPageOptions = {}): string {
  const model = buildPointsModel(scores);
  const imageBase = (options.imageBase ?? ".").replace(/\/+$/, "");
  const links = (options.links ?? [])
    .map((l) => `<a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`)
    .join(" · ");
  const images = [...new Set(model.rows.map((r) => r.filename))];
  const kinds = KINDS.filter((k) => model.rows.some((r) => r.kind === k));

  const head = model.series
    .map(
      (s, index) =>
        `<div class="cell hd s${index}"><b>${escapeHtml(s.series)}</b>` +
        `<div class="sub">hit ${s.hits}/${s.calls} · median ${px(s.medianCentrePx)} off centre</div>` +
        `<div class="sub">90% within ${px(s.p90CentrePx)}${s.medianMissPx === null ? "" : ` · misses by ${px(s.medianMissPx)}`}</div></div>`,
    )
    .join("");

  const rows = model.rows
    .map((row) => {
      const expected =
        row.boxes.length === 0
          ? '<span class="badge">not on this screen</span>'
          : row.boxes.length > 1
            ? `<span class="badge">${row.boxes.length} matching elements</span>`
            : "";
      const cells = model.series
        .map((s, index) => {
          const cell = row.cells[index];
          if (!cell) return `<div class="cell s${index} none">not run</div>`;
          const label = `${s.series}: ${row.description} on ${row.filename}`;
          return (
            `<div class="cell s${index}" data-s="${index}" data-ok="${cell.correct === cell.total ? 1 : 0}" tabindex="0">` +
            cropSvg(row, cell, imageBase, label) +
            `<div class="cap">${caption(row, cell)}</div>` +
            `<div class="reps" hidden>${repList(row, cell)}</div></div>`
          );
        })
        .join("");
      return (
        `<div class="row" data-f="${escapeHtml(row.filename)}" data-k="${row.kind}">` +
        `<div class="lbl"><b>${escapeHtml(row.description)}</b>` +
        `<div class="sub">${row.kind} · ${escapeHtml(row.filename)}</div>${expected}` +
        `${row.note ? `<div class="sub">${escapeHtml(row.note)}</div>` : ""}</div>${cells}</div>`
      );
    })
    .join("\n");

  const seriesToggles = model.series
    .map(
      (s, index) =>
        `<label><input type="checkbox" class="f-series" value="${index}" checked> ${escapeHtml(s.series)}</label>`,
    )
    .join("");
  const hideRules = model.series
    .map((_, index) => `.hide-s${index} .s${index}{display:none}`)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Where each model pointed — ${escapeHtml(scores.dataset)}</title>
<style>
  :root { --muted:#6b7280; --line:#e5e7eb; --accent:#1d4ed8; }
  * { box-sizing:border-box; }
  body { font:14px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif; margin:0; color:#111827; background:#fafafa; }
  main { width:max-content; min-width:100%; padding:24px; }
  h1 { font-size:22px; margin:0 0 4px; }
  .meta, .sub { color:var(--muted); font-size:12px; }
  .intro { max-width:860px; margin:10px 0; position:sticky; left:24px; }
  .key { display:flex; flex-wrap:wrap; gap:6px 18px; font-size:12px; margin:10px 0; position:sticky; left:24px; max-width:860px; }
  .key span { display:inline-flex; align-items:center; gap:6px; }
  .key svg { flex:none; }
  .filters { display:flex; flex-wrap:wrap; gap:8px 16px; align-items:center; font-size:13px; background:#fff; border:1px solid var(--line);
    border-radius:8px; padding:10px 14px; margin:12px 0; max-width:calc(100vw - 48px); position:sticky; left:24px; }
  .filters label { white-space:nowrap; }
  .filters select { font:inherit; }
  .row { display:grid; grid-template-columns:260px; grid-auto-flow:column; grid-auto-columns:${CELL_WIDTH + 18}px; border-top:1px solid var(--line); }
  .row[hidden] { display:none; }
  .row.head { position:sticky; top:0; z-index:3; background:#f3f4f6; border-top:0; border-bottom:1px solid var(--line); }
  .lbl { position:sticky; left:0; z-index:2; background:#fafafa; padding:10px 12px 10px 0; }
  .row.head .lbl { background:#f3f4f6; padding-left:8px; }
  .cell { padding:9px; }
  .cell.hd { font-size:12px; }
  .cell[data-s] { cursor:zoom-in; }
  .cell[data-s]:hover .crop, .cell[data-s]:focus-visible .crop { outline:2px solid var(--accent); }
  .cell.none { color:var(--muted); font-size:12px; font-style:italic; }
  .crop { display:block; background:#fff; border:1px solid var(--line); border-radius:4px; }
  .cap { font-size:12px; margin-top:4px; }
  .st { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:5px; }
  .st-ok { background:${HIT}; } .st-bad { background:${MISS}; } .st-mixed { background:#fbb315; }
  .badge { display:inline-block; font-size:10px; font-weight:600; text-transform:uppercase; background:#e5e7eb; color:#374151; border-radius:3px; padding:0 5px; margin-top:3px; }
  .empty { color:var(--muted); font-style:italic; padding:16px 0; }
  dialog { border:0; border-radius:10px; padding:0; max-width:min(1100px,94vw); box-shadow:0 20px 60px rgba(0,0,0,.35); }
  dialog::backdrop { background:rgba(17,24,39,.6); }
  .box { display:flex; gap:18px; padding:18px; align-items:flex-start; }
  .box svg { flex:none; height:min(86vh,900px); width:auto; border:1px solid var(--line); border-radius:4px; }
  .box .side { min-width:260px; max-width:380px; max-height:min(86vh,900px); overflow:auto; }
  .box h2 { font-size:15px; margin:0 0 4px; }
  .rep { border:1px solid var(--line); border-radius:6px; padding:7px 10px; margin:8px 0; font-size:13px; }
  .rep .ok { color:#006c10; } .rep .bad { color:#b91c1c; }
  .why { color:#374151; margin-top:3px; }
  .close { font:inherit; margin-top:8px; padding:4px 12px; border:1px solid var(--line); border-radius:6px; background:#fff; cursor:pointer; }
  ${hideRules}
</style>
</head>
<body>
<main>
<h1>Where each model pointed</h1>
<div class="meta">Dataset <code>${escapeHtml(scores.dataset)}</code> · ${model.rows.length} (target, image) pair(s) · ${model.series.length} series ·
  bank revision ${scores.bank.revision} · visual-ai-assertions ${escapeHtml(scores.libraryVersion)} · generated ${escapeHtml(scores.generatedAt)}</div>
${links ? `<div class="meta">${links}</div>` : ""}
<p class="intro">Each picture is a zoomed part of the screenshot around one element, with every point a model returned for it across its repeats.
  A point counts when it lands inside the outlined region. Distances are in pixels of the original screenshot. Click a picture to see the whole screenshot and the model&rsquo;s reasoning for a miss.</p>
<div class="key">
  <span><svg width="18" height="18" viewBox="-3 -3 6 6">${HIT_SHAPE}</svg>first candidate, correct</span>
  <span><svg width="18" height="18" viewBox="-3 -3 6 6">${MISS_SHAPE}</svg>first candidate, wrong (a miss, or a click on an element that is not there)</span>
  <span><svg width="18" height="18" viewBox="-3 -3 6 6">${LATER_SHAPE}</svg>later candidate</span>
  <span><svg width="22" height="16" viewBox="0 0 22 16"><rect x="1" y="1" width="20" height="14" fill="none" stroke="${REGION}" stroke-width="1.5"/><path d="M8 8H14M11 5V11" stroke="${REGION}" stroke-width="1"/></svg>where a click counts, and its centre</span>
</div>
<div class="filters">
  <label>Image <select id="f-image"><option value="">all</option>${images.map((f) => `<option>${escapeHtml(f)}</option>`).join("")}</select></label>
  <label>Kind <select id="f-kind"><option value="">all</option>${kinds.map((k) => `<option>${k}</option>`).join("")}</select></label>
  <label><input type="checkbox" id="f-wrong"> only where a shown model was wrong</label>
  <span class="sub" id="f-count"></span>
  <span style="flex-basis:100%;height:0"></span>
  ${seriesToggles}
</div>
${
  model.series.length === 0
    ? '<p class="empty">No graded runs.</p>'
    : `<div class="row head"><div class="lbl"><b>Target</b></div>${head}</div>
${rows}
<p class="empty" id="f-none" hidden>No pair matches these filters.</p>`
}
</main>
<dialog id="zoom"><div class="box"><div id="zoom-shot"></div><div class="side"><h2 id="zoom-title"></h2><div class="sub" id="zoom-sub"></div><div id="zoom-reps"></div><button class="close" id="zoom-close">Close</button></div></div></dialog>
<script>
const rows = [...document.querySelectorAll(".row:not(.head)")];
const boxes = [...document.querySelectorAll(".f-series")];
const image = document.getElementById("f-image"), kind = document.getElementById("f-kind"), wrong = document.getElementById("f-wrong");

function applyFilters() {
  const shown = boxes.map(b => b.checked);
  shown.forEach((on, i) => document.body.classList.toggle("hide-s" + i, !on));
  let count = 0;
  for (const row of rows) {
    let ok = (!image.value || row.dataset.f === image.value) && (!kind.value || row.dataset.k === kind.value);
    if (ok && wrong.checked) {
      ok = [...row.querySelectorAll(".cell[data-s]")].some(c => shown[Number(c.dataset.s)] && c.dataset.ok === "0");
    }
    row.hidden = !ok;
    if (ok) count++;
  }
  document.getElementById("f-count").textContent = count + " of " + rows.length + " pair(s) shown";
  const none = document.getElementById("f-none");
  if (none) none.hidden = count > 0;
}
[image, kind, wrong, ...boxes].forEach(el => el.addEventListener("change", applyFilters));
applyFilters();

/** Open a crop as the whole screenshot: same marks, rescaled to the wider view. */
const dialog = document.getElementById("zoom");
function openCell(cell) {
  const svg = cell.querySelector("svg.crop").cloneNode(true);
  const full = svg.dataset.full.split(" ").map(Number);
  svg.setAttribute("viewBox", svg.dataset.full);
  svg.removeAttribute("width"); svg.removeAttribute("height");
  svg.querySelectorAll("g.m").forEach(g =>
    g.setAttribute("transform", g.getAttribute("transform").replace(/scale\\([^)]*\\)/, "scale(" + full[2] / 100 + ")")));
  const row = cell.closest(".row");
  document.getElementById("zoom-shot").replaceChildren(svg);
  document.getElementById("zoom-title").textContent = row.querySelector(".lbl b").textContent;
  document.getElementById("zoom-sub").textContent =
    document.querySelector(".row.head .s" + cell.dataset.s + " b").textContent + " · " + row.dataset.f;
  document.getElementById("zoom-reps").innerHTML = cell.querySelector(".reps").innerHTML;
  dialog.showModal();
}
document.addEventListener("click", ev => {
  if (ev.target === dialog || ev.target.id === "zoom-close") return dialog.close();
  const cell = ev.target.closest(".cell[data-s]");
  if (cell && !dialog.open) openCell(cell);
});
document.addEventListener("keydown", ev => {
  if (ev.key === "Enter" && ev.target.matches && ev.target.matches(".cell[data-s]")) openCell(ev.target);
});
</script>
</body>
</html>
`;
}
