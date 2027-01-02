# visual-ai-assertions

TypeScript library for AI-powered visual assertions in E2E tests.

## Commands

- `pnpm test` — Run tests (Vitest)
- `pnpm test:ci` — Run tests with coverage
- `pnpm lint` — Lint with ESLint
- `pnpm format` — Format with Prettier
- `pnpm typecheck` — Type check with tsc --noEmit
- `pnpm find-issues <image...>` — Find issues in screenshots and write annotated copies (calls real models)
- `pnpm build` — Build with tsup (ESM + CJS + .d.ts)

## Before every commit

Run all checks: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`

## Benchmarks

- **Three benchmarks share the datasets.** Defect discovery (`bench/discovery/`, `pnpm discovery:*`) asks one open question and is graded by an LLM judge. Assertion accuracy (`bench/assertion/`, `pnpm assertion:*`) sends true/false statements through `check()` and is graded by exact comparison. Element location (`bench/locate/`, `pnpm locate:*`) sends one element description through `locate()` and tests the returned point against hand-drawn regions. `pnpm bench:site` publishes all that have scores.
- **Assertion ground truth is `bench/datasets/<id>/assertions.json`.** Editing a statement's `default`, `flips`, `role`, `skip` or `category` regrades existing runs for free: re-run `pnpm assertion:report` only, and bump `revision`. Rewording a statement or changing its `batch` stales the calls that carried it; the next `pnpm assertion:run` re-runs just those. A change to the library's `check()` prompt never stales assertion runs: it marks them outdated, and `--refresh-outdated` re-runs them.
- **Verify assertion truth by eye.** View every screenshot before adding or changing a statement. Truth cannot be inferred from a defect's name: on `golden` the `€NaN` fee is on a carousel card, not the card the filename suggests.
- **Location ground truth is `bench/datasets/<id>/targets.json`.** Editing a target's `boxes`, `overrides`, `kind` or a `note` regrades existing runs for free: re-run `pnpm locate:report` only, and bump `revision`. Rewording a `description` stales the calls that carried it. Run `pnpm locate:overlay` and look at the PNGs, or at the `review.html` it writes beside them, before changing a box. The coordinate convention (`normalized` or `pixels`) is part of a locate series' identity; `pnpm locate:run --pilot` compares the two, and that comparison is the only evidence for changing `PROVIDER_LOCATE_COORDINATES`.
- **Never import a bench `run.ts`.** Each runs a sweep on import. Shared logic belongs in a module beside it.
- **Score a newly added model with the default discovery judge only.** That is `judgeModel` in `bench/bench.config.ts`, currently `claude-haiku-5-5`: run `pnpm discovery:score` with no `--judge`. Run another judge only when asked to, with `--judge <id>`. Do not sweep every judge with tracked scores just because their files exist.
- **A discovery dataset has exactly one prompt: `bench/datasets/<id>/prompt.md`.** There are no prompt variants and no `--prompt` flag. To benchmark a different wording, create a new dataset directory with its own `prompt.md` rather than editing an existing one: editing it changes the prompt hash, so the manifest guard refuses to run until `--force`, and the next `discovery:run` re-runs every cell for that dataset.

## Development rules

- **Test first**: Write tests before implementation. Target 80%+ coverage.
- **Strict TypeScript**: No `any`. Use `unknown` + type narrowing. Enable all strict checks.
- **Zod for AI responses**: All AI model responses must be validated with Zod schemas before returning to users. Import it from `zod/v3`, never `zod`: users may have zod 3 or 4 installed, and `zod-to-json-schema` turns a zod 4 schema into one that accepts anything.
- **No barrel re-exports in subdirectories**: Only `src/index.ts` serves as the public API barrel.
- **Provider SDKs are optional peer deps**: Import them dynamically. Always check for availability at runtime with a clear error message.
- **ffmpeg deps ship with the library**: `fluent-ffmpeg`, `@ffmpeg-installer/ffmpeg`, and `@ffprobe-installer/ffprobe` are regular `dependencies` so video input works out of the box. They are still loaded via dynamic `import()` at first use — image-only flows must not import them eagerly, and the loader must surface a `VisualAIVideoError` if a module fails to resolve (e.g., unsupported platform binary, pruned install).
- **Image handling**: Always validate image input type and format before sending to providers. Decide the format from the bytes alone, never from a file extension, Content-Type or data URL type, and do it before sharp sees the data. Auto-resize to provider limits.
- **Video handling**: Auto-detect via magic bytes / extension / data URL. Probe duration before any provider call and reject videos exceeding `maxDurationSeconds` — on both delivery paths. Providers that accept video natively (Google) implement the optional `ProviderDriver.sendVideoMessage` and receive a `NormalizedVideo`; `video.mode` (`auto` | `native` | `frames`) decides in `src/core/client.ts` and `normalizeMedia` returns `{ kind: "native-video" }` for that path, with `result.video` / `timestampReferences` instead of `result.frames` / `frameReferences`. Everywhere else sampled frames are passed to providers as ordinary `NormalizedImage`s — drivers must stay format-agnostic. Frames that did not visibly change from the preceding kept frame are dropped in `src/core/frame-dedupe.ts` (on by default, for both video and pre-sampled `FramesInput`) before `saveDebugFrames` and before the provider call; surviving frames get contiguous `Frame.index` values so `frameReferences` stay valid, and the timeline prompt must state how many were dropped.
- **`locate()` coordinates**: Results are always in pixels of the image the caller passed in, mapped back from whatever the model saw (`normalizeImageWithSize` returns both sizes). The convention the model answers in comes from `PROVIDER_LOCATE_COORDINATES`; change a provider's entry only on locate-benchmark evidence. A coordinate outside its convention's range throws `VisualAIResponseParseError` — never clamp it.
- **`ask({ boxes })` coordinates**: Boxes follow the `locate()` rules above and share its convention table. The boxes prompt and schema are separate (`buildAskOutputSchemaBoxes`, `AskBoxesResponseSchema`), so `ask()` without `boxes` keeps the exact prompt and schema the discovery benchmark was run with.
- **Errors over silent failures**: Throw typed errors (`VisualAIError` subclasses). Never swallow exceptions or return ambiguous results.
- **Keep prompts in dedicated functions**: Prompt text lives in `src/core/prompt.ts` and `src/templates/*.ts`, not inline in provider drivers.

## Project structure

- `src/core/` — Image + video normalization, frame extraction, prompt construction, response parsing, client
- `src/providers/` — Thin drivers for Anthropic, OpenAI, Google (one file each)
- `src/templates/` — Built-in prompt templates
- `src/types.ts` — Shared types and Zod schemas
- `src/errors.ts` — Typed error classes
- `bench/` — Benchmark harnesses (`discovery/`, `assertion/`, `locate/`, `video/`), their datasets and tracked results
- `tests/` — Mirrors src/ structure; `tests/bench/` mirrors `bench/`

## Naming conventions

- Files: kebab-case (`missing-elements.ts`)
- Types/interfaces: PascalCase (`CheckResult`, `ProviderDriver`)
- Functions: camelCase (`visualAI`, `normalizeImage`)
- Constants: UPPER_SNAKE_CASE (`DEFAULT_MAX_TOKENS`)
- Test files: `*.test.ts` in `tests/` directory

## Release notes

- Every user-visible change must be recorded in [`CHANGELOG.md`](./CHANGELOG.md) under a new top-of-file `## [X.Y.Z]` heading **before** the version is tagged.
- Group entries under `Added` / `Changed` / `Fixed` / `Notes for upgraders` (see prior versions for shape). Mention any `VisualAIErrorCode` widening or other type-level breaking change in the upgrade notes so downstream consumers can prepare.
- Keep entries written from the consumer's perspective — what they can now do, what they need to change — not internal refactors.

## Releasing a new version

1. Update `"version"` in `package.json`
2. Add a `## [X.Y.Z]` section at the top of [`CHANGELOG.md`](./CHANGELOG.md) covering every user-visible change (Added / Changed / Fixed / Notes for upgraders)
3. Run all checks: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
4. Commit: `git commit -m "Bump to vX.Y.Z: <summary of changes>"`
5. Get the commit onto `main`. Do not tag it or run `pnpm publish`.
6. [`.github/workflows/release.yml`](./.github/workflows/release.yml) re-runs the checks and packs the tarball, then waits for the maintainer to approve the `npm` environment on the run's page. Once approved it publishes to npm, pushes the `vX.Y.Z` tag and creates the GitHub release from the changelog section. If it fails partway, use "Re-run failed jobs": finished steps are skipped.

The workflow releases only when the version has no tag, so pushing a tag by hand stops it from publishing.

One-time setup, in this order:

1. GitHub: Settings → Environments → New environment `npm`, with yourself as a required reviewer and deployment branches limited to `main`. Without the reviewer, releases publish with no approval.
2. npmjs.com: `visual-ai-assertions` → Settings → Trusted publishing → GitHub Actions, with user `nullp2ike`, repository `visual-reasoning`, workflow `release.yml`, environment `npm`, and `npm publish` ticked as an allowed action. npm drops a new trusted publisher that has not published within 2 days, so add it just before the first release that uses it.
