import {
  Cog,
  FilePen,
  FilePlus2,
  FileText,
  FlaskConical,
  MessageSquareText,
  Search,
  Send,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";

import type { Step } from "@/lib/api/types";

export const TOOL_ICON: Record<string, LucideIcon> = {
  search: Search,
  view: FileText,
  bash: SquareTerminal,
  edit: FilePen,
  create_file: FilePlus2,
  run_tests: FlaskConical,
  submit: Send,
};

export function stepIconFor(step: Pick<Step, "kind" | "tool">): LucideIcon {
  if (step.kind === "thought_summary") return MessageSquareText;
  if (step.kind === "system") return Cog;
  return TOOL_ICON[step.tool ?? ""] ?? SquareTerminal;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : JSON.stringify(v);
}

/** One line a person can scan: what the step did, in the tool's own terms. */
export function describeStep(step: Pick<Step, "kind" | "tool" | "args" | "output_preview">): string {
  const a = step.args ?? {};
  const firstLine = (step.output_preview ?? "").split("\n")[0] ?? "";
  if (step.kind !== "tool") return firstLine;
  switch (step.tool) {
    case "search":
      return `Search ${str(a.pattern)}${a.path_glob ? ` in ${str(a.path_glob)}` : ""}`;
    case "view": {
      const range = a.end ? `:${str(a.start ?? 1)}-${str(a.end)}` : a.start ? `:${str(a.start)}` : "";
      return `View ${str(a.path)}${range}`;
    }
    case "bash":
      return str(a.cmd);
    case "edit":
      return `Edit ${str(a.path)}`;
    case "create_file":
      return `Create ${str(a.path)}`;
    case "run_tests":
      return a.selector ? `Run ${str(a.selector)}` : "Run full test suite";
    case "submit":
      return "Submit for verification";
    default:
      return step.tool ?? "Tool call";
  }
}

export type OutcomeTone = "success" | "danger" | "neutral";

/** Outcome shown under the row: tests summary, a refusal, an error, or nothing. */
export function stepOutcome(step: Pick<Step, "tool" | "exit_code" | "output_preview">): {
  text: string;
  tone: OutcomeTone;
} | null {
  const first = (step.output_preview ?? "").split("\n")[0] ?? "";
  if (step.tool === "run_tests" || step.tool === "submit") {
    if (/^(PASSED|Submitted)/.test(first))
      return { text: first.replace(/^Submitted\.\s*/, "Accepted. "), tone: "success" };
    if (/^(FAILED|Rejected|TIMED OUT|NO TESTS)/.test(first)) return { text: first, tone: "danger" };
  }
  if (first.startsWith("Refused")) return { text: "Refused by policy", tone: "danger" };
  if (step.tool === "edit" && first.startsWith("old_str "))
    return { text: "Edit did not apply", tone: "danger" };
  if (step.exit_code != null && step.exit_code !== 0 && step.tool !== "search")
    return { text: `exit ${step.exit_code}`, tone: "danger" };
  return null;
}
