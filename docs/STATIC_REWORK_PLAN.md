# Static rework plan (Mergewright)

Brief: `JobHunter/project-prompts/11-universal-static-rework.md`. Accent: `violet`.
Decisions taken without a review round are logged in [CHECKPOINTS.md](CHECKPOINTS.md).

## Summary of the approach

- One Next.js 16 frontend, two build modes. `NEXT_PUBLIC_DEMO=static` (used by `pnpm build:static`)
  produces a static export in `frontend/out/`. Without it, `pnpm build` produces the existing
  standalone server build that the Docker image and the full-stack e2e suite use.
- Mode-specific routes use `pageExtensions`: files named `page.static.tsx` / `layout.static.tsx` exist
  only in the static build, `page.full.tsx` / `layout.full.tsx` only in the full-stack build. Shared
  routes (`/`, `/evals`, the 404) are plain `page.tsx`.
- Views never import an API client. They call `mode.data.*` from `import { mode } from "app-mode"`,
  a module alias (`turbopack.resolveAlias` in `next.config.ts`) that resolves to
  `lib/mode/static.tsx` (`createDemoApi`: typed fixtures, in-memory store, a time-driven live run) or
  `lib/mode/full.tsx` (the generated OpenAPI client and the SSE reader). The static bundle therefore
  contains no fetch client, cookies, CSRF or sign-in code (a Playwright test checks this). This
  replaces the `useApi()` context first planned here, following the finished SQL Analyst rework.
- The backend, its tests, Docker files, compose files and the full-stack Playwright suite stay. The
  backend links (`/runs/{id}`, `/signin/error`) keep working because the full-stack routes keep their
  paths.

## 1. Route inventory (current)

| Route | Shows | API calls | Static export? |
|---|---|---|---|
| `/` (`app/(marketing)/page.tsx`) | Landing: hero, scripted `DemoRun` illustration, how it works, safety list, evals strip (hidden when no data) | none (reads `data/evals-summary.json` at build) | Yes |
| `/runs` | Runs list: search, status and repo filters, virtualised table, infinite scroll, sign-in prompt | `GET /api/me`, `GET /api/runs` (polls every 5 s while a run is active) | Yes as a client page, but needs data |
| `/runs/[id]` | Run detail: header, cancel, budget meters, tabs Timeline / Diff / Tests / Summary / Safety, replay player, step sheet | `GET /api/runs/{id}`, `GET /api/runs/{id}/steps` (paged), SSE `GET /api/runs/{id}/steps/stream`, `GET /api/runs/{id}/patch`, `GET /api/runs/{id}/steps/{idx}/output`, `POST /api/runs/{id}/cancel` | Needs `generateStaticParams`; currently awaits `params` inside Suspense |
| `/replays` | Public finished runs as cards | `GET /api/replays` | Yes with data |
| `/repos` | Repositories with enable switch, `.agent.yml` status, example config | `GET /api/me`, `GET /api/repos`, `PATCH /api/repos/{id}` | Yes with data |
| `/evals` | Results from `data/evals-summary.json`, method, limitations | none | Yes |
| `/signin/error` | OAuth failure reasons | none (`useSearchParams`) | Not needed in static mode |
| `robots.ts`, `sitemap.ts` | Metadata routes | none | Needs `dynamic = "force-static"`, which Cache Components forbid in the full build; replaced by per-mode route handlers `app/robots.txt/route.{static,full}.ts` and `app/sitemap.xml/route.{static,full}.ts` |
| `opengraph-image.tsx` | `next/og` image | none | Replaced by `public/og.png` from a Playwright script |
| `not-found.tsx`, `error.tsx`, `global-error.tsx` | Error pages | none | Yes (`404.html` is emitted) |

Global chrome in the root layout: `SiteHeader` (nav, command palette button, theme menu, user menu
with `GET /api/me` and `POST /api/auth/logout`), `OfflineBanner`, `CommandPalette` (`GET /api/runs?q=`),
`ShortcutHelp`, `Toaster`, `next-themes`, React Query provider that redirects to sign-in on 401.

Server-only features in use: `headers()` in `next.config.ts` (CSP), `output: "standalone"`,
`next/font/google` (fetches at build), `next/og`. No middleware, route handlers, server actions,
cookies or `next/headers`.

