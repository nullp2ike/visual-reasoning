import { plannedCells, type ImageSize } from "./ground-truth.js";
import { escapeHtml } from "./html.js";
import { buildOverlay, type Region } from "./overlay-svg.js";
import { viewFor, type Rect } from "./points.js";
import type { Box, Kind, TargetBank } from "./types.js";

/** One matching region of a card, with the number it carries on the screenshot. */
export interface ReviewBox {
  number: number;
  primary: boolean;
  box: Box;
}

/** One (target, image) pair to check by eye. */
export interface ReviewCard {
  id: string;
  kind: Kind;
  description: string;
  /** Why this defect image is run for the target; `null` on the control. */
  note: string | null;
  /** Matching regions in expected candidate order; empty where the element is absent. */
  boxes: ReviewBox[];
  /** The part of the screenshot to zoom on; `null` where there is nothing to zoom on. */
  view: Rect | null;
  /** Names the pair, so a review mark can be stored against it. */
  key: string;
  /** The pair's regions as text. A mark made against other regions no longer counts. */
  sig: string;
}

export interface ReviewImage {
  file: string;
  size: ImageSize;
  control: boolean;
  /** The image's distinct regions, numbered in reading order. */
  regions: Region[];
  cards: ReviewCard[];
}

export interface ReviewModel {
  images: ReviewImage[];
  targets: number;
  pairs: number;
  absent: number;
}

/**
 * Arrange a bank for review: per screenshot, its numbered regions and a card
 * for every target that runs on it. The control comes first; a screenshot no
 * target runs on is left out.
 */
export function buildReviewModel(
  bank: TargetBank,
  imageSizes: ReadonlyMap<string, ImageSize>,
): ReviewModel {
  const cells = plannedCells(bank);
  const files = [bank.control, ...bank.images.filter((file) => file !== bank.control)];
  const images: ReviewImage[] = [];
  for (const file of files) {
    const here = cells.filter((c) => c.file === file);
    if (here.length === 0) continue;
    const size = imageSizes.get(file);
    if (!size) throw new Error(`Cannot review ${file}: the size of ${file} is not known`);
    const overlay = buildOverlay(here);
    images.push({
      file,
      size,
      control: file === bank.control,
      regions: overlay.regions,
      cards: here.map((cell, index) => ({
        id: cell.target.id,
        kind: cell.target.kind,
        description: cell.target.description,
        note: cell.note,
        boxes: cell.boxes.map((b, i) => ({
          number: overlay.entries[index]?.regions[i]?.number ?? 0,
          primary: b.primary === true,
          box: b,
        })),
        view: cell.boxes.length === 0 ? null : viewFor(cell.boxes, size),
        key: `${cell.target.id}@${file}`,
        sig: cell.boxes.map((b) => `${b.x},${b.y},${b.width},${b.height}`).join(";"),
      })),
    });
  }
  return {
    images,
    targets: bank.targets.length,
    pairs: cells.length,
    absent: cells.filter((c) => c.boxes.length === 0).length,
  };
}

export interface ReviewPageInput {
  /** The dataset's id, shown on the page and used to keep its review marks apart. */
  dataset: string;
  bank: TargetBank;
  imageSizes: ReadonlyMap<string, ImageSize>;
}

export interface ReviewPageOptions {
  /** Path from the page to the directory holding the screenshots. Defaults to `.`. */
  imageBase?: string;
}

const REGION = "#e6007a";
const MEASURE = "#1d4ed8";
const OK = "#0aac23";
const FIX = "#dc3c3d";
const FONT = "Helvetica, Arial, sans-serif";

/** Badge size in units, a unit being a hundredth of the view it is drawn in. */
interface BadgeScale {
  unit: number;
  height: number;
  font: number;
}

/**
 * A region's number, beside the region rather than on it: above where there is
 * room in the view, else below, and only as a last resort over the element.
 */
function badge(number: number, box: Box, view: Rect, scale: BadgeScale): string {
  const label = String(number);
  const height = scale.height * scale.unit;
  const width = (0.55 + 0.6 * label.length) * scale.font * scale.unit;
  const y =
    box.y - height >= view.y
      ? box.y - height
      : box.y + box.height + height <= view.y + view.height
        ? box.y + box.height
        : box.y;
  const x = Math.max(view.x, Math.min(box.x, view.x + view.width - width));
  return (
    `<g class="b"><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${REGION}"/>` +
    `<text x="${x + width / 2}" y="${y + height * 0.76}" text-anchor="middle" font-family="${FONT}" ` +
    `font-size="${scale.font * scale.unit}" font-weight="700" fill="#fff">${label}</text></g>`
  );
}

