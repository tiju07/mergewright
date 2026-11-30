# 6. Frontend (`frontend/`)

Next.js 16 (App Router, `cacheComponents` + partial prefetching), React 19, TypeScript strict,
Tailwind 4, shadcn/ui on Radix, TanStack Query/Table/Virtual, Shiki, react-diff-view, Recharts.

> Next.js 16 differs from older versions: read `node_modules/next/dist/docs/` before changing
> routing, caching or error boundaries (see `frontend/AGENTS.md`).

## Routes (`app/`)

| Route | File | Rendering | Notes |
|---|---|---|---|
| `/` | `app/(marketing)/page.tsx` | static | hero, looping demo, how it works, safety model, eval highlights (only if measured) |
| `/replays` | `app/replays/page.tsx` + `components/runs/replays-view.tsx` | static shell, client data | public finished demo runs |
| `/runs` | `app/runs/page.tsx` + `runs-view.tsx` | static shell, client data | sign-in prompt when anonymous |
| `/runs/[id]` | `app/runs/[id]/page.tsx` + `run-detail-view.tsx` | partial prerender | params awaited inside `<Suspense>` |
| `/repos` | `app/repos/page.tsx` + `components/repos-view.tsx` | static shell, client data | `.agent.yml` help is static |
| `/evals` | `app/evals/page.tsx` | static | data imported from `data/evals-summary.json` at build |
| `/signin/error` | `app/signin/error/page.tsx` | static + `useSearchParams` in Suspense | explains OAuth failures |
| errors | `not-found.tsx`, `error.tsx` (uses `retry`), `global-error.tsx` (self-contained styles) | | |
| SEO | `robots.ts`, `sitemap.ts`, `opengraph-image.tsx`, metadata in `layout.tsx` | | |

`app/layout.tsx` sets fonts (Geist, Geist Mono), metadata, the skip link, `<main id="main">`, and
mounts `Providers`, the header (inside `<Suspense>`: on dynamic routes `usePathname` is runtime data,
so a `SiteHeaderShell` without active state is the prerendered fallback), footer, command palette and
shortcut help.

## Data layer

