import { REPOS } from "@/fixtures/repos";
import {
  LIVE_DONE_AT_LOAD,
  LIVE_RUN_ID,
  LIVE_STEP_MS,
  MODEL,
  OWNER,
  RUNS,
  type RunFixture,
} from "@/fixtures/runs";
import { ApiError, type Repo, type RunDetail, type RunSummary, type Step } from "@/lib/api/types";
import type { DataApi, RunsQuery } from "@/lib/mode/types";

/**
 * The static demo's backend: the same DataApi as the HTTP client, answered from fixtures. Writes
 * change an in-memory store so the UI feels alive; nothing persists and a reload resets it. Reads
 * wait a little and writes about a second, so loading states show.
 *
 * The live run is a pure function of time since the store was created: it starts part way through
 * and reveals one step every LIVE_STEP_MS, so the list, the run page and its stream always agree.
 */

export interface Delays {
  read: number;
  write: number;
}

const BUDGET = { max_steps: 40, max_cost_usd: "1.50", max_wall_s: 1200 };
/** Simulated model time per turn, added to wall time. */
const TURN_MS = 2400;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });
}

const clone = <T>(v: T): T => structuredClone(v);

/** Simulated token counts: the prompt grows with every turn. */
function tokens(i: number): { input: number; output: number } {
  return { input: 2600 + i * 410, output: 70 + ((i * 37) % 150) };
}

const cost = (input: number, output: number) => input * 0.0000009 + output * 0.000015; // cached-heavy prompt

export interface Materialized {
  fx: RunFixture;
  steps: Step[];
  /** ms offset of each step from the run start */
  offsets: number[];
}

/** Turns a fixture's step specs into API steps with simulated durations, tokens and timestamps. */
export function materialize(fx: RunFixture, startMs: number): Materialized {
  let at = 0;
  const offsets: number[] = [];
  const steps = fx.steps.map((s, idx): Step => {
    const model = s.kind !== "system";
    at += (model ? TURN_MS : 0) + (s.ms ?? 0);
    offsets.push(at);
    const tk = s.kind === "tool" ? tokens(idx) : null;
    return {
      idx,
      kind: s.kind,
      tool: s.tool,
      args: s.args,
      output_preview: s.out,
      has_full_output: s.full !== undefined,
      exit_code: s.exit,
      duration_ms: s.ms,
      input_tokens: tk?.input ?? null,
      output_tokens: tk?.output ?? null,
      created_at: new Date(startMs + at).toISOString(),
    };
  });
  return { fx, steps, offsets };
}

export type DemoApi = DataApi & { clockStart: number };

