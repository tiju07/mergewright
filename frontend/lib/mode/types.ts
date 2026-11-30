import type { ComponentType, ReactNode } from "react";

import type { Repo, RunDetail, RunPage, RunStatus, RunSummary, Step } from "@/lib/api/types";
import type { StreamState } from "@/lib/sse";

export interface RunsQuery {
  cursor?: string;
  limit: number;
  status?: RunStatus;
  repo?: string;
  q?: string;
}

/** Events of a run's live stream; the same shapes the SSE endpoint sends. */
export type RunEvent =
  | { event: "step"; data: Step }
  | { event: "budget"; data: { steps?: number; cost_usd?: string } }
  | { event: "status"; data: { status: RunStatus } }
  | { event: "done"; data: { status: RunStatus } };

export interface StreamHandlers {
  /** Index of the last step already shown; the stream resumes after it. */
  after: number;
  signal: AbortSignal;
  onState: (state: StreamState) => void;
  onEvent: (event: RunEvent) => void;
}

/**
 * Everything the screens need from the backend, typed with the generated OpenAPI schemas.
 * lib/mode/full.tsx implements it with the HTTP client, lib/mode/static.tsx with fixtures.
 * Methods throw ApiError on failure.
 */
export interface DataApi {
  listRuns(query: RunsQuery): Promise<RunPage>;
  getRun(id: string): Promise<RunDetail>;
  /** Every step of a run, all pages merged. */
  listSteps(id: string): Promise<Step[]>;
  /** Live steps of an active run. Resolves when the run ends or the signal aborts. */
  streamRun(id: string, handlers: StreamHandlers): Promise<void>;
  getPatch(id: string): Promise<string>;
  getStepOutput(id: string, idx: number): Promise<string>;
  /** Asks the run to stop after its current step. */
  cancelRun(id: string): Promise<void>;
  listReplays(): Promise<RunSummary[]>;
  listRepos(): Promise<Repo[]>;
  updateRepo(id: number, enabled: boolean): Promise<Repo>;
}

export interface Mode {
  /** True in the static demo build. Screens use it to label simulated values. */
  isDemo: boolean;
  data: DataApi;
  paths: {
    runs: string;
    run: (id: string) => string;
    replays: string;
    repos: string;
    signIn: string;
  };
  /** Wraps pages that need an account: the full build asks to sign in, the demo is open. */
  RequireSignIn: ComponentType<{ what: string; next: string; children: ReactNode }>;
  /** Bottom of the sidebar: the account menu, or a note that the demo has no accounts. */
  Account: ComponentType;
  /** Action under an empty runs list: install the GitHub App (full build only). */
  InstallAction: ComponentType;
  /** Called for every failed query or mutation (the full build sends a signed-out user to sign in). */
  onError?: (error: unknown) => void;
}
