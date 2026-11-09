import { Ban, CheckCircle2, CircleDashed, Clock, Loader2, ShieldAlert, Wallet, XCircle } from "lucide-react";

import type { RunStatus } from "@/lib/api/client";
import { STATUS, TONE_CLASS } from "@/lib/status";
import { cn } from "@/lib/utils";

const ICON: Record<RunStatus, typeof Clock> = {
  queued: Clock,
  starting: Loader2,
  running: Loader2,
  succeeded: CheckCircle2,
  failed: XCircle,
  budget_exceeded: Wallet,
  blocked: ShieldAlert,
  cancelled: Ban,
};

export function StatusBadge({ status, className }: { status: RunStatus; className?: string }) {
  const meta = STATUS[status] ?? { label: status, tone: "idle" as const };
  const Icon = ICON[status] ?? CircleDashed;
  const spinning = status === "running" || status === "starting";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONE_CLASS[meta.tone],
        className,
      )}
    >
      <Icon className={cn("size-3.5", spinning && "motion-safe:animate-spin")} aria-hidden="true" />
      {meta.label}
    </span>
  );
}
