import type { RunStatus } from "@/lib/api/types";
import { StatusPill } from "@/design-system";
import { STATUS } from "@/lib/status";

/** Run status as a Foundry status pill: a dot plus a word, never colour alone. */
export function StatusBadge({ status }: { status: RunStatus }) {
  const meta = STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <StatusPill status={meta.label} tone={meta.tone} />;
}
