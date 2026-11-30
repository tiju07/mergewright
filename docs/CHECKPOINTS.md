# Checkpoints (static rework)

The brief (`JobHunter/project-prompts/11-universal-static-rework.md`) asks to stop at each checkpoint
for review. This run was told not to stop: what would have been shown or asked at each checkpoint is
written here instead, and work continued. Items that need the owner are under "Needs user" at the end.

## Progress audit (start of the resumed run, 2026-11-22)

Commands run in `frontend/` before any change:

| Command | Result |
|---|---|
| `pnpm install` | up to date |
| `pnpm typecheck` | pass |
| `pnpm lint` | pass, 1 warning (`react-hooks/incompatible-library` on the TanStack virtualizer in `step-timeline.tsx`) |
| `pnpm test` | 4 files, 15 tests, all pass |

### Finished

- `docs/STATIC_REWORK_PLAN.md`: route, API, stream, fixture and design inventories, storyboard
  outline. Checked against the code: the route list, the API calls and the server features in use
  match. Two implementation details changed (see Decisions 1 and 3); the plan was updated.
- Before screenshots in `docs/screenshots/before/` (landing, evals, replays; phone and desktop, light
  and dark).

### Partial

- None. The previous run stopped before changing any code.

### Missing (at the start of this run)

Everything else: this file, `docs/WALKTHROUGH.md`, the vendored design system and `docs/DESIGN.md`,
the static scripts, the two build modes, the demo data layer and fixtures with schema tests, closed
sign-in and sign-up pages, the re-skin, the walkthrough, the new landing page, the hosting files,
the static Playwright suite and the README update. `frontend/.tmp-before.mjs` was still present.

## Decisions

1. **Mode seam: an `app-mode` module alias, not a React context.** The finished SQL Analyst rework
   uses `turbopack.resolveAlias` so `import { mode } from "app-mode"` resolves to
   `lib/mode/static.tsx` or `lib/mode/full.tsx`. Views call `mode.data.*`. The other mode's code
   never reaches the bundle, and no provider is needed. This replaces the plan's `useApi()`.
2. **Mode-specific routes through `pageExtensions`** as the plan says: `*.static.tsx` files exist
   only in the static build (`/app/...`, `/login/`, `/signup/`), `*.full.tsx` only in the full
   build (`/runs`, `/runs/[id]`, `/replays`, `/repos`, `/signin/error`). Shared: `/`, `/evals`,
   the 404, robots and sitemap.
3. **No shadcn or Radix in the new UI.** Foundry components plus native elements: `<dialog>` for the
   step drawer, the cancel confirmation, the command palette and the shortcut help; `<select>` for
   filters; `<input type="range">` for the replay scrubber; a radio group for replay speed; a
   `role="switch"` button for enabling a repository; a small local toast region instead of Sonner.
   `next-themes` is replaced by Foundry's `data-theme` attribute and a shared theme store.
   Dropped dependencies: `radix-ui`, `shadcn`, `cmdk`, `sonner`, `next-themes`, `recharts`,
   `react-resizable-panels`, `@tanstack/react-table`, `@tanstack/react-virtual`,
   `class-variance-authority`, `tw-animate-css`, `cn`. Kept: TanStack Query (both modes),
   `react-diff-view`, `shiki`, `openapi-fetch` (full mode only).
4. **Shiki uses its JavaScript regex engine** with a fixed set of grammars, so no WebAssembly is
   loaded and the CSP needs no `wasm-unsafe-eval`.
5. **Fixtures follow `backend/devtools/seed_demo.py`** (six runs on `demo-org`, model `replay`, only
   `demo-org/textkit` public, as the real demo stack does). For realistic density two more finished
   runs on `demo-org/textkit` are derived mechanically from `backend/evals/seeded/tasks.yaml`
   (`textkit-truncate-boundary`, `textkit-title-first-word`), with the same step pattern as the
   recorded `textkit-chunks-off-by-one` replay. They are labelled as derived in the fixture file.
