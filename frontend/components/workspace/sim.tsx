import { mode } from "app-mode";

import { Badge } from "@/design-system";

/** Marks simulated values in the static demo. Renders nothing in the full-stack build. */
export function Simulated({ className }: { className?: string }) {
  if (!mode.isDemo) return null;
  return (
    <Badge mono className={className}>
      Simulated
    </Badge>
  );
}
