import type { RunStatus } from "@/lib/api/client";

export type Tone = "ok" | "bad" | "warn" | "blocked" | "live" | "idle";

export const STATUS: Record<RunStatus, { label: string; tone: Tone; active: boolean }> = {
  queued: { label: "Queued", tone: "idle", active: true },
  starting: { label: "Starting", tone: "live", active: true },
  running: { label: "Running", tone: "live", active: true },
  succeeded: { label: "Draft PR opened", tone: "ok", active: false },
  failed: { label: "Failed", tone: "bad", active: false },
  budget_exceeded: { label: "Out of budget", tone: "warn", active: false },
  blocked: { label: "Needs review", tone: "blocked", active: false },
  cancelled: { label: "Cancelled", tone: "idle", active: false },
};

export const TONE_CLASS: Record<Tone, string> = {
  ok: "text-ok bg-ok-bg",
  bad: "text-bad bg-bad-bg",
  warn: "text-warn bg-warn-bg",
  blocked: "text-blocked bg-blocked-bg",
  live: "text-live bg-live-bg",
  idle: "text-idle bg-idle-bg",
};
