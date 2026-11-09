import type { RunDetail, Step } from "@/lib/api/client";
import { formatCost, formatDuration, formatTokens } from "@/lib/format";

export function SummaryPanel({ run, steps }: { run: RunDetail; steps: Step[] }) {
  const submit = [...steps].reverse().find((s) => s.tool === "submit");
  const summary = typeof submit?.args?.summary === "string" ? submit.args.summary : null;
  const rootCause = typeof submit?.args?.root_cause === "string" ? submit.args.root_cause : null;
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
      <div className="flex max-w-prose flex-col gap-6">
        <section>
          <h2 className="mb-2 text-sm font-medium">What changed</h2>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {summary ?? "The agent hasn't submitted a summary yet."}
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-sm font-medium">Root cause</h2>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{rootCause ?? "Not identified yet."}</p>
        </section>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 self-start rounded-md border p-4 text-sm">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
