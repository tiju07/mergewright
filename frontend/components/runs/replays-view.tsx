"use client";

import { useQuery } from "@tanstack/react-query";
import { mode } from "app-mode";
import { PlayCircle } from "lucide-react";
import Link from "next/link";

import { RunListSkeleton } from "@/components/runs/run-skeletons";
import { StatusBadge } from "@/components/runs/status-badge";
import { Simulated } from "@/components/workspace/sim";
import { LoadError } from "@/components/workspace/states";
import { EmptyState } from "@/design-system";
import { formatCost, formatDuration } from "@/lib/format";

export function ReplaysView() {
  const q = useQuery({ queryKey: ["replays"], queryFn: () => mode.data.listReplays() });
  if (q.isPending) return <RunListSkeleton rows={3} label="Loading replays" />;
  if (q.isError) return <LoadError what="replays" error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.length === 0)
    return (
      <EmptyState
        icon={<PlayCircle className="size-5" aria-hidden />}
        title="No replays yet"
        description="Replays appear here once runs on the public demo repository finish."
      />
    );
  return (
    <div className="grid gap-3">
      <ul className="hairline grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        {q.data.map((r) => (
          <li
            key={r.id}
            className="relative grid content-start gap-4 p-5 transition-colors hover:bg-bg-subtle"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[15px] font-medium tracking-tight">
                <Link
                  href={mode.paths.run(r.id)}
                  prefetch={false}
                  className="after:absolute after:inset-0 after:content-['']"
                >
                  <span className="text-fg-muted">#{r.issue_number} </span>
                  {r.issue_title}
                </Link>
              </h2>
              <PlayCircle className="size-5 shrink-0 text-accent-ink" aria-hidden />
            </div>
            <p className="font-mono text-xs text-fg-muted">{r.repo_full_name}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-muted">
              <StatusBadge status={r.status} />
              <span className="tabular">{r.steps} steps</span>
              <span className="tabular">{formatCost(r.cost_usd)}</span>
              <span className="tabular">{formatDuration(r.wall_s)}</span>
            </div>
          </li>
        ))}
      </ul>
      {mode.isDemo ? (
        <p className="flex items-center gap-2 text-xs text-fg-muted">
          <Simulated /> Cost and duration are simulated.
        </p>
      ) : null}
    </div>
  );
}
