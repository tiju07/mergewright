/** API types generated from the backend OpenAPI schema. Types only: importing this adds no code. */
import type { components } from "./schema";

export type RunSummary = components["schemas"]["RunSummary"];
export type RunDetail = components["schemas"]["RunDetail"];
export type Step = components["schemas"]["StepOut"];
export type StepKind = components["schemas"]["StepKind"];
export type RunStatus = components["schemas"]["RunStatus"];
export type RunTrigger = components["schemas"]["RunTrigger"];
export type Repo = components["schemas"]["RepoOut"];
export type Me = components["schemas"]["MeOut"];
export type Finding = components["schemas"]["Finding"];
export type RunPage = components["schemas"]["Page_RunSummary_"];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