6. **The live run is a function of time since the page loaded.** `demo-org/live#1` starts part way
   through and reveals one step every 1.5 s, then opens a draft PR. The runs list, the run page and
   its stream all read the same clock, so nothing spins forever and tests are deterministic.
7. **The blocked run's token is a visible placeholder** (`ghp_<demo token, redacted>`), which does
   not match any credential pattern. No frontend fixture contains a token-shaped string; a unit test
   checks this.
8. **`/evals` shows only the safety suite** from `results/safety/scripted.json` (through
   `frontend/data/evals-summary.json`), labelled "scripted worst-case agent, no model", with its
   date and file. The SWE-bench and seeded-bug suites are described as method only.
9. **Simulated values** (cost, tokens, wall time, step durations, timestamps) carry a "Simulated"
   label wherever they appear in the static build. The full build shows real values unlabelled.

10. **Robots and sitemap are route handlers per mode** (`app/robots.txt/route.{static,full}.ts`,
    `app/sitemap.xml/route.{static,full}.ts`, shared logic in `lib/seo.ts`): a static export needs
    `dynamic = "force-static"` on them and the full build's Cache Components forbid it.
11. **Run rows do not prefetch.** WebKit reports an aborted prefetch as a page error when someone
    navigates away quickly; the run pages are small, so prefetch bought nothing.
12. **The `.tmp-before.mjs` script was deleted** once the before screenshots existed.

## Checkpoint notes

### Phase 1: design system and shell (would have stopped for before and after screenshots)

Done: Foundry vendored into `frontend/design-system/` (identical to the source) and copied to
`docs/DESIGN.md`; Tailwind v4 through `@import "../design-system/styles/index.css"`; violet accent,
`lang="en"`, theme script before first paint; `SiteNav` and `SiteFooter` with About me; closed
`/login/` and `/signup/` (`ClosedAuthCard`); branded 404; `public/_headers`, `og.png` (from
`scripts/og-image.mjs`), robots, sitemap, `icon.svg`; scripts `dev:static`, `build:static`,
`preview:static`, `deploy:static`, `e2e:static`, `lighthouse:static`, `og:image`; `next` and
`eslint-config-next` at 16.4.6; a `static` CI job. Before screenshots: `docs/screenshots/before/`.
After screenshots: `frontend/tests/e2e-static/artifacts/screens/<device>/` (regenerated by
`pnpm e2e:static`, ignored by git).

### Phase 2: static data layer

Done: `lib/mode/{types,static,full}.tsx`, `lib/demo/api.ts` (`createDemoApi`), fixtures in
`frontend/fixtures/` (runs built step by step from the replays against the real seeded files by
`fixtures/trajectory.ts`; source files copied by `scripts/fixture-sources.mjs`), schema and
consistency tests in `tests/unit/fixtures.test.ts`, behaviour tests in `tests/unit/demo-api.test.ts`,
simulated cancel and repository toggle, a Playwright guard that fails every test on any request to
another origin.

### Phase 3: re-skin (would have stopped for screenshots of every route)

Every route uses Foundry tokens and components: runs list (table on tablets and desktops, cards on
phones), run detail (timeline with detail pane or a drawer on phones, diff, tests, summary with the
draft PR evidence, safety findings, replay controls), replays, repositories, evals, landing, closed
auth, 404, error pages. Loading skeletons, empty states with one action, error states with retry,
disabled states. axe: zero serious or critical violations on every route, light and dark, on all
four devices. No horizontal scroll at 320 px.

Screens looked at (PNG files read): runs, run detail, blocked run, replays, repositories, evals,
login, landing (desktop light and dark, phone light and dark, iPad), the full-stack `/runs` and
`/replays` without a backend (sign-in prompt and error state). Fixed after looking: sidebar footer
cut off by the demo bar, a stretched switch on touch screens, a visible scrollbar under the phone
tab row, meter values wrapping on iPad, low contrast on the selected step row and tab counts.

