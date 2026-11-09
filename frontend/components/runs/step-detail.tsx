"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { CodeBlock, langForPath } from "@/components/runs/code-block";
import { StepIcon } from "@/components/runs/step-icon";
import { describeStep } from "@/components/runs/step-meta";
import { Button } from "@/components/ui/button";
import { fetchText, type Step } from "@/lib/api/client";
import { formatMs, formatTokens } from "@/lib/format";

export function StepDetail({ runId, step }: { runId: string; step: Step }) {
  const [showFull, setShowFull] = useState(false);
  const full = useQuery({
    queryKey: ["step-output", runId, step.idx],
    queryFn: () => fetchText(`/api/runs/${runId}/steps/${step.idx}/output`),
    enabled: showFull && step.has_full_output,
    staleTime: Infinity,
  });
  const args = step.args && Object.keys(step.args).length > 0 ? JSON.stringify(step.args, null, 2) : null;
  const pathArg = typeof step.args?.path === "string" ? step.args.path : undefined;
  const outputLang = step.tool === "view" ? langForPath(pathArg) : undefined;
  const title = describeStep(step) || "Runtime event";

  return (
    <article aria-labelledby={`step-${step.idx}-title`} className="flex min-w-0 flex-col gap-4">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border">
          <StepIcon step={step} className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 id={`step-${step.idx}-title`} className="break-words font-mono text-sm font-medium">
            {title}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {step.tool ?? step.kind.replace("_", " ")}
            {step.duration_ms != null && `, ${formatMs(step.duration_ms)}`}
            {step.exit_code != null && `, exit ${step.exit_code}`}
            {(step.input_tokens ?? 0) > 0 && `, ${formatTokens(step.input_tokens)} tokens in`}
          </p>
        </div>
      </header>
      {args && (
        <section>
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Arguments</h3>
          <CodeBlock code={args} lang="json" label="Tool arguments" maxHeight="14rem" />
        </section>
      )}
      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{showFull ? "Full output" : "Output"}</h3>
          {step.has_full_output && !showFull && (
            <Button variant="outline" size="sm" className="h-9" onClick={() => setShowFull(true)}>
              Show full output
            </Button>
          )}
        </div>
        {showFull && full.isPending && <p className="text-sm text-muted-foreground">Loading full output…</p>}
        {showFull && full.isError && (
          <p role="alert" className="flex items-center gap-2 text-sm text-bad">
            Couldn't load the full output.
            <Button variant="link" className="h-auto p-0" onClick={() => void full.refetch()}>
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
