import { InstallAction, RequireSignIn, UserMenu } from "@/components/workspace/account";
import { api, fetchText, signInUrl, unwrap } from "@/lib/api/client";
import { ApiError, type Step } from "@/lib/api/types";
import { streamEvents } from "@/lib/sse";

import type { DataApi, Mode, RunEvent } from "./types";

/** The full-stack build: every call goes to the FastAPI backend through the generated client. */

const PROTECTED = ["/runs", "/repos"];

async function listSteps(runId: string): Promise<Step[]> {
  const out: Step[] = [];
  let cursor = -1;
  for (;;) {
    const page = await unwrap(
      api.GET("/api/runs/{run_id}/steps", {
        params: { path: { run_id: runId }, query: { cursor, limit: 1000 } },
      }),
    );
    out.push(...page.items);
    if (!page.next_cursor) return out;
    cursor = Number(page.next_cursor);
  }
}

const data: DataApi = {
  listRuns: (query) =>
    unwrap(
      api.GET("/api/runs", {
        params: {
          query: {
            limit: query.limit,
            ...(query.cursor && { cursor: query.cursor }),
            ...(query.status && { status: query.status }),
            ...(query.repo && { repo: query.repo }),
            ...(query.q && { q: query.q }),
          },
        },
      }),
    ),
  getRun: (id) => unwrap(api.GET("/api/runs/{run_id}", { params: { path: { run_id: id } } })),
  listSteps,
  streamRun: (id, { after, signal, onState, onEvent }) =>
    streamEvents({
      url: (a) => `/api/runs/${id}/steps/stream?after=${a}`,
      initialAfter: after,
      signal,
      onState,
      isTerminal: (m) => m.event === "done",
      onMessage: (msg) => onEvent({ event: msg.event, data: JSON.parse(msg.data) } as RunEvent),
    }),
  getPatch: (id) => fetchText(`/api/runs/${id}/patch`),
  getStepOutput: (id, idx) => fetchText(`/api/runs/${id}/steps/${idx}/output`),
  cancelRun: async (id) => {
    await unwrap(api.POST("/api/runs/{run_id}/cancel", { params: { path: { run_id: id } } }));
  },
  listReplays: () => unwrap(api.GET("/api/replays")),
  listRepos: () => unwrap(api.GET("/api/repos")),
  updateRepo: (id, enabled) =>
    unwrap(api.PATCH("/api/repos/{repo_id}", { params: { path: { repo_id: id } }, body: { enabled } })),
};

export const mode: Mode = {
  isDemo: false,
  data,
  paths: {
    runs: "/runs",
    run: (id) => `/runs/${id}`,
    replays: "/replays",
    repos: "/repos",
    signIn: signInUrl("/runs"),
  },
  RequireSignIn,
  Account: UserMenu,
  InstallAction,
  onError(error) {
    // Session expired while on a signed-in page: go back through sign-in and return here.
    if (!(error instanceof ApiError) || error.status !== 401) return;
    const path = window.location.pathname;
    if (PROTECTED.some((p) => path === p || path.startsWith(`${p}/`))) {
      window.location.assign(signInUrl(path + window.location.search));
    }
  },
};
