"use client";

import { useQuery } from "@tanstack/react-query";
import { mode } from "app-mode";
import { useState } from "react";

import { CodeBlock, langForPath } from "@/components/runs/code-block";
import { StepIcon } from "@/components/runs/step-icon";
import { describeStep } from "@/components/runs/step-meta";
import { Button } from "@/design-system";
import type { Step } from "@/lib/api/types";
import { formatMs, formatTokens } from "@/lib/format";

export function StepDetail({ runId, step }: { runId: string; step: Step }) {
  const [showFull, setShowFull] = useState(false);
  const full = useQuery({
    queryKey: ["step-output", runId, step.idx],
    queryFn: () => mode.data.getStepOutput(runId, step.idx),
    enabled: showFull && step.has_full_output,
    staleTime: Infinity,
  });
  const args = step.args && Object.keys(step.args).length > 0 ? JSON.stringify(step.args, null, 2) : null;
  const pathArg = typeof step.args?.path === "string" ? step.args.path : undefined;
  const outputLang = step.tool === "view" ? langForPath(pathArg) : undefined;
  const title = describeStep(step) || "Runtime event";
  const meta = [
    step.tool ?? step.kind.replace("_", " "),
    step.duration_ms != null ? formatMs(step.duration_ms) : null,
    step.exit_code != null ? `exit ${step.exit_code}` : null,
    (step.input_tokens ?? 0) > 0 ? `${formatTokens(step.input_tokens)} tokens in` : null,
  ].filter(Boolean);

  return (
    <article aria-labelledby={`step-${step.idx}-title`} className="grid min-w-0 gap-4">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-line text-fg-2">
          <StepIcon step={step} className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 id={`step-${step.idx}-title`} className="font-mono text-sm font-medium break-words text-fg">
            {title}
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            {meta.join(", ")}
            {mode.isDemo && meta.length > 1 ? ". Durations and tokens are simulated." : ""}
          </p>
        </div>
      </header>
      {args && (
        <section className="grid gap-2">
          <h3 className="label">Arguments</h3>
          <CodeBlock code={args} lang="json" label="Tool arguments" maxHeight="14rem" />
        </section>
      )}
      <section className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="label">{showFull ? "Full output" : "Output"}</h3>
          {step.has_full_output && !showFull && (
            <Button variant="outline" size="sm" onClick={() => setShowFull(true)}>
              Show full output
            </Button>
          )}
        </div>
        {showFull && full.isPending && <p className="text-sm text-fg-muted">Loading full output</p>}
        {showFull && full.isError && (
          <p role="alert" className="flex items-center gap-2 text-sm text-danger">
            Couldn't load the full output.
            <Button variant="ghost" size="sm" onClick={() => void full.refetch()}>
              Retry
            </Button>
          </p>
        )}
        <CodeBlock
          code={(showFull && full.data) || step.output_preview || "(no output)"}
          lang={outputLang}
          label={`Output of step ${step.idx + 1}`}
        />
      </section>
    </article>
  );
}