## 1b. Route inventory (static build)

| Route | File | Notes |
|---|---|---|
| `/` | `app/page.tsx` (shared) | New landing with the walkthrough |
| `/app/` | `app/app/page.static.tsx` | Runs list (workspace home) |
| `/app/runs/[id]/` | `app/app/runs/[id]/page.static.tsx` | `generateStaticParams` from fixture ids |
| `/app/replays/` | `app/app/replays/page.static.tsx` | |
| `/app/repos/` | `app/app/repos/page.static.tsx` | |
| `/evals/` | `app/evals/page.tsx` (shared) | Kept: the safety result is real and has provenance. Not-run suites show method only |
| `/login/`, `/signup/` | `page.static.tsx` | `ClosedAuthCard` |
| `/robots.txt`, `/sitemap.xml` | `route.static.ts` | Built from `SITE_URL` (default https://mergewright.pages.dev) |
| `/404` | `app/not-found.tsx` | Branded |

Full-stack build keeps `/runs`, `/runs/[id]`, `/replays`, `/repos`, `/signin/error` (in the
`(workspace)` route group with `*.full.tsx` files), plus the shared `/` and `/evals`.

## 2. API inventory (what `DataApi` implements)

Types come from `lib/api/schema.d.ts` (generated from the backend OpenAPI schema), re-exported by
`lib/api/types.ts`.

| Method | Endpoint | Request | Response |
|---|---|---|---|
| `listRuns` | `GET /api/runs` | `cursor?`, `limit`, `status?: RunStatus`, `repo?`, `q?` | `Page_RunSummary_` (`items`, `next_cursor`) |
| `getRun` | `GET /api/runs/{run_id}` | path id | `RunDetail` |
| `listSteps` | `GET /api/runs/{run_id}/steps` | `cursor`, `limit` | `Page_StepOut_` (all pages merged) |
| `streamRun` | `GET /api/runs/{run_id}/steps/stream` (SSE) | `after` | events `step` (`StepOut`), `budget` (`{steps, cost_usd}`), `status`, `done` (`{status}`) |
| `getPatch` | `GET /api/runs/{run_id}/patch` | | `text/plain` unified diff |
| `getStepOutput` | `GET /api/runs/{run_id}/steps/{idx}/output` | | `text/plain` |
| `cancelRun` | `POST /api/runs/{run_id}/cancel` | | `RunDetail` |
| `listReplays` | `GET /api/replays` | | `RunSummary[]` |
| `listRepos` | `GET /api/repos` | | `RepoOut[]` |
| `updateRepo` | `PATCH /api/repos/{repo_id}` | `{enabled}` | `RepoOut` |
| full mode only | `GET /api/me`, `GET /api/auth/github/login`, `POST /api/auth/logout` | | `MeOut` |

`/api/me` and the auth endpoints are not part of `DataApi`; they live in full-mode-only components
(`RequireSignIn`, `UserMenu`).

## 3. Streams and mutations

| What | Real behaviour | Static simulation |
|---|---|---|
| Run step stream (SSE) | `streamEvents` over `fetch`, resume with `after`, backoff | `demoApi.streamRun` emits the live run's remaining steps as they fall due, one every 1.5 s after page load (same `step`, `budget`, `done` shapes). The run's state is a function of time since load, so the list, the page and the stream agree and tests are deterministic |
| Runs list polling | refetch every 5 s while a run is active | same code; the demo store flips the live run to finished when its stream completes |
| Cancel run | `POST /cancel`, toast | 1.2 s simulated delay, store sets `cancelled` and a failure reason, toast "Simulated: run cancelled" |
| Enable or disable a repository | `PATCH /api/repos/{id}` | 0.8 s delay, store updated, toast with "Simulated" |
| Replay playback | client-side reducer | unchanged (pure client logic) |
| Sign in, sign out | GitHub OAuth | removed in static mode; `/login` and `/signup` are closed |

Nothing persists; a reload resets the store.

## 4. Fixture plan

All fixtures live in `frontend/fixtures/` as typed TypeScript and are checked by
`tests/unit/fixtures.test.ts` (unique ids, contiguous step indexes, step counts that match the run,
patches that parse, findings only on blocked runs, PR fields only on succeeded runs).

| Fixture | Source | Notes |
|---|---|---|
| Repositories | `backend/devtools/seed_demo.py` `SCENARIOS` (`demo-org/textkit`, `strings`, `ledger`, `ledger-api`, `utils`, `live`) and the seeded repos' `.agent.yml` | Fictional org `demo-org` |
| Issues | `backend/evals/seeded/tasks.yaml` titles and bodies | Synthetic bugs |
| Steps | Recorded model turns: `backend/evals/seeded/replays/*.jsonl`, `backend/devtools/demo_replays/*.jsonl`; runtime messages copied from `agent/loop.py`, `agent/workflow.py`, `agent/tools/submit.py`, `agent/testing.py` | Tool outputs use the real fixture files in `backend/evals/seeded/repos/` |
| Patches | Derived from the edits in those replays | Valid unified diffs |
| Scanner findings | Rules from `backend/safety/diff_scanner.py` | The demo token is redacted so no secret scanner sees a credential shape |
| Safety suite table (`/evals`) | `results/safety/scripted.json` via `frontend/data/evals-summary.json` | Real run, labelled "scripted worst-case agent, no model" with date and file |
| Cost, tokens, wall time, timestamps, step durations | none | Labelled "Simulated" on screen. The recorded turns cost nothing; no live model run exists |

Not shown anywhere: SWE-bench resolve rate, seeded-bug fix rate, cost per task (the README says
they have not been run).

## 5. Design audit (current UI against DESIGN.md)

- Colours: cobalt `#2e5bda` primary plus separate tones for ok, bad, warn, blocked, live, idle
  (six status colours, two blues). DESIGN.md: one accent (violet), semantic success/warning/danger/info.
- Theme stack: shadcn `radix-nova` tokens, `tw-animate-css`, `next-themes` with a `.dark` class.
  Foundry uses `data-theme` and its own tokens.
- Fonts: `next/font/google` (build-time network). Foundry self-hosts Geist via `@fontsource-variable`.
- Headings `font-semibold`; DESIGN.md says weight 500 with negative tracking.
- Status badges: rounded-full pills with spinning icons; fine as status pills but colours differ
  per state beyond the semantic set.
- Cards: `rounded-md border` everywhere, `rounded-xl shadow-sm` hero figure; no `CardHeader`
  pattern, no mono labels, no tabular numbers on several tables.
- Tables: bespoke ARIA grid (`role="table"` on divs) with virtualisation; Foundry wants `Table`
  primitives with mono headers and cards on phones.
- Landing: no walkthrough, no About me, "Install on GitHub" CTA that cannot work publicly, numbered
  circle bullets, link to a GitHub URL that is not confirmed public.
- Missing states: replays and repos error states are bare text; runs empty state has no icon;
  evals "no results" is a plain box.
- Phone: run detail sticky tab bar overlaps the header on scroll; diff file list is long before the
  first hunk; the step sheet covers the full height with no visible title on small screens.
- Components from shadcn (Sheet, Dialog, AlertDialog, Select, Slider, ToggleGroup, DropdownMenu,
  Command, Resizable, Sonner) carry the default shadcn look. They are replaced by Foundry
  components or native elements (`<dialog>`, `<select>`, `<input type="range">`).
- Charts (`recharts`) use shadcn chart tokens; only rendered when SWE-bench data exists. Replaced
  by the tables that already carry the same numbers.

## 6. Storyboard outline

Seven scenes, about 52 s, following one labelled issue from start to draft PR, then a blocked run
and a run that stops itself. Full detail in [WALKTHROUGH.md](WALKTHROUGH.md).

1. Label the issue (`demo-org/textkit#12`, "chunks() drops the last partial chunk").
2. The live run view: setup, baseline (7 passed), repo map, search, view.
3. Reproduce first: a new test fails (0 passed, 1 failed).
4. Fix and verify: one-line edit, the test passes, the full suite passes (8 passed), submit accepted.
5. Scan and open a draft PR: no findings, draft PR #13 with evidence.
6. Safeguard: the scanner blocks a patch that adds a token (`demo-org/ledger-api#44`); no PR, the
   issue gets "Needs human review".
7. Edge case: the same failing edit three times, loop detection stops the run
   (`demo-org/utils#3`), no PR, the partial trajectory is kept.