export function createDemoApi(
  delays: Delays = { read: 200, write: 1000 },
  now: () => number = Date.now,
): DemoApi {
  const t0 = now();
  const liveStart = t0 - LIVE_DONE_AT_LOAD * LIVE_STEP_MS;
  const runs = new Map<string, Materialized>(
    RUNS.map((fx) => [
      fx.id,
      materialize(fx, fx.id === LIVE_RUN_ID ? liveStart : t0 - fx.startedMinutesAgo * 60_000),
    ]),
  );
  const repos: Repo[] = clone(REPOS);
  /** Live run cancelled after this many steps (simulated cancel). */
  let cancelledAt: number | null = null;

  function visibleCount(m: Materialized): number {
    if (m.fx.id !== LIVE_RUN_ID) return m.steps.length;
    const played = LIVE_DONE_AT_LOAD + Math.floor((now() - t0) / LIVE_STEP_MS);
    return Math.min(m.steps.length, cancelledAt ?? played);
  }

  function detail(m: Materialized): RunDetail {
    const { fx } = m;
    const shown = visibleCount(m);
    const done = shown >= m.steps.length;
    const cancelled = fx.id === LIVE_RUN_ID && cancelledAt !== null;
    const status = cancelled ? "cancelled" : done ? fx.status : "running";
    const finished = status !== "running";
    const steps = m.steps.slice(0, shown);
    const toolSteps = steps.filter((s) => s.kind === "tool");
    const input = toolSteps.reduce((n, s) => n + (s.input_tokens ?? 0), 0);
    const output = toolSteps.reduce((n, s) => n + (s.output_tokens ?? 0), 0);
    const startMs = new Date(m.steps[0]?.created_at ?? t0).getTime() - (m.offsets[0] ?? 0);
    const succeeded = status === "succeeded";
    const showOutcome = finished && !cancelled;
    return {
      id: fx.id,
      repo_full_name: `${OWNER}/${fx.repo}`,
      issue_number: fx.issueNumber,
      issue_title: fx.title,
      issue_url: null,
      pr_number: succeeded ? fx.prNumber : null,
      pr_url: null,
      status,
      trigger: fx.trigger,
      triggered_by: fx.triggeredBy,
      model: MODEL,
      is_public: fx.isPublic,
      steps: toolSteps.length,
      cost_usd: cost(input, output).toFixed(4),
      input_tokens: Math.round(input * 0.3),
      cache_read_tokens: Math.round(input * 0.7),
      output_tokens: output,
      created_at: new Date(startMs - 4000).toISOString(),
      started_at: new Date(startMs).toISOString(),
      finished_at: finished ? (steps.at(-1)?.created_at ?? null) : null,
      wall_s: finished ? Math.round((m.offsets[shown - 1] ?? 0) / 100) / 10 : null,
      budget: BUDGET,
      can_cancel: !finished,
      failure_reason: cancelled
        ? `cancelled by a maintainer after ${toolSteps.length} steps (simulated)`
        : showOutcome
          ? fx.failureReason
          : null,
      has_patch: showOutcome && fx.patch !== null,
      scanner_findings: showOutcome ? fx.findings : null,
      repro_test_path: shown > 6 || fx.id !== LIVE_RUN_ID ? fx.reproTestPath : null,
      reproduced: shown > 7 || fx.id !== LIVE_RUN_ID ? fx.reproduced : null,
      tests_passed: showOutcome ? fx.testsPassed : null,
      suite_summary: showOutcome ? fx.suite : shown > 0 ? { baseline: fx.suite.baseline } : null,
    };
  }

  const summary = ({
    id,
    repo_full_name,
    issue_number,
    issue_title,
    issue_url,
    pr_number,
    pr_url,
    status,
    trigger,
    model,
    is_public,
    steps,
    cost_usd,
    created_at,
    finished_at,
    wall_s,
  }: RunDetail): RunSummary => ({
    id,
    repo_full_name,
    issue_number,
    issue_title,
    issue_url,
    pr_number,
    pr_url,
    status,
    trigger,
    model,
    is_public,
    steps,
    cost_usd,
    created_at,
    finished_at,
    wall_s,
  });

  function get(id: string): Materialized {
    const m = runs.get(id);
    if (!m) throw new ApiError(404, "Run not found");
    return m;
  }

  const all = () => [...runs.values()].map(detail).sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    clockStart: t0,

    async listRuns(query: RunsQuery) {
      await sleep(delays.read);
      const q = query.q?.trim().toLowerCase().replace(/^#/, "");
      const items = all()
        .filter((r) => !query.status || r.status === query.status)
        .filter((r) => !query.repo || r.repo_full_name === query.repo)
        .filter((r) => !q || r.issue_title.toLowerCase().includes(q) || String(r.issue_number) === q)
        .map(summary);
      const from = Number(query.cursor ?? 0);
      const page = items.slice(from, from + query.limit);
      const next = from + query.limit < items.length ? String(from + query.limit) : null;
      return { items: page, next_cursor: next };
    },

    async getRun(id) {
      await sleep(delays.read);
      return detail(get(id));
    },

    async listSteps(id) {
      await sleep(delays.read);
      const m = get(id);
      return clone(m.steps.slice(0, visibleCount(m)));
    },

    async streamRun(id, { after, signal, onState, onEvent }) {
      const m = get(id);
      onState("connecting");
      try {
        await sleep(delays.read, signal);
        onState("open");
        let sent = after;
        for (;;) {
          const shown = visibleCount(m);
          for (const step of m.steps.slice(sent + 1, shown)) {
            onEvent({ event: "step", data: clone(step) });
            sent = step.idx;
          }
          const d = detail(m);
          onEvent({ event: "budget", data: { steps: d.steps, cost_usd: d.cost_usd } });
          if (d.status !== "running") {
            onEvent({ event: "done", data: { status: d.status } });
            break;
          }
          const nextDue = t0 + (shown + 1 - LIVE_DONE_AT_LOAD) * LIVE_STEP_MS;
          await sleep(Math.max(50, nextDue - now()), signal);
        }
      } catch {
        // aborted: the page went away
      }
      onState("closed");
    },

    async getPatch(id) {
      await sleep(delays.read);
      const m = get(id);
      const d = detail(m);
      if (!d.has_patch || !m.fx.patch) throw new ApiError(404, "No patch for this run");
      return m.fx.patch;
    },

    async getStepOutput(id, idx) {
      await sleep(delays.read);
      const spec = get(id).fx.steps[idx];
      if (!spec) throw new ApiError(404, "Step not found");
      return spec.full ?? spec.out;
    },

    async cancelRun(id) {
      await sleep(delays.write);
      const m = get(id);
      if (detail(m).status !== "running") throw new ApiError(409, "This run has already finished.");
      cancelledAt = visibleCount(m);
    },

    async listReplays() {
      await sleep(delays.read);
      return all()
        .filter((r) => r.is_public && r.status !== "running")
        .map(summary);
    },

    async listRepos() {
      await sleep(delays.read);
      return clone(repos);
    },

    async updateRepo(id, enabled) {
      await sleep(delays.write * 0.8);
      const repo = repos.find((r) => r.id === id);
      if (!repo) throw new ApiError(404, "Repository not found");
      repo.enabled = enabled;
      return clone(repo);
    },
  };
}