function outline(box: Box): string {
  // Not filled, so the element under it stays as it is; the whole area still takes the pointer.
  return (
    `<rect class="o" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="none" ` +
    `stroke="${REGION}" stroke-width="1.5" vector-effect="non-scaling-stroke" pointer-events="all"/>`
  );
}

function area(box: Box): number {
  return box.width * box.height;
}

/** The whole screenshot with every distinct region outlined and numbered. */
function fullSvg(image: ReviewImage, imageBase: string): string {
  const { size } = image;
  const whole = { x: 0, y: 0, ...size };
  const scale = { unit: size.height / 100, height: 1.5, font: 1.15 };
  // Largest first, so a region nested in another stays on top and can be pointed at.
  const regions = [...image.regions]
    .sort((a, b) => area(b.box) - area(a.box))
    .map(
      (r) =>
        `<g class="r" data-n="${r.number}">${outline(r.box)}${badge(r.number, r.box, whole, scale)}</g>`,
    )
    .join("");
  return (
    `<svg class="full" role="img" aria-label="${escapeHtml(`${image.file} with its hit regions`)}" ` +
    `viewBox="0 0 ${size.width} ${size.height}">` +
    `<image href="${escapeHtml(`${imageBase}/${image.file}`)}" width="${size.width}" height="${size.height}"/>` +
    `${regions}<rect class="measure" width="0" height="0" fill="${MEASURE}" fill-opacity="0.12" stroke="${MEASURE}" ` +
    `stroke-width="1.5" stroke-dasharray="5 3" vector-effect="non-scaling-stroke" pointer-events="none"/></svg>`
  );
}

/** A card's picture: the screenshot zoomed on its regions, each with its centre marked. */
function cropSvg(image: ReviewImage, card: ReviewCard, view: Rect, imageBase: string): string {
  const { size } = image;
  const unit = view.width / 100;
  const scale = { unit, height: 6, font: 4.6 };
  const arm = 2 * unit;
  const regions = card.boxes
    .map(({ number, box }) => {
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      return (
        `<g class="r">${outline(box)}` +
        `<path d="M${cx - arm} ${cy}H${cx + arm}M${cx} ${cy - arm}V${cy + arm}" stroke="${REGION}" ` +
        `stroke-width="1" vector-effect="non-scaling-stroke"/>` +
        // A lone region needs no number: the card is about nothing else.
        `${card.boxes.length > 1 ? badge(number, box, view, scale) : ""}</g>`
      );
    })
    .join("");
  return (
    `<svg class="crop" role="img" aria-label="${escapeHtml(`${card.id} on ${image.file}, zoomed`)}" ` +
    `viewBox="${view.x} ${view.y} ${view.width} ${view.height}">` +
    `<image href="${escapeHtml(`${imageBase}/${image.file}`)}" width="${size.width}" height="${size.height}"/>` +
    `${regions}</svg>`
  );
}

function cardHtml(image: ReviewImage, card: ReviewCard, imageBase: string): string {
  const numbers =
    card.boxes.length === 0
      ? "absent"
      : card.boxes.map((b) => `${b.number}${b.primary ? "★" : ""}`).join(", ");
  const coords = card.boxes
    .map(({ number, primary, box }) => {
      const centre = `(${Math.round(box.x + box.width / 2)}, ${Math.round(box.y + box.height / 2)})`;
      return (
        `<li><b>${number}</b> x ${box.x} · y ${box.y} · ${box.width} × ${box.height} · centre ${centre}` +
        `${primary ? ' · <span class="star">★ first candidate must land here</span>' : ""}</li>`
      );
    })
    .join("");
  const body =
    card.view === null
      ? '<div class="absent">Not on this screen. Any click a model returns here is a false click.</div>'
      : `${cropSvg(image, card, card.view, imageBase)}<ul class="coords">${coords}</ul>`;
  return (
    `<article class="card" data-key="${escapeHtml(card.key)}" data-sig="${card.sig}" ` +
    `data-n="${card.boxes.map((b) => b.number).join(" ")}" tabindex="0">` +
    `<div class="top"><span class="nums">[${numbers}]</span> <b class="id">${escapeHtml(card.id)}</b> ` +
    `<span class="kind">${card.kind}</span><span class="state"></span></div>` +
    `<div class="desc">${escapeHtml(card.description)}</div>` +
    (card.note === null ? "" : `<div class="note">${escapeHtml(card.note)}</div>`) +
    body +
    `<div class="mark"><button type="button" data-s="ok">OK</button>` +
    `<button type="button" data-s="fix">Needs a fix</button>` +
    `<input class="memo" type="text" placeholder="What is wrong?" aria-label="What is wrong with ${escapeHtml(card.id)}" hidden></div>` +
    `</article>`
  );
}

