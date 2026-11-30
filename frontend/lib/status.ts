import type { RunStatus } from "@/lib/api/types";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral" | "accent";

export const STATUS: Record<RunStatus, { label: string; tone: StatusTone; active: boolean }> = {
  queued: { label: "Queued", tone: "neutral", active: true },
  starting: { label: "Starting", tone: "accent", active: true },
  running: { label: "Running", tone: "accent", active: true },
  succeeded: { label: "Draft PR opened", tone: "success", active: false },
  failed: { label: "Failed", tone: "danger", active: false },
  budget_exceeded: { label: "Out of budget", tone: "warning", active: false },
  blocked: { label: "Needs review", tone: "warning", active: false },
  cancelled: { label: "Cancelled", tone: "neutral", active: false },
};
