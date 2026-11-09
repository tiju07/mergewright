"use client";

import { CircleDot, GitPullRequestDraft, Pause, Play, Tag } from "lucide-react";
import { useEffect, useState } from "react";

import { StepRow } from "@/components/runs/step-row";
import type { Step } from "@/lib/api/client";
import { usePrefersReducedMotion } from "@/lib/hooks/use-media-query";
import { cn } from "@/lib/utils";

type DemoStep = Pick<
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

const s = (
  idx: number,
  tool: string,
  args: Record<string, unknown>,
  out: string,
  ms: number,
  exit: number | null = 0,
): DemoStep => ({
  idx,
  kind: "tool",
  tool,
  args,
  output_preview: out,
  exit_code: exit,
  duration_ms: ms,
  input_tokens: null,
  output_tokens: null,
});

// The scripted trajectory from the seeded-bug suite (evals/seeded/replays), shown as an illustration.
const STEPS: DemoStep[] = [
  s(0, "search", { pattern: "def chunks" }, "textkit/collections.py:8:def chunks(", 41),
  s(1, "view", { path: "textkit/collections.py" }, "textkit/collections.py (lines 1-23 of 23)", 38),
  s(2, "create_file", { path: "tests/test_chunks_partial.py" }, "Created tests/test_chunks_partial.py", 52),
  s(3, "run_tests", { selector: "tests/test_chunks_partial.py" }, "FAILED: 0 passed, 1 failed", 610, 1),
  s(4, "edit", { path: "textkit/collections.py" }, "Edited textkit/collections.py", 47),
  s(5, "run_tests", { selector: "tests/test_chunks_partial.py" }, "PASSED: 1 passed, 0 failed", 590),
  s(6, "run_tests", {}, "PASSED: 8 passed, 0 failed", 880),
  s(7, "submit", {}, "Submitted. Checks passed.", 1720),
];

const STEP_MS = 1700;
const HOLD_MS = 20_000 - STEPS.length * STEP_MS; // ~20 s per loop

export function DemoRun() {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(STEPS.length + 1);
  const [paused, setPaused] = useState(false);
  const animate = !reduced && !paused;

  useEffect(() => {
    if (!animate) return;
    const done = shown > STEPS.length;
    const t = setTimeout(() => setShown(done ? 0 : shown + 1), done ? HOLD_MS : STEP_MS);
    return () => clearTimeout(t);
  }, [animate, shown]);

  const visible = reduced ? STEPS : STEPS.slice(0, Math.min(shown, STEPS.length));
  const prOpen = reduced || shown > STEPS.length;

  return (
    <figure className="relative flex flex-col gap-3 rounded-xl border bg-card p-3 shadow-sm sm:p-4">
      <figcaption className="sr-only">
        Illustration of a run: the agent searches the code, writes a test that fails, fixes the function,
        reruns the test and the full suite, and opens a draft pull request.
      </figcaption>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="flex items-start gap-3 rounded-md border bg-background p-3">
          <CircleDot className="mt-0.5 size-4 shrink-0 text-ok" />
          <div className="min-w-0">
            <p className="text-sm font-medium">chunks() drops the last partial chunk</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Tag className="size-3" /> agent:attempt added by a maintainer
            </p>
          </div>
        </div>
        <ol className="flex h-[25.5rem] flex-col overflow-hidden sm:h-[26rem]">
          {visible.map((step, i) => (
            <li
              key={step.idx}
              className={cn(
                animate && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1",
              )}
            >
              <StepRow
                step={step}
                tabIndex={-1}
                isLast={i === STEPS.length - 1}
                className="hover:bg-transparent"
              />
            </li>
          ))}
        </ol>
        <div
          className={cn(
            "flex items-center gap-3 rounded-md border border-primary/30 bg-accent p-3 transition-opacity duration-500",
            prOpen ? "opacity-100" : "opacity-0",
          )}
        >
          <GitPullRequestDraft className="size-4 shrink-0 text-accent-foreground" />
          <p className="min-w-0 text-sm text-accent-foreground">
            <span className="font-medium">Draft PR opened:</span> Fix #12, with the failing test, the fix and
            the suite results
          </p>
        </div>
      </div>
      {!reduced && (
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="absolute right-2 top-2 flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9"
          aria-label={paused ? "Play the demo animation" : "Pause the demo animation"}
        >
          {paused ? (
            <Play className="size-4" aria-hidden="true" />
          ) : (
            <Pause className="size-4" aria-hidden="true" />
          )}
        </button>
      )}
    </figure>
  );
}
