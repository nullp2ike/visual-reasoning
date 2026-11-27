# Playwright demo: catching visual bugs with visual-ai-assertions

A small static shop, **Kiln & Co.**, with visual bugs you can switch on from the URL, and a Playwright suite that uses each function of the library to catch them.

Each test is written the way you would write it for your own app: it asserts the page is correct. It then runs against the clean page and against bugged variants. **Tests titled `· clean page` pass. Tests titled `· BUG: …` fail on purpose**, and their failure message is the library naming the defect, which is what you would see in CI. A red run is the expected outcome.

## Run it

```bash
# from the repo root: build the library, which the demo links to
pnpm install && pnpm build

cd examples/playwright-demo
pnpm install --ignore-workspace
npx playwright install chromium    # or: export PW_CHANNEL=chrome to use installed Chrome
```

Put an API key in `examples/playwright-demo/.env` or the repo root `.env`. `visualAI()` picks the provider from whichever key is set (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_API_KEY`, `OPENROUTER_API_KEY`). Set `VISUAL_AI_MODEL` to try another model.

```bash
pnpm test                       # all specs
pnpm test tests/layout.spec.ts  # one function
pnpm report                     # HTML report with screenshots, verdicts and the recorded video
```

To look at the site yourself, run `pnpm serve` and open <http://localhost:4173/?bugs=overlap,nan-price>.

## What each spec shows

| Spec                    | Function                                  | Bugs it catches (`?bugs=`)                                                                                                   |
| ----------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `check.spec.ts`         | `check()` + `assertVisualResult`          | `wrong-total`: the total leaves out shipping                                                                                 |
| `ask.spec.ts`           | `ask()`                                   | `nan-price`, `placeholder`, `error-banner`, found together in one open question                                              |
| `compare.spec.ts`       | `compare()` + `assertVisualCompareResult` | `missing-cta` + `nan-price`, compared with a clean baseline                                                                  |
| `elements.spec.ts`      | `elementsVisible()`, `elementsHidden()`   | `missing-cta`; `unreadable-label` with `requireCorrectRendering`; leftover `spinner` and `modal`                             |
| `content.spec.ts`       | `content()`                               | `placeholder`, `error-banner`, `broken-image`; `nan-price` through custom `instructions`                                     |
| `layout.spec.ts`        | `layout()`                                | `overlap`, `overflow`, `misalign`                                                                                            |
| `accessibility.spec.ts` | `accessibility()`                         | `low-contrast`, `color-only` (stock status shown only by a red or green dot)                                                 |
| `page-load.spec.ts`     | `pageLoad()`                              | `skeleton`: placeholders that never resolve. `expectLoaded: false` turns the same capture into a passing loading-state check |
| `video.spec.ts`         | `check()` on a video                      | `toast-error`: Playwright records an add-to-cart click, and the model checks the toast and the cart count over time          |

The bug names are typed in [`tests/fixtures.ts`](tests/fixtures.ts). CSS bugs are in [`site/styles.css`](site/styles.css) under `.bug-<name>`, and DOM bugs are in [`site/app.js`](site/app.js).

## Notes

- Retries are off, because the `BUG:` tests fail by design. Model verdicts are not perfectly deterministic, so a clean-page test can occasionally fail too; open it in the HTML report, where each test attaches its screenshot and the formatted verdict.
- The suite makes about 35 model calls. With a flash- or mini-tier model a full run costs a few cents.
