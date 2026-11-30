import { mode } from "app-mode";
import { GitPullRequestDraft } from "lucide-react";
import Link from "next/link";

import { StatusBadge } from "@/components/runs/status-badge";
import { Simulated } from "@/components/workspace/sim";
import { TBody, TD, TH, THead, TR } from "@/design-system";
import type { RunSummary } from "@/lib/api/types";
import { formatCost, formatDuration, formatRelative } from "@/lib/format";

function PrCell({ run }: { run: RunSummary }) {
  if (run.pr_number == null) return <span className="text-fg-muted">None</span>;
  const body = (
    <>
      <GitPullRequestDraft aria-hidden className="size-4" /> #{run.pr_number}
    </>
  );
  return run.pr_url ? (
    <a
      href={run.pr_url}
      rel="noreferrer"
      className="relative z-10 inline-flex items-center gap-1 text-accent-ink hover:underline"
    >
      {body}
    </a>
  ) : (
    <span className="inline-flex items-center gap-1 text-fg-2">{body}</span>
  );
}

/**
 * Runs as a Foundry table on tablets and desktops, as a list of cards on phones. The whole row
 * opens the run (the title link stretches over it).
 */
export function RunTable({ runs, label }: { runs: RunSummary[]; label: string }) {
  return (
    <>
      <ul
        aria-label={label}
        className="grid divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface md:hidden"
      >
        {runs.map((run) => (
          <li key={run.id} className="relative grid gap-2 px-4 py-3.5 hover:bg-surface-2">
            <Link
              href={mode.paths.run(run.id)}
              prefetch={false}
              className="text-sm font-medium text-fg after:absolute after:inset-0 after:content-['']"
            >
              <span className="text-fg-muted">#{run.issue_number} </span>
              {run.issue_title}
            </Link>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-fg-muted">
              <StatusBadge status={run.status} />
              <span className="font-mono">{run.repo_full_name}</span>
              <span className="tabular">{run.steps} steps</span>
              <span className="tabular">{formatCost(run.cost_usd)}</span>
              <span>{formatRelative(run.created_at)}</span>
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-lg border border-line bg-surface md:block">
        <table aria-label={label} className="w-full border-collapse text-left text-sm">
          <THead>
            <tr>
              <TH>Issue</TH>
              <TH>Status</TH>
              <TH className="text-right">Steps</TH>
              <TH className="text-right">Cost</TH>
              <TH className="text-right">Duration</TH>
              <TH>Pull request</TH>
            </tr>
          </THead>
          <TBody>
            {runs.map((run) => (
              <TR key={run.id} interactive className="relative">
                <TD className="max-w-0 w-full">
                  <Link
                    href={mode.paths.run(run.id)}
                    prefetch={false}
                    className="block truncate font-medium text-fg after:absolute after:inset-0 after:content-['']"
                  >
                    <span className="text-fg-muted">#{run.issue_number} </span>
                    {run.issue_title}
                  </Link>
                  <span className="mt-0.5 block truncate text-xs text-fg-muted">
                    <span className="font-mono">{run.repo_full_name}</span>, {formatRelative(run.created_at)}
                  </span>
                </TD>
                <TD className="whitespace-nowrap">
                  <StatusBadge status={run.status} />
                </TD>
                <TD className="text-right tabular">{run.steps}</TD>
                <TD className="text-right tabular">{formatCost(run.cost_usd)}</TD>
                <TD className="text-right tabular whitespace-nowrap">{formatDuration(run.wall_s)}</TD>
                <TD className="whitespace-nowrap">
                  <PrCell run={run} />
                </TD>
              </TR>
            ))}
          </TBody>
        </table>
      </div>
      {mode.isDemo ? (
        <p className="flex items-center gap-2 text-xs text-fg-muted">
          <Simulated /> Cost, duration and times are simulated. Steps and outcomes replay recorded runs.
        </p>
      ) : null}
    </>
  );
}
