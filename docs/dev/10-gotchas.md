# 10. Gotchas and decisions

Things that look odd until you know why. Each one cost real debugging time.

## Agent and model API

- **No forced tool choice.** Sonnet/Opus 5.5 return 400 for `tool_choice: any`. We use `auto` +
  `disable_parallel_tool_use` and the loop handles "no tool call" (nudge, then stop after 3).
- **Never edit the transcript.** Editing earlier turns invalidates the prompt cache and makes the API
  reject replayed thinking blocks. Notes are appended; compaction summarises and restarts.
- **Summaries reuse the prefix.** `summarize()` sends the same system prompt and tools with
  `tool_choice: none`, so the call reads from the cache instead of paying for the transcript again.
- **Cost uses the serving model.** With server-side fallbacks a turn may be served by another model;
  `LLMTurn.model` is what's priced.
- **Unknown models cost $0** in `pricing.py` (e.g. behind a gateway). Budgets then rely on steps and
  wall time; add a price if you use another model.

## Sandbox and Docker

- **`put_archive` fails on read-only containers** and **`get_archive` can't see tmpfs**: all file IO
  goes through `exec` + tar streams ([02-sandbox.md](02-sandbox.md)).
- **The disk quota is the tmpfs size**, and tmpfs pages count against the memory limit.
- **SWE-bench images need a writable root and root user**: `SandboxSpec(read_only_root=False,
  user=None)` for that harness only.
- **The worker has the Docker socket** (root-equivalent on its host). That's why workers belong on a
  dedicated VM; sandboxes never get it.
- **On Docker Desktop the socket group is 0**; on Linux set `DOCKER_GID` (CI does).

## Libraries and versions

- **`httpx2`, not `httpx`.** githubkit, Anthropic and OpenAI SDKs moved to `httpx2`; `respx` can't
  intercept it. Tests use `httpx2.MockTransport` / `ASGITransport` and the `set_http_transport` hook.
- **arq caps redis-py below 6**, so `redis[hiredis]>=5.2,<6`, and the testcontainers Redis extra
  (which wants redis 7) isn't used; tests start a plain Redis container.
- **MinIO stopped publishing community images**, so local S3 is RustFS (same API via boto3, path-style
  addressing).
- **devpi needs a long upstream timeout**: its first lookup downloads PyPI's whole project list,
  which exceeds the 5 s default.
- **TanStack Table v9** uses `useTable`, explicit `tableFeatures` and `table.FlexRender`; React
  Compiler skips the virtualizer hook (a harmless lint warning).
- **shadcn's generated `CommandDialog`** had its title outside the dialog content (no accessible name)
  and no `<Command>` wrapper. Both are fixed in `components/ui/command.tsx`; keep the fix if you
  regenerate.

## Next.js 16

- `cacheComponents` is on: runtime data (params, `usePathname` on dynamic routes, search params) must
  sit inside `<Suspense>`, otherwise the build fails with "blocking prerender". That's why the header
  has a `SiteHeaderShell` fallback.
- Error boundaries receive `retry` (stable since 16.3), not `reset`.
- `LayoutProps`/`PageProps` are generated: `pnpm typecheck` runs `next typegen` first.
- Headers in `next.config.ts` are fixed at build time, so the CSP's HTTPS-only directive depends on
  the `NEXT_PUBLIC_SITE_URL` build arg.

## Browsers

- **Safari + `upgrade-insecure-requests` on http://localhost = unstyled page** (Chromium exempts
  localhost, Safari doesn't). Only send it when the site is HTTPS.
- **axe flags contrast mid-animation.** Wait for finite animations before scanning (the e2e helper
  does).
- **Horizontally scrollable regions must be focusable** (`tabIndex=0` + a label) or axe fails on
  phones.

## Safety

- **Issue text must never relax a rule.** Test deletions/skips need the maintainer label
  `agent:allow-test-changes`; matching words in the issue was exploitable.
- **Egress markers must match whole lines**: Python 3.13 tracebacks print the source line, which
  contains the marker string.
- **Bash can write files** (`python -c open(...).write`): reproduce-first is enforced by reverting
  premature source changes after every bash call, and protected paths are caught again by the scanner.

## GitHub and runs

- **One active run per issue is a DB constraint** (partial unique index), not an application check, so
  two simultaneous webhooks can't both start a run. After the losing insert rolls back, ORM objects
  are expired; capture ids before (see `_trigger`).
- **Webhook handling happens in the worker.** The route only verifies, dedupes and enqueues, so it
  answers well within GitHub's timeout.
- **Installation tokens never reach git config**: `GIT_CONFIG_*` env vars for one command.
- **Runs are never retried automatically** (`max_tries = 1`): a retry would spend money and post
  comments twice.
- **Demo-mode runs must not claim a model**: replay runs are labelled `recorded replay (no LLM)`.
