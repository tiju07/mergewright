import type { Metadata } from "next";

import { EvalsReport } from "@/components/evals/evals-report";
import { EVALS } from "@/lib/evals";

export const metadata: Metadata = {
  title: "Evals",
  description:
    "How the agent is measured: SWE-bench Verified Mini against mini-swe-agent, ablations, seeded bugs with hidden tests, and a safety suite.",
};

const METHOD = [
  "SWE-bench Verified Mini: 50 django and sphinx tasks. The agent runs inside each task's official instance image with the same tools and limits as in production, and patches are scored by the official harness.",
  "Baseline: mini-swe-agent with the same model and the same per-task budget, scored by the same harness.",
  "Ablations switch off one part of the runtime at a time: reproduce-first, the repo map, or context compaction.",
  "Cost is computed from API usage with list prices. The no-cache column prices every prompt token as uncached input, to show what prompt caching saves.",
];

const LIMITS = [
  "Fifty tasks from two repositories is a small sample: a few tasks move the resolve rate by several points.",
  "Leaderboard numbers elsewhere often omit cost, use different budgets or retry many times; compare like for like.",
  "Seeded bugs are small and self-contained. They test the loop and the verification, not hard reasoning.",
];

export default function EvalsPage() {
  return (
    <div className="mx-auto flex w-full max-w-screen-xl flex-col gap-10 px-4 py-8 sm:px-6">
      <div className="max-w-prose">
        <h1 className="text-2xl font-semibold tracking-tight">Evals</h1>
        <p className="mt-2 text-muted-foreground">
          Every number on this page comes from runs we executed and committed to the repository. Nothing is
          copied from a leaderboard.
        </p>
        {EVALS.generated_at && (
          <p className="mt-1 text-sm text-muted-foreground">Results generated {EVALS.generated_at}.</p>
        )}
      </div>
      {EVALS.available ? (
        <EvalsReport data={EVALS} />
      ) : (
        <section className="flex max-w-prose flex-col gap-2 rounded-md border p-6">
          <h2 className="font-semibold">No published results yet</h2>
          <p className="text-sm text-muted-foreground">
            The evaluation runs haven't been executed yet, so there's nothing to show. When they are, this
            page will report the resolve rate, cost per task, steps and wall time for each suite, side by side
            with the baseline.
          </p>
        </section>
      )}
      <section aria-labelledby="method-h" className="grid gap-8 md:grid-cols-2">
        <div>
          <h2 id="method-h" className="mb-3 text-lg font-semibold">
            Method
          </h2>
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            {METHOD.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="mb-3 text-lg font-semibold">Limitations</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            {LIMITS.map((m) => (
              <li key={m}>{m}</li>
            ))}
            {EVALS.notes.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
