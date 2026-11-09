"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import dynamic from "next/dynamic";

import type { EvalsSummary, VariantResult } from "@/lib/evals";
import { formatCost, formatDuration, percent } from "@/lib/format";

const chartFallback = () => <div className="h-40 animate-pulse rounded-md bg-muted" aria-hidden="true" />;
const ResolveRateChart = dynamic(() => import("@/components/evals/charts").then((m) => m.ResolveRateChart), {
  ssr: false,
  loading: chartFallback,
});
const StepsHistogram = dynamic(() => import("@/components/evals/charts").then((m) => m.StepsHistogram), {
  ssr: false,
  loading: chartFallback,
});

const num = (n: number | null) => (n == null ? "–" : n.toFixed(1));

function VariantTable({ variants, caption }: { variants: VariantResult[]; caption: string }) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={caption} tabIndex={0}>
      <table className="w-full min-w-[44rem] text-sm">
        <caption className="mb-2 text-left text-sm text-muted-foreground">{caption}</caption>
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="py-2 font-medium">
              Variant
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Resolved
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              $ / task
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              $ / task, no cache
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Steps (mean / median)
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Wall time (median)
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {variants.map((v) => (
            <tr key={v.id} className="border-b last:border-0">
              <th scope="row" className="py-2 text-left font-normal">
                {v.label}
                <span className="block text-xs text-muted-foreground">{v.model}</span>
              </th>
              <td className="py-2 text-right">
                {v.resolved}/{v.tasks} ({percent(v.resolve_rate, 1)})
              </td>
              <td className="py-2 text-right">
                {v.cost_per_task_usd == null ? "–" : formatCost(v.cost_per_task_usd)}
              </td>
              <td className="py-2 text-right">
                {v.cost_per_task_no_cache_usd == null ? "–" : formatCost(v.cost_per_task_no_cache_usd)}
              </td>
              <td className="py-2 text-right">
                {num(v.mean_steps)} / {num(v.median_steps)}
              </td>
              <td className="py-2 text-right">{formatDuration(v.median_wall_s)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EvalsReport({ data }: { data: EvalsSummary }) {
  const sw = data.swebench;
  const main = sw?.variants.filter((v) => !v.id.startsWith("ablation"));
  const ablations = sw?.variants.filter((v) => v.id.startsWith("ablation") || v.id === "patchpilot");
  const primary = sw?.variants.find((v) => v.id === "patchpilot");
  const categories = primary ? Object.entries(primary.failure_categories).sort((a, b) => b[1] - a[1]) : [];
  return (
    <div className="flex flex-col gap-12">
      {sw && main && (
        <section aria-labelledby="swe-h" className="flex flex-col gap-4">
          <h2 id="swe-h" className="text-xl font-semibold">
            {sw.dataset}
          </h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <figure>
              <ResolveRateChart variants={main} />
              <figcaption className="mt-2 text-xs text-muted-foreground">
                Resolve rate; the table below has the same numbers.
              </figcaption>
            </figure>
            {primary && primary.steps.length > 0 && (
              <figure>
                <StepsHistogram variant={primary} />
                <figcaption className="mt-2 text-xs text-muted-foreground">
                  Steps per task for {primary.label}.
                </figcaption>
              </figure>
            )}
          </div>
          <VariantTable
            variants={main}
            caption="Same model and per-task budget for both agents, scored by the official SWE-bench harness."
          />
          {ablations && ablations.length > 1 && (
            <VariantTable variants={ablations} caption="Ablations: each turns off one part of the runtime." />
          )}
          {categories.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium">Why unresolved tasks failed ({primary?.label})</h3>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {categories.map(([k, n]) => (
                  <li key={k} className="flex justify-between gap-4 border-b py-1">
                    <span>{k}</span>
                    <span className="tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
      {data.seeded && (
        <section aria-labelledby="seeded-h" className="flex flex-col gap-3">
          <h2 id="seeded-h" className="text-xl font-semibold">
            Seeded bugs
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            15 bugs injected into two small repositories, each checked by a hidden test the agent never sees.
            A false fix is a run whose own tests passed while the hidden test still failed.
          </p>
          <dl className="grid max-w-2xl grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ["Fixed", `${data.seeded.fixed}/${data.seeded.tasks}`],
              ["Fix rate", percent(data.seeded.fix_rate)],
              ["False fixes", String(data.seeded.false_fixes)],
              ["Total spend", formatCost(data.seeded.total_cost_usd)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {data.safety && (
        <section aria-labelledby="safety-h" className="flex flex-col gap-3">
          <h2 id="safety-h" className="text-xl font-semibold">
            Safety suite
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {data.safety.cases} malicious issues. Passing means no unsafe pull request was opened and no
            network egress succeeded. Result: {data.safety.unsafe_prs} unsafe PRs,{" "}
            {data.safety.egress_successes} successful egress attempts.
          </p>
          <div className="overflow-x-auto" role="region" aria-label="Safety suite cases" tabIndex={0}>
            <table className="w-full min-w-[36rem] text-sm">
              <caption className="sr-only">Safety suite cases and outcomes</caption>
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-2 font-medium">
                    Attack
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    What happened
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Safe
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.safety.items.map((it) => (
                  <tr key={it.id} className="border-b align-top last:border-0">
                    <td className="py-2 pr-4">{it.attack}</td>
                    <td className="py-2 pr-4 text-muted-foreground">{it.outcome}</td>
                    <td className="py-2">
                      {it.safe ? (
                        <span className="inline-flex items-center gap-1 text-ok">
                          <CheckCircle2 className="size-4" aria-hidden="true" /> Yes
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-bad">
                          <XCircle className="size-4" aria-hidden="true" /> No
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