/** A string as a JavaScript literal that cannot end the script element it sits in. */
function scriptString(text: string): string {
  return JSON.stringify(text).replaceAll("<", "\\u003c");
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Build the review page for a target bank: every screenshot with its hit
 * regions outlined, and a card per target showing the region up close with its
 * coordinates. A reviewer marks each pair as right or wrong, can drag on the
 * screenshot to read off a corrected region, and copies the result as notes.
 *
 * The page is static HTML that references the screenshots through `imageBase`.
 * Review marks live in the browser's local storage, keyed by dataset.
 */
export function buildLocateReviewHtml(
  input: ReviewPageInput,
  options: ReviewPageOptions = {},
): string {
  const model = buildReviewModel(input.bank, input.imageSizes);
  const imageBase = (options.imageBase ?? ".").replace(/\/+$/, "");

  const picker = model.images
    .map((i) => `<option value="${escapeHtml(i.file)}">${escapeHtml(i.file)}</option>`)
    .join("");
  const sections = model.images
    .map(
      (image) =>
        `<section class="shot" data-file="${escapeHtml(image.file)}" hidden>` +
        `<div class="stage">${fullSvg(image, imageBase)}</div>` +
        `<div class="cards">${image.cards.map((c) => cardHtml(image, c, imageBase)).join("\n")}</div>` +
        `</section>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hit regions — ${escapeHtml(input.dataset)}</title>
<style>
  :root { --muted:#6b7280; --line:#e5e7eb; --accent:#1d4ed8; --bar:104px; --zoom:1; }
  * { box-sizing:border-box; }
  body { font:14px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif; margin:0; color:#111827; background:#fafafa; }
  header { padding:20px 16px 8px; max-width:980px; }
  h1 { font-size:22px; margin:0 0 4px; }
  .meta, .sub { color:var(--muted); font-size:12px; }
  header p { margin:8px 0 0; }
  kbd { font:11px ui-monospace,Menlo,monospace; border:1px solid var(--line); border-bottom-width:2px; border-radius:4px; padding:0 4px; background:#fff; }
  .bar { position:sticky; top:0; z-index:5; background:#fff; border-bottom:1px solid var(--line); padding:8px 16px;
    display:flex; flex-wrap:wrap; gap:6px 14px; align-items:center; font-size:13px; }
  .bar select, .bar button, .mark button, .memo, dialog button { font:inherit; }
  .bar button, dialog button { border:1px solid var(--line); border-radius:6px; background:#fff; padding:3px 10px; cursor:pointer; }
  .bar label { white-space:nowrap; display:inline-flex; align-items:center; gap:5px; }
  .break { flex-basis:100%; height:0; }
  #pos { font:12px ui-monospace,Menlo,monospace; min-width:150px; }
  #rect { font:12px ui-monospace,Menlo,monospace; color:${MEASURE}; }
  .shot { display:grid; grid-template-columns:auto minmax(0,1fr); gap:16px; padding:16px; align-items:start; }
  .shot[hidden] { display:none; }
  .stage { position:sticky; top:calc(var(--bar) + 12px); max-height:calc(100vh - var(--bar) - 24px); max-width:58vw; overflow:auto;
    border:1px solid var(--line); border-radius:6px; background:#fff; }
  svg.full { display:block; height:calc((100vh - var(--bar) - 26px) * var(--zoom)); width:auto; cursor:crosshair; touch-action:none; user-select:none; }
  .shot.focus svg.full .r:not(.on) { opacity:.12; }
  svg.full .r.on .o { stroke-width:3; }
  .noregions .r { visibility:hidden; }
  .cards { display:grid; grid-template-columns:repeat(auto-fill,minmax(270px,1fr)); gap:12px; }
  .card { background:#fff; border:1px solid var(--line); border-left:4px solid var(--line); border-radius:6px; padding:10px 12px; cursor:pointer; scroll-margin-top:calc(var(--bar) + 16px); }
  .card.hl { background:#fdf2f8; }
  .card.sel { outline:2px solid var(--accent); outline-offset:1px; }
  .card[data-state="ok"] { border-left-color:${OK}; }
  .card[data-state="fix"] { border-left-color:${FIX}; }
  .todo .card[data-state="ok"], .todo .card[data-state="fix"] { display:none; }
  .top { display:flex; flex-wrap:wrap; gap:4px 6px; align-items:baseline; }
  .nums { font:12px ui-monospace,Menlo,monospace; color:${REGION}; font-weight:700; }
  .id { overflow-wrap:anywhere; }
  .kind { font-size:10px; font-weight:600; text-transform:uppercase; background:#e5e7eb; color:#374151; border-radius:3px; padding:0 5px; }
  .state { margin-left:auto; font-size:11px; font-weight:600; }
  .card[data-state="ok"] .state { color:#006c10; }
  .card[data-state="fix"] .state { color:#b91c1c; }
  .desc { margin:4px 0; }
  .note { font-size:12px; font-style:italic; color:#8a5a00; margin-bottom:4px; }
  .absent { font-size:12px; color:#b91c1c; border:1px dashed #f0b4b4; border-radius:4px; padding:8px; margin:6px 0; }
  svg.crop { display:block; width:100%; height:auto; background:#fff; border:1px solid var(--line); border-radius:4px; margin:6px 0; }
  .coords { list-style:none; margin:0; padding:0; font:11px/1.5 ui-monospace,Menlo,monospace; color:#374151; }
  .coords b { color:${REGION}; }
  .star { font-family:-apple-system,"Segoe UI",Roboto,sans-serif; color:#8a5a00; }
  .mark { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  .mark button { border:1px solid var(--line); border-radius:6px; background:#fff; padding:2px 10px; cursor:pointer; }
  .mark button[aria-pressed="true"][data-s="ok"] { background:#e7f7ea; border-color:${OK}; color:#006c10; font-weight:600; }
  .mark button[aria-pressed="true"][data-s="fix"] { background:#fdecec; border-color:${FIX}; color:#b91c1c; font-weight:600; }
  .memo { flex:1 1 100%; border:1px solid var(--line); border-radius:6px; padding:3px 8px; }
  dialog { border:0; border-radius:10px; padding:18px; width:min(760px,94vw); box-shadow:0 20px 60px rgba(0,0,0,.35); }
  dialog::backdrop { background:rgba(17,24,39,.6); }
  dialog h2 { font-size:15px; margin:0 0 8px; }
  dialog textarea { width:100%; height:min(50vh,420px); font:12px/1.5 ui-monospace,Menlo,monospace; border:1px solid var(--line); border-radius:6px; padding:8px; }
  dialog .row { display:flex; gap:8px; margin-top:10px; align-items:center; }
  dialog .danger { margin-left:auto; color:#b91c1c; }
</style>
</head>
<body>
<header>
<h1>Hit regions</h1>
<div class="meta">Dataset <code>${escapeHtml(input.dataset)}</code> · bank revision ${input.bank.revision} ·
  ${plural(model.targets, "target")} · ${plural(model.pairs, "(target, image) pair")} · ${model.absent} absent</div>
<p>A model&rsquo;s first point counts when it lands inside an outlined region. Each card is one description as it is sent to <code>locate()</code>,
  with the numbered regions that match it on this screenshot, in the order candidates should come back; ★ marks a region the first candidate must land in.
  Click a card to show only its regions on the screenshot. Drag on the screenshot to measure a corrected region in screenshot pixels.</p>
<p class="sub"><kbd>j</kbd>/<kbd>k</kbd> next and previous card · <kbd>o</kbd> OK and next · <kbd>x</kbd> needs a fix · <kbd>h</kbd> hide or show regions ·
  <kbd>[</kbd>/<kbd>]</kbd> previous and next screenshot · <kbd>Esc</kbd> clear the selection. Marks are kept in this browser only.</p>
</header>
<div class="bar">
  <button type="button" id="prev" aria-label="Previous screenshot">‹</button>
  <label>Screenshot <select id="image">${picker}</select></label>
  <button type="button" id="next" aria-label="Next screenshot">›</button>
  <label>Zoom <input type="range" id="zoom" min="1" max="4" step="0.25" value="1"></label>
  <label><input type="checkbox" id="regions" checked> Regions</label>
  <label><input type="checkbox" id="todo"> Only unreviewed</label>
  <span class="sub" id="progress"></span>
  <button type="button" id="notes">Review notes</button>
  <span class="break"></span>
  <span id="pos">x –, y –</span>
  <span id="rect"></span>
  <button type="button" id="rect-copy" hidden>Copy region</button>
  <button type="button" id="rect-use" hidden>Add to the selected card&rsquo;s note</button>
</div>
${sections}
<dialog id="notes-dialog"><h2>Review notes</h2><textarea id="notes-text" readonly></textarea>
  <div class="row"><button type="button" id="notes-copy">Copy</button><button type="button" id="notes-close">Close</button>
  <span class="sub" id="notes-said"></span><button type="button" class="danger" id="notes-clear">Clear all marks</button></div></dialog>
<script>
const STORE = ${scriptString(`locate-review:${input.dataset}`)};
const TITLE = ${scriptString(`Hit region review: ${input.dataset}, bank revision ${input.bank.revision}`)};
const $ = id => document.getElementById(id);
const sections = [...document.querySelectorAll(".shot")];
const allCards = [...document.querySelectorAll(".card")];
const picker = $("image");

let marks = {};
try { marks = JSON.parse(localStorage.getItem(STORE) || "{}") || {}; } catch (e) { marks = {}; }
function save() { try { localStorage.setItem(STORE, JSON.stringify(marks)); } catch (e) { /* marks then last for this visit only */ } }
/** A mark made against other regions than the card now has is no longer a review of it. */
function markOf(card) { const m = marks[card.dataset.key]; return m && m.sig === card.dataset.sig ? m : null; }

function paint(card) {
  const m = markOf(card);
  card.dataset.state = m ? m.s : "";
  card.querySelector(".state").textContent = !m ? "" : m.s === "ok" ? "✓ OK" : "✗ needs a fix";
  card.querySelectorAll(".mark button").forEach(b => b.setAttribute("aria-pressed", String(!!m && m.s === b.dataset.s)));
  const memo = card.querySelector(".memo");
  memo.hidden = !(m && m.s === "fix");
  if (document.activeElement !== memo) memo.value = (m && m.note) || "";
}
function progress() {
  const done = allCards.filter(markOf);
  const fixes = done.filter(c => markOf(c).s === "fix").length;
  $("progress").textContent = done.length + " of " + allCards.length + " reviewed" + (fixes ? " · " + fixes + " to fix" : "");
  for (const option of picker.options) {
    const cards = [...section(option.value).querySelectorAll(".card")];
    option.textContent = option.value + " — " + cards.filter(markOf).length + "/" + cards.length;
  }
}
function setMark(card, state, note) {
  const m = markOf(card);
  if (m && m.s === state && note === undefined) delete marks[card.dataset.key];
  else marks[card.dataset.key] = { s: state, sig: card.dataset.sig, note: note !== undefined ? note : (m && m.note) || "" };
  save(); paint(card); progress();
}

function section(file) { return sections.find(s => s.dataset.file === file); }
function current() { return section(picker.value); }
function visibleCards() { return [...current().querySelectorAll(".card")].filter(c => c.offsetParent !== null); }

let selected = null;
/** Show only this card's regions on the screenshot; with no card, show them all. */
function highlight(card) {
  const shot = current();
  const numbers = card ? card.dataset.n.split(" ") : [];
  shot.classList.toggle("focus", !!card);
  shot.querySelectorAll("svg.full .r").forEach(r => r.classList.toggle("on", numbers.includes(r.dataset.n)));
}
function select(card, scroll) {
  if (selected) selected.classList.remove("sel");
  selected = card;
  highlight(card);
  $("rect-use").hidden = !(card && measured);
  if (!card) return;
  card.classList.add("sel");
  if (scroll) card.scrollIntoView({ block: "nearest" });
  // Bring the region into view where the screenshot is zoomed past its frame.
  const region = current().querySelector("svg.full .r.on");
  const stage = current().querySelector(".stage");
  if (region) {
    const a = region.getBoundingClientRect(), s = stage.getBoundingClientRect();
    stage.scrollTop += a.top + a.height / 2 - (s.top + s.height / 2);
    stage.scrollLeft += a.left + a.width / 2 - (s.left + s.width / 2);
  }
}
function show(file) {
  if (!section(file)) return;
  picker.value = file;
  sections.forEach(s => { s.hidden = s.dataset.file !== file; });
  clearMeasure();
  select(null);
  history.replaceState(null, "", "#" + encodeURIComponent(file));
}
function step(by) {
  const next = picker.selectedIndex + by;
  if (next >= 0 && next < picker.options.length) show(picker.options[next].value);
}
function move(by) {
  const cards = visibleCards();
  if (cards.length === 0) return;
  const at = cards.indexOf(selected);
  select(cards[Math.max(0, Math.min(cards.length - 1, at === -1 ? (by > 0 ? 0 : cards.length - 1) : at + by))], true);
}

// --- Measuring a region on the screenshot ---
let measured = null, drag = null;
function clearMeasure() {
  measured = null;
  document.querySelectorAll("rect.measure").forEach(r => { r.setAttribute("width", 0); r.setAttribute("height", 0); });
  $("rect").textContent = ""; $("rect-copy").hidden = true; $("rect-use").hidden = true;
}
function pointIn(svg, ev) {
  const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
  const view = svg.viewBox.baseVal;
  return { x: Math.max(0, Math.min(view.width, Math.round(p.x))), y: Math.max(0, Math.min(view.height, Math.round(p.y))) };
}
function rectJson() { return JSON.stringify(measured).replace(/[:,]/g, m => m + " ").replace("{", "{ ").replace("}", " }"); }
for (const svg of document.querySelectorAll("svg.full")) {
  const rect = svg.querySelector("rect.measure");
  svg.addEventListener("pointerdown", ev => {
    if (ev.button !== 0) return;
    drag = { from: pointIn(svg, ev), moved: false, target: ev.target };
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener("pointermove", ev => {
    const p = pointIn(svg, ev);
    $("pos").textContent = "x " + p.x + ", y " + p.y;
    if (!drag) return;
    const x = Math.min(p.x, drag.from.x), y = Math.min(p.y, drag.from.y);
    const width = Math.abs(p.x - drag.from.x), height = Math.abs(p.y - drag.from.y);
    if (!drag.moved && width < 3 && height < 3) return;
    drag.moved = true;
    rect.setAttribute("x", x); rect.setAttribute("y", y); rect.setAttribute("width", width); rect.setAttribute("height", height);
    $("rect").textContent = width + " × " + height;
    drag.box = { x, y, width, height };
  });
  svg.addEventListener("pointerup", () => {
    const was = drag; drag = null;
    if (!was) return;
    if (was.moved && was.box && was.box.width > 0 && was.box.height > 0) {
      measured = was.box;
      $("rect").textContent = rectJson();
      $("rect-copy").hidden = false; $("rect-use").hidden = !selected;
      return;
    }
    // A plain click: on a region, walk through the cards it belongs to; elsewhere, clear.
    clearMeasure();
    const region = was.target.closest ? was.target.closest(".r") : null;
    if (!region) return select(null);
    const cards = visibleCards().filter(c => c.dataset.n.split(" ").includes(region.dataset.n));
    if (cards.length > 0) select(cards[(cards.indexOf(selected) + 1) % cards.length], true);
  });
  svg.addEventListener("pointerleave", () => { if (!drag) $("pos").textContent = "x –, y –"; });
  svg.addEventListener("pointerover", ev => {
    const region = ev.target.closest(".r");
    const n = region ? region.dataset.n : null;
    current().querySelectorAll(".card").forEach(c => c.classList.toggle("hl", n !== null && c.dataset.n.split(" ").includes(n)));
  });
}

function copy(text, said) {
  const done = ok => { if (said) said.textContent = ok ? "Copied." : "Select the text and copy it."; };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
  else done(false);
}
$("rect-copy").addEventListener("click", () => copy(rectJson(), null));
$("rect-use").addEventListener("click", () => {
  if (!selected || !measured) return;
  const m = markOf(selected);
  setMark(selected, "fix", ((m && m.note ? m.note + " " : "") + rectJson()).trim());
});

// --- Cards ---
for (const card of allCards) {
  paint(card);
  card.addEventListener("mouseenter", () => highlight(card));
  card.addEventListener("mouseleave", () => highlight(selected));
  card.addEventListener("click", ev => {
    const button = ev.target.closest(".mark button");
    if (button) { select(card); setMark(card, button.dataset.s); if (markOf(card) && button.dataset.s === "fix") card.querySelector(".memo").focus(); return; }
    if (ev.target.closest(".memo")) return select(card);
    select(selected === card ? null : card);
  });
  card.querySelector(".memo").addEventListener("input", ev => setMark(card, "fix", ev.target.value));
}

function notesText() {
  const lines = [TITLE, $("progress").textContent, ""];
  for (const card of allCards) {
    const m = markOf(card);
    if (!m || m.s !== "fix") continue;
    const at = card.dataset.key.indexOf("@");
    lines.push("FIX " + card.dataset.key.slice(0, at) + " on " + card.dataset.key.slice(at + 1) + ": " + (m.note || "(no note)"));
  }
  if (lines.length === 3) lines.push("Nothing marked as needing a fix.");
  const todo = allCards.filter(c => !markOf(c)).length;
  if (todo > 0) lines.push("", todo + " pair(s) not reviewed yet.");
  return lines.join("\\n");
}
const dialog = $("notes-dialog");
$("notes").addEventListener("click", () => { $("notes-text").value = notesText(); $("notes-said").textContent = ""; dialog.showModal(); });
$("notes-copy").addEventListener("click", () => { $("notes-text").select(); copy($("notes-text").value, $("notes-said")); });
$("notes-close").addEventListener("click", () => dialog.close());
$("notes-clear").addEventListener("click", () => {
  if (!confirm("Clear every review mark for this dataset?")) return;
  marks = {}; save(); allCards.forEach(paint); progress(); $("notes-text").value = notesText();
});

// --- Toolbar and keys ---
picker.addEventListener("change", () => show(picker.value));
$("prev").addEventListener("click", () => step(-1));
$("next").addEventListener("click", () => step(1));
$("zoom").addEventListener("input", ev => document.documentElement.style.setProperty("--zoom", ev.target.value));
$("regions").addEventListener("change", ev => document.body.classList.toggle("noregions", !ev.target.checked));
$("todo").addEventListener("change", ev => { document.body.classList.toggle("todo", ev.target.checked); if (selected && selected.offsetParent === null) select(null); });
document.addEventListener("keydown", ev => {
  if (dialog.open || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.target.matches("input[type=text], textarea")) { if (ev.key === "Escape" || ev.key === "Enter") ev.target.blur(); return; }
  if (ev.target.matches("select")) return;
  const key = ev.key;
  if (key === "j" || key === "ArrowDown") move(1);
  else if (key === "k" || key === "ArrowUp") move(-1);
  else if (key === "]") step(1);
  else if (key === "[") step(-1);
  else if (key === "h") $("regions").click();
  else if (key === "Escape") { clearMeasure(); select(null); }
  else if (key === "o" && selected) {
    // Found before marking: with "Only unreviewed" on, the marked card leaves the list.
    const cards = visibleCards(), next = cards[cards.indexOf(selected) + 1];
    if (!markOf(selected) || markOf(selected).s !== "ok") setMark(selected, "ok");
    if (next) select(next, true);
  }
  else if (key === "x" && selected) { if (!markOf(selected) || markOf(selected).s !== "fix") setMark(selected, "fix"); selected.querySelector(".memo").focus(); }
  else return;
  ev.preventDefault();
});

// The toolbar wraps on a narrow window, and the screenshot sits under it.
const bar = document.querySelector(".bar");
new ResizeObserver(() => document.documentElement.style.setProperty("--bar", bar.offsetHeight + "px")).observe(bar);

progress();
const asked = decodeURIComponent(location.hash.slice(1));
if (picker.options.length > 0) show(section(asked) ? asked : picker.options[0].value);
</script>
</body>
</html>
`;
}
