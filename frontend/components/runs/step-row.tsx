import { forwardRef, type ComponentPropsWithoutRef } from "react";

import { StepIcon } from "@/components/runs/step-icon";
import { describeStep, stepOutcome } from "@/components/runs/step-meta";
import type { Step } from "@/lib/api/client";
import { formatMs, formatTokens } from "@/lib/format";
import { cn } from "@/lib/utils";

type StepLike = Pick<
  Step,
  | "idx"
  | "kind"
  | "tool"
  | "args"
  | "output_preview"
  | "exit_code"
  | "duration_ms"
  | "input_tokens"
  | "output_tokens"
>;

interface Props extends ComponentPropsWithoutRef<"button"> {
  step: StepLike;
  selected?: boolean;
  isLast?: boolean;
}

/** One stop on the run's path: icon on the rail, what happened, how long, how many tokens. */
export const StepRow = forwardRef<HTMLButtonElement, Props>(function StepRow(
  { step, selected, isLast, className, ...rest },
  ref,
) {
  const outcome = stepOutcome(step);
  const quiet = step.kind !== "tool";
  return (
    <button
      ref={ref}
      type="button"
      data-selected={selected || undefined}
      aria-current={selected ? "step" : undefined}
      className={cn(
        "group relative grid w-full grid-cols-[2rem_1fr] gap-x-2 rounded-md px-2 py-2 text-left outline-none",
        "min-h-11 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        selected && "bg-accent hover:bg-accent",
        className,
      )}
      {...rest}
    >
      {/* rail */}
      {!isLast && (
        <span aria-hidden="true" className="absolute left-[1.5rem] top-9 bottom-[-0.5rem] w-px bg-border" />
      )}
      <span
        className={cn(
          "relative z-10 mt-0.5 flex size-7 items-center justify-center rounded-full border bg-background",
          quiet ? "text-muted-foreground" : "text-foreground",
          outcome?.tone === "bad" && "border-bad/40 text-bad",
          outcome?.tone === "ok" && "border-ok/40 text-ok",
          selected && "border-primary text-primary",
        )}
      >
        <StepIcon step={step} className="size-3.5" />
      </span>
      <span className="min-w-0">
        <span
          className={cn("block truncate text-sm", quiet ? "text-muted-foreground" : "font-mono text-[13px]")}
        >
          {describeStep(step) || (step.kind === "system" ? "Runtime" : "…")}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {outcome && (
            <span
              className={cn(outcome.tone === "ok" ? "text-ok" : outcome.tone === "bad" ? "text-bad" : "")}
            >
              {outcome.text}
            </span>
          )}
          {step.duration_ms != null && <span>{formatMs(step.duration_ms)}</span>}
          {step.kind === "tool" && (step.input_tokens ?? 0) + (step.output_tokens ?? 0) > 0 && (
            <span>
              {formatTokens(step.input_tokens)} in / {formatTokens(step.output_tokens)} out
            </span>
          )}
        </span>
      </span>
    </button>
  );
});
