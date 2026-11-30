import { forwardRef, type ComponentPropsWithoutRef } from "react";

import { StepIcon } from "@/components/runs/step-icon";
import { describeStep, stepOutcome } from "@/components/runs/step-meta";
import { cn } from "@/design-system";
import type { Step } from "@/lib/api/types";
import { formatMs, formatTokens } from "@/lib/format";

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

const OUTCOME = { success: "text-success", danger: "text-danger", neutral: "" } as const;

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
      aria-current={selected ? "step" : undefined}
      className={cn(
        "group relative grid min-h-11 w-full grid-cols-[2rem_1fr] gap-x-2 rounded-md px-2 py-2 text-left",
        "transition-colors duration-100 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
        selected && "bg-accent-soft hover:bg-accent-soft",
        className,
      )}
      {...rest}
    >
      {!isLast && <span aria-hidden className="absolute top-9 bottom-[-0.5rem] left-[1.5rem] w-px bg-line" />}
      <span
        className={cn(
          "relative z-10 mt-0.5 grid size-7 place-items-center rounded-full border border-line bg-bg",
          quiet ? "text-fg-muted" : "text-fg",
          outcome?.tone === "danger" && "border-danger/40 text-danger",
          outcome?.tone === "success" && "border-success/40 text-success",
          selected && "border-accent text-accent-ink",
        )}
      >
        <StepIcon step={step} className="size-3.5" />
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            "block truncate",
            quiet
              ? cn("text-[13px]", selected ? "text-fg-2" : "text-fg-muted")
              : "font-mono text-[13px] text-fg",
          )}
        >
          {describeStep(step) || (step.kind === "system" ? "Runtime" : "Thinking")}
        </span>
        {/* On the selected row's accent tint, muted text falls below AA; the body colour passes. */}
        <span
          className={cn(
            "mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs",
            selected ? "text-fg-2" : "text-fg-muted",
          )}
        >
          {outcome && <span className={OUTCOME[outcome.tone]}>{outcome.text}</span>}
          {step.duration_ms != null && <span className="tabular">{formatMs(step.duration_ms)}</span>}
          {step.kind === "tool" && (step.input_tokens ?? 0) + (step.output_tokens ?? 0) > 0 && (
            <span className="tabular">
              {formatTokens(step.input_tokens)} in / {formatTokens(step.output_tokens)} out
            </span>
          )}
        </span>
      </span>
    </button>
  );
});
