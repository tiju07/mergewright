import createClient, { type Middleware } from "openapi-fetch";

import type { components, paths } from "./schema";

export type RunSummary = components["schemas"]["RunSummary"];
export type RunDetail = components["schemas"]["RunDetail"];
export type Step = components["schemas"]["StepOut"];
export type RunStatus = components["schemas"]["RunStatus"];
export type Repo = components["schemas"]["RepoOut"];
export type Me = components["schemas"]["MeOut"];
export type Finding = components["schemas"]["Finding"];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const csrf: Middleware = {
  onRequest({ request }) {
    // Every mutating request carries the header the API's CSRF check requires.
    if (request.method !== "GET") request.headers.set("X-Requested-With", "patchpilot");
    return request;
  },
};

export const api = createClient<paths>({ baseUrl: "", credentials: "include" });
api.use(csrf);

/** Unwrap an openapi-fetch result, turning HTTP errors into ApiError. */
export async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p;
  if (error !== undefined || data === undefined) {
    const detail =
      typeof error === "object" && error !== null && "detail" in error
        ? String((error as { detail: unknown }).detail)
        : response.statusText;
    throw new ApiError(response.status, detail || `Request failed (${response.status})`);
  }
  return data;
}

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  return res.text();
}

export function signInUrl(next: string): string {
  return `/api/auth/github/login?next=${encodeURIComponent(next)}`;
}
