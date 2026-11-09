"use client";

import { useQuery } from "@tanstack/react-query";
import { PlayCircle, RefreshCw } from "lucide-react";
import Link from "next/link";

import { RunListSkeleton } from "@/components/runs/run-skeletons";
import { StatusBadge } from "@/components/runs/status-badge";
import { Button } from "@/components/ui/button";
import { api, unwrap } from "@/lib/api/client";
import { formatCost, formatDuration } from "@/lib/format";

export function ReplaysView() {
  const q = useQuery({ queryKey: ["replays"], queryFn: () => unwrap(api.GET("/api/replays")) });
  if (q.isPending) return <RunListSkeleton rows={4} />;
  if (q.isError)
    return (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p>Couldn't load replays.</p>
        <Button variant="outline" onClick={() => void q.refetch()}>
          <RefreshCw aria-hidden="true" /> Retry
        </Button>
      </div>
    );
  if (q.data.length === 0)
    return (
      <p className="max-w-prose text-sm text-muted-foreground">
        No replays are published yet. They appear here once runs on the public demo repository finish.
      </p>
    );
  return (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {q.data.map((r) => (
        <li key={r.id} className="relative flex flex-col gap-3 rounded-md border p-4 hover:bg-muted/40">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-sm font-medium">
              <Link href={`/runs/${r.id}`} className="after:absolute after:inset-0 after:content-['']">
                {r.issue_number != null && <span className="text-muted-foreground">#{r.issue_number} </span>}
                {r.issue_title}
              </Link>
            </h2>
            <PlayCircle className="size-5 shrink-0 text-primary" aria-hidden="true" />
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
            <StatusBadge status={r.status} />
            <span>{r.steps} steps</span>
            <span>{formatCost(r.cost_usd)}</span>
            <span>{formatDuration(r.wall_s)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