### Phase 4: storyboard

`docs/WALKTHROUGH.md`: seven scenes, 52.5 s, with captions, per-second contents, cursor targets and
fixtures. Coordinates were measured in the rendered scenes and corrected (the "Add label" button).

### Phase 5: walkthrough (would have stopped for frame screenshots)

`components/walkthrough/scenes.tsx`, pure functions of `t`, desktop and compact phone layouts, built
on the real `StepRow` and the run fixtures. Final frames of every scene were captured on all four
devices in light and dark (`scene-<n>-<theme>.png`) and read for desktop and phone; a mid-scene frame
confirmed the cursor click lands on its target. Fixed after looking: newest step cut off (list is now
bottom-aligned), long diff lines clipped, the scanner scene showing the whole file as added (the
fixture diff now has real hunks), the loop scene's callout clipped on phones.

### Phase 6: landing page

Hero, stack, how it works, features, architecture diagram (inline SVG, tokens), design decisions,
FAQ, closing band with About me. Lighthouse (mobile, 3 runs each, median): `/` and `/app/`
performance 0.93 to 1.00, accessibility 1.00, best practices 1.00, SEO 1.00, CLS assertion passed.
Landing JavaScript: 196 KB gzipped across its initial scripts, of which 39 KB is the `nomodule`
polyfill bundle that current browsers do not run; the walkthrough loads after first paint.

### Phase 7: tests and polish

| Check | Result |
|---|---|
| `pnpm typecheck` | pass |
| `pnpm lint` | pass, no warnings |
| `pnpm format:check` | pass |
| `pnpm test` (Vitest) | 8 files, 37 tests pass |
| `pnpm build:static`, three clean runs in a row | 3 of 3 pass, each `out/` has `_headers`, `404.html`, `robots.txt`, `sitemap.xml`, `og.png` |
| `pnpm e2e:static` (iPhone 13, Pixel 7, iPad, 1440 px) | 167 pass, 1 skipped by design (the phone menu test on desktop) |
| `pnpm lighthouse:static` | all assertions pass |
| `pnpm build` (full stack, standalone) | pass; served without a backend, every route returns 200 |
| Build from tracked files only (copy of `git ls-files -o -c --exclude-standard` into `/tmp/mergewright-check`) | pass, all five hosting files present; the temp folder was deleted |
| Backend `uv run pytest` | 164 pass; 5 fail and 51 error, all because Docker is not running on this machine (testcontainers, sandbox and seeded-smoke tests). Backend code was not changed |

Not run here: the full-stack Playwright suite (`pnpm e2e`) and Lighthouse on the full stack, which
need `make seed` (Docker, the sandbox images and the demo stack). Its tests were updated for the new
UI (theme storage key, landing copy, 404 heading, the runs list on phones) but not executed.

Note on the tracked-files check: the command in the brief exits with rsync code 23 while tracked
files deleted in this rework are still in the git index (macOS rsync has no
`--ignore-missing-args`). Filtering the list to existing paths first made the copy succeed. After the
deletions are committed, the original command works as written.

## Needs user

1. Review and commit (no git writes were made). Many files under `frontend/` were deleted on purpose:
   the shadcn `components/ui/`, the old layout and the old route files.
2. Approve deployment: Cloudflare Pages from GitHub (root `frontend`, build `pnpm build:static`,
   output `out`), or `pnpm deploy:static` after a Cloudflare login. Nothing was deployed.
3. Run the full-stack checks on a machine with Docker: `make seed` then `cd frontend && pnpm e2e`, and
   the Docker-backed backend tests.
4. Decide whether to add the components built locally (dialog, select, switch, toast, command
   palette) to Foundry; see `docs/DESIGN_SYSTEM_REQUESTS.md`.
5. The FAQ says the code is in a private repository; change it if the repository becomes public.
