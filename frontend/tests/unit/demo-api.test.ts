import { describe, expect, it } from "vitest";

import { LIVE_DONE_AT_LOAD, LIVE_RUN_ID, LIVE_STEP_MS, RUNS } from "@/fixtures/runs";
import { createDemoApi } from "@/lib/demo/api";
import type { RunEvent } from "@/lib/mode/types";

const LIVE_TOTAL = RUNS.find((r) => r.id === LIVE_RUN_ID)!.steps.length;

function clock(start = Date.UTC(2026, 10, 22, 12)) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

const fast = { read: 0, write: 0 };

describe("demo API", () => {
  it("lists runs newest first, filters and pages", async () => {
    const api = createDemoApi(fast);
    const all = await api.listRuns({ limit: 50 });
    expect(all.items[0]?.id).toBe(LIVE_RUN_ID);
    expect(all.items).toHaveLength(RUNS.length);
    expect((await api.listRuns({ limit: 50, status: "blocked" })).items.map((r) => r.id)).toEqual([
      "r-ledger-api-44",
    ]);
    expect((await api.listRuns({ limit: 50, repo: "demo-org/textkit" })).items).toHaveLength(3);
    expect((await api.listRuns({ limit: 50, q: "#44" })).items.map((r) => r.issue_number)).toEqual([44]);
    const page = await api.listRuns({ limit: 3 });
    expect(page.next_cursor).toBe("3");
    expect((await api.listRuns({ limit: 3, cursor: "6" })).next_cursor).toBeNull();
  });

  it("plays the live run as a function of time, then opens a draft PR", async () => {
    const c = clock();
    const api = createDemoApi(fast, c.now);
    expect((await api.getRun(LIVE_RUN_ID)).status).toBe("running");
    expect(await api.listSteps(LIVE_RUN_ID)).toHaveLength(LIVE_DONE_AT_LOAD);
    c.advance(LIVE_STEP_MS * 2);
    expect(await api.listSteps(LIVE_RUN_ID)).toHaveLength(LIVE_DONE_AT_LOAD + 2);
    c.advance(LIVE_STEP_MS * LIVE_TOTAL);
    const done = await api.getRun(LIVE_RUN_ID);
    expect(done.status).toBe("succeeded");
    expect(done.pr_number).toBe(2);
    expect(done.has_patch).toBe(true);
    expect(await api.getPatch(LIVE_RUN_ID)).toContain("tests/test_chunks_partial.py");
  });

  it("streams the remaining steps, then done", async () => {
    const api = createDemoApi(fast);
    const events: RunEvent[] = [];
    const states: string[] = [];
    await api.streamRun(LIVE_RUN_ID, {
      after: LIVE_DONE_AT_LOAD - 1,
      signal: new AbortController().signal,
      onState: (s) => states.push(s),
      onEvent: (e) => events.push(e),
    });
    const steps = events.filter((e) => e.event === "step");
    expect(steps).toHaveLength(LIVE_TOTAL - LIVE_DONE_AT_LOAD);
    expect(events.at(-1)).toEqual({ event: "done", data: { status: "succeeded" } });
    expect(states.at(-1)).toBe("closed");
  }, 30_000);

  it("cancels the live run and refuses to cancel a finished one", async () => {
    const c = clock();
    const api = createDemoApi(fast, c.now);
    await api.cancelRun(LIVE_RUN_ID);
    c.advance(LIVE_STEP_MS * 5);
    const run = await api.getRun(LIVE_RUN_ID);
    expect(run.status).toBe("cancelled");
    expect(run.failure_reason).toMatch(/simulated/);
    expect(await api.listSteps(LIVE_RUN_ID)).toHaveLength(LIVE_DONE_AT_LOAD);
    await expect(api.cancelRun("r-textkit-12")).rejects.toThrow(/already finished/);
  });

  it("toggles a repository in memory only", async () => {
    const api = createDemoApi(fast);
    const utils = (await api.listRepos()).find((r) => r.full_name === "demo-org/utils")!;
    expect(utils.enabled).toBe(false);
    expect((await api.updateRepo(utils.id, true)).enabled).toBe(true);
    expect((await createDemoApi(fast).listRepos()).find((r) => r.id === utils.id)?.enabled).toBe(false);
  });

  it("shows outcomes only once a run has finished, and 404s for unknown runs", async () => {
    const api = createDemoApi(fast);
    const live = await api.getRun(LIVE_RUN_ID);
    expect(live.scanner_findings).toBeNull();
    expect(live.pr_number).toBeNull();
    const blocked = await api.getRun("r-ledger-api-44");
    expect(blocked.scanner_findings?.[0]?.rule).toBe("secret:github-token");
    await expect(api.getRun("nope")).rejects.toMatchObject({ status: 404 });
    expect(await api.getStepOutput("r-textkit-12", 0)).toContain("7 passed");
  });

  it("lists only public finished runs as replays", async () => {
    const replays = await createDemoApi(fast).listReplays();
    expect(replays.every((r) => r.is_public && r.status === "succeeded")).toBe(true);
    expect(replays.map((r) => r.issue_number).sort()).toEqual([12, 18, 21]);
  });
});
