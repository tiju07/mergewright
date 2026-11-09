import { createElement } from "react";

import { stepIconFor } from "@/components/runs/step-meta";
import type { Step } from "@/lib/api/client";

/** Icons are module-level components; looking one up per step is not "creating" a component. */
export function StepIcon({ step, className }: { step: Pick<Step, "kind" | "tool">; className?: string }) {
  return createElement(stepIconFor(step), { className, "aria-hidden": true });
}