- **Typed client** (`lib/api/client.ts`): `openapi-fetch` over `lib/api/schema.d.ts`, generated from
  the backend's OpenAPI by `make types` (CI fails if the committed files drift). A middleware adds
  `X-Requested-With: mergewright` to every non-GET request (the API's CSRF check). `unwrap()` turns
  errors into `ApiError(status, message)`.
- **Queries** (`components/layout/providers.tsx`): one `QueryClient`; no retries on 4xx; a global
  handler sends you through sign-in (`?next=` the current page) when a protected page gets a 401.
- **Runs list**: `useInfiniteQuery` with the API cursor; polls every 5 s while any visible run is
  active (live status without a socket per row).
- **Run detail** (`lib/hooks/use-run.ts`): two queries (`["run", id]`, `["steps", id]`, all pages
  fetched up front), then, if the run is active, an SSE stream that patches the query cache:
  `step` → merge by idx; `budget` → update steps/cost on the run; `status`/`done` → refetch the run
  (and the steps on `done`). It also produces a throttled screen-reader announcement (at most every 5 s).

## SSE client (`lib/sse.ts`)

- `SseParser` handles chunk boundaries, CRLF, comments, multi-line `data`, and carries the last `id`.
- `streamEvents` uses `fetch` with `credentials: include` (not `EventSource`), reconnects with
  exponential backoff + jitter, resumes with `?after=<last id>`, stops on a terminal message (`done`)
  or on 401/403/404, and reports `connecting/open/reconnecting/closed` (the run page shows
  "Reconnecting…").

## Run detail screen (`components/runs/`)

```
RunDetailView
├─ RunHeader          title, status, repo/trigger/model, Issue / Draft PR links, Cancel (AlertDialog)
├─ BudgetMeters       role=meter ×3; wall time ticks client-side while active
├─ Tabs               Timeline · Diff · Tests · Summary · Safety (sticky bar on phones)
│  ├─ Timeline        ReplayControls (finished runs) + StepTimeline (+ StepDetail)
│  ├─ Diff            DiffView (lazy): file list, split ≥1024 px else unified, per-file collapse
│  ├─ Tests           repro before/after, baseline vs final table, new failures
│  ├─ Summary         agent's summary + root cause (from the submit step's args), token/cost facts
│  └─ Safety          scanner findings table
```

- **Layout by breakpoint**: ≥1024 px a resizable split (timeline | detail); 640–1023 px detail in a
  right-side `Sheet`; <640 px a full-height bottom sheet. Hooks in `lib/hooks/use-media-query.ts`.
- **StepTimeline** is virtualised (`useVirtualizer`, dynamic row measurement), auto-follows new steps
  while you're at the bottom, shows "Jump to latest" when you scroll up, and supports `j`/`k`.
- **StepRow** (`step-row.tsx`) is the visual unit: icon on a vertical rail, a one-line description
  (`step-meta.ts::describeStep`, e.g. `Run tests/test_x.py::t`), outcome (`PASSED…`/`FAILED…`/exit
  code/"Refused by policy"), duration, tokens (only when non-zero). The landing demo reuses it.
- **StepDetail** shows arguments (JSON, highlighted) and the output preview; "Show full output"
  fetches `/api/runs/{id}/steps/{idx}/output`.
- **Replay** (`lib/replay.ts`): a pure reducer: `play` (restarts at 0 from the end), `pause`, `toggle`,
  `tick`, `seek` (clamped), `speed` (1/2/4), `reset`. The view slices the step list to `position`;
  while playing, the newest revealed step is the selected one. Space toggles; the slider's thumb
  carries the accessible label.

## Rendering untrusted output

`components/runs/code-block.tsx` is the only place tool output is shown. It renders **text nodes
only**: ANSI SGR codes become colour classes (`lib/ansi.ts::parseAnsi`; cursor moves, OSC links and
control characters are dropped), and Shiki is used through `codeToTokens` (inline styles per token),
never `codeToHtml`. Shiki is dynamically imported, so it never ships in the initial bundle. Long lines
scroll inside the block (`tabIndex=0` so keyboards can scroll it).

## Design system

- Tokens in `app/globals.css` (`:root` / `.dark`): cool neutrals, cobalt primary, status colours
  `ok / bad / warn / blocked / live / idle` with tinted backgrounds, diff colours, chart colours.
  Every text/background pair was checked to WCAG AA (min 5.07:1 light, 6.67:1 dark).
- Status is never colour alone: `StatusBadge` always pairs an icon and a label (`lib/status.ts` maps
  status → label + tone).
- Theme via `next-themes` (system default + toggle). Motion is disabled under
  `prefers-reduced-motion`; the landing demo also has a pause button.
- Touch targets are ≥44 px on mobile (`h-11`/`size-11` patterns).
- shadcn components live in `components/ui/` (generated; two edits: `command.tsx` puts the dialog
  title inside the content and wraps children in `<Command>`, and `slider.tsx` moves `aria-label`
  onto the thumb, which is the focusable element).

## Keyboard

`⌘K`/`Ctrl+K` palette (`command-palette.tsx`: search runs by title or `#number`, go to pages, switch
theme), `?` help (`shortcut-help.tsx`), `j`/`k` steps, Space replay. `lib/hooks/use-hotkeys.ts`
ignores keys while typing in inputs and uses `useEffectEvent` so handlers always see fresh state.

## Security headers (`next.config.ts`)

CSP with `script-src 'self' 'unsafe-inline'` (static pages can't carry per-request nonces; Next's
bootstrap scripts are inline), `connect-src 'self'`, `frame-ancestors 'none'`, plus nosniff, referrer,
permissions and COOP headers. `upgrade-insecure-requests` is added **only when
`NEXT_PUBLIC_SITE_URL` is https**: Safari applies it even on `http://localhost` and every stylesheet
then fails. Headers are compiled at build time, so the URL is a Docker build arg.

## Brand

The product name is one constant: `PRODUCT_NAME` in `.env` → build arg `NEXT_PUBLIC_PRODUCT_NAME` →
`lib/brand.ts` (frontend) and `Settings.product_name` (backend).

## Testing

- Vitest (`tests/unit/`): SSE parser + reconnect/resume, ANSI, formatters, replay reducer.
- Playwright (`tests/e2e/`, config in `playwright.config.ts`): four device projects, axe (no
  serious/critical) in light and dark, 320 px overflow, sign-in → list → detail → tabs → PR link,
  blocked run, replay controls, live streaming + cancel (triggered by a signed webhook from the test),
  keyboard shortcuts. Screenshots are attached per device/theme.
- Lighthouse CI (`lighthouserc.json`): mobile budgets on `/`, `/replays`, `/evals`.
