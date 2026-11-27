// Kiln & Co. demo shop.
//
// Visual bugs are seeded with the ?bugs= query parameter, e.g.
//   /?bugs=placeholder,nan-price
// CSS-only bugs are styled in styles.css under `.bug-<name>`; the rest are
// DOM changes below. The list of names lives in tests/bugs.ts as well.

const params = new URLSearchParams(location.search);
const bugs = new Set(
  (params.get("bugs") ?? "")
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean),
);

for (const bug of bugs) document.documentElement.classList.add(`bug-${bug}`);

const $ = (selector) => document.querySelector(selector);

// ---- content bugs ----
if (bugs.has("placeholder")) {
  $("#products-intro").textContent = "TODO: write intro copy before launch";
  $("#bowl-desc").textContent = "Lorem ipsum dolor sit amet, consectetur adipiscing.";
}
if (bugs.has("nan-price")) $("#bowl-price").textContent = "€NaN";
if (bugs.has("broken-image")) $("#bowl-img").src = "img/bowl-final-v2.jpg";
if (bugs.has("error-banner")) $("#error-banner").hidden = false;

// ---- layout bugs (text change; styling is in CSS) ----
if (bugs.has("overflow")) {
  $("#bowl-title").textContent = "Hand-thrown speckled stoneware ramen bowl, large";
}

// ---- business-logic bug for check() ----
if (bugs.has("wrong-total")) $("#total").textContent = "€78.00";

// ---- page-load bug: skeleton placeholders that never resolve ----
if (bugs.has("skeleton")) {
  const line = (width) => `<div class="skel skel-line" style="width:${width}%"></div>`;
  for (const card of document.querySelectorAll(".card")) {
    card.innerHTML = `<div class="skel skel-img"></div><div class="card-body">${line(70)}${line(95)}${line(55)}</div>`;
  }
  $(".summary").innerHTML =
    [40, 90, 90, 60, 60, 80].map(line).join("") + '<div class="skel" style="height:48px"></div>';
}

// ---- visibility bugs ----
if (bugs.has("missing-cta")) $("#place-order").remove();
if (bugs.has("spinner")) $("#spinner-overlay").hidden = false;
if (bugs.has("modal")) $("#newsletter-modal").hidden = false;

// ---- add-to-cart toast (used by the video demo) ----
const toast = $("#toast");
const count = $("#cart-count");
let toastTimer;

for (const button of document.querySelectorAll(".add")) {
  button.addEventListener("click", () => {
    const name = button.closest(".card").querySelector(".card-title").textContent;
    clearTimeout(toastTimer);
    if (bugs.has("toast-error")) {
      toast.textContent = "Something went wrong. Please try again.";
      toast.classList.add("error");
    } else {
      toast.textContent = `${name} added to your cart`;
      toast.classList.remove("error");
      count.textContent = String(Number(count.textContent) + 1);
    }
    toast.hidden = false;
    toastTimer = setTimeout(() => (toast.hidden = true), 2500);
  });
}
