import { mode } from "app-mode";
import { GitPullRequestDraft } from "lucide-react";

import { Simulated } from "@/components/workspace/sim";
import type { RunDetail, Step } from "@/lib/api/types";
import { formatCost, formatDuration, formatTokens } from "@/lib/format";

function suiteText(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  const s = v as { passed?: number; failed?: number };
  return `${s.passed ?? 0} passed, ${s.failed ?? 0} failed`;
}

/** What the agent says it changed and why, the evidence the draft PR carries, and the run's totals. */
export function SummaryPanel({ run, steps }: { run: RunDetail; steps: Step[] }) {
  const submit = [...steps].reverse().find((s) => s.tool === "submit");
  const summary = typeof submit?.args?.summary === "string" ? submit.args.summary : null;
  const rootCause = typeof submit?.args?.root_cause === "string" ? submit.args.root_cause : null;
  const s = run.suite_summary ?? {};
  const facts: [string, string][] = [
    ["Model", run.model],
    ["Steps", String(run.steps)],
    ["Spend", formatCost(run.cost_usd)],
    ["Wall time", formatDuration(run.wall_s)],
    ["Tokens in", formatTokens(run.input_tokens + run.cache_read_tokens)],
    ["Of which cached", formatTokens(run.cache_read_tokens)],
    ["Tokens out", formatTokens(run.output_tokens)],
  ];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
      <div className="grid max-w-prose content-start gap-6">
        <section className="grid gap-2">
          <h2 className="label">What changed</h2>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-fg">
            {summary ?? "The agent hasn't submitted a summary yet."}
          </p>
        </section>
        <section className="grid gap-2">
          <h2 className="label">Root cause</h2>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-fg">
            {rootCause ?? "Not identified yet."}
          </p>
        </section>
        {run.pr_number != null ? (
          <section aria-labelledby="pr-h" className="grid gap-3 rounded-lg border border-line bg-surface p-4">
            <h2 id="pr-h" className="flex items-center gap-2 text-[15px] font-medium text-fg">
              <GitPullRequestDraft aria-hidden className="size-4 text-success" />
              Draft pull request #{run.pr_number}
            </h2>
            <p className="text-sm text-fg-2">
              Opened as a draft, so it cannot be merged until a person reviews it. Evidence in the
              description:
            </p>
            <ul className="grid gap-1.5 text-sm text-fg-2">
              <li>
                Reproduction: <span className="font-mono text-xs">{run.repro_test_path}</span> failed before
                the fix and passes after it.
              </li>
              {suiteText(s.baseline) && (
                <li>
                  Suite: {suiteText(s.baseline)} before, {suiteText(s.suite)} after.
                </li>
              )}
              <li>
                Safety scanner:{" "}
                {run.scanner_findings?.length ? `${run.scanner_findings.length} warnings` : "no findings"}.
              </li>
              <li>Every step of the run is linked from the pull request.</li>
            </ul>
            {mode.isDemo ? (
              <p className="text-xs text-fg-muted">
                In the demo the pull request is simulated; nothing is pushed to GitHub.
              </p>
            ) : null}
          </section>
        ) : null}
      </div>
      <div className="grid content-start gap-2">
        <div className="flex items-center gap-2">
          <h2 className="label">Totals</h2>
          <Simulated />
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-line bg-surface p-4 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-fg-muted">{k}</dt>
              <dd className="text-right tabular text-fg">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
