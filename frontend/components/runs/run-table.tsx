"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { GitPullRequestDraft } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { StatusBadge } from "@/components/runs/status-badge";
import type { RunSummary } from "@/lib/api/client";
import { formatCost, formatDuration, formatRelative } from "@/lib/format";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, RunSummary>();
const columns = helper.columns([
  helper.accessor("issue_title", { id: "issue", header: "Issue" }),
  helper.accessor("status", { header: "Status" }),
  helper.accessor("steps", { header: "Steps" }),
  helper.accessor("cost_usd", { header: "Cost" }),
  helper.accessor("wall_s", { header: "Duration" }),
  helper.accessor("pr_url", { header: "Pull request" }),
]);

// One grid template for header and rows; on phones each row becomes a two-line card.
const GRID =
  "grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 md:grid-cols-[minmax(0,1fr)_10rem_4.5rem_5.5rem_6rem_7rem] md:items-center md:gap-y-0";

interface Props {
  runs: RunSummary[];
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  /** Accessible name of the table. */
  label: string;
}

export function RunTable({ runs, hasMore, loadingMore, onLoadMore, label }: Props) {
  const table = useTable({ features, columns, data: runs });
  const rows = table.getRowModel().rows;
  const [scrollMargin, setScrollMargin] = useState(0);
  const listRef = useCallback((el: HTMLDivElement | null) => {
    if (el) setScrollMargin(el.getBoundingClientRect().top + window.scrollY);
  }, []);
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => 64,
    overscan: 10,
    scrollMargin,
    getItemKey: (i) => rows[i]?.id ?? i,
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? -1;
  useEffect(() => {
    if (hasMore && !loadingMore && lastIndex >= rows.length - 5) onLoadMore();
  }, [hasMore, loadingMore, lastIndex, rows.length, onLoadMore]);

  return (
    <div role="table" aria-label={label} aria-rowcount={rows.length + 1} className="rounded-md border">
      <div
        role="rowgroup"
        className="hidden border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground md:block"
      >
        <div role="row" aria-rowindex={1} className={GRID}>
          {table.getHeaderGroups()[0]!.headers.map((h) => (
            <span
              key={h.id}
              role="columnheader"
              className={["steps", "cost_usd", "wall_s"].includes(h.id) ? "text-right" : ""}
            >
              <table.FlexRender header={h} />
            </span>
          ))}
        </div>
      </div>
      <div role="rowgroup" ref={listRef} style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {items.map((item) => {
          const run = rows[item.index]!.original;
          return (
            <div
              key={item.key}
              role="row"
              aria-rowindex={item.index + 2}
              data-index={item.index}
              ref={virtualizer.measureElement}
              className="absolute left-0 top-0 w-full border-b last:border-0"
              style={{ transform: `translateY(${item.start - scrollMargin}px)` }}
            >
              <div className={`${GRID} relative px-4 py-3 hover:bg-muted/50`}>
                <span role="cell" className="min-w-0">
                  <Link
                    href={`/runs/${run.id}`}
                    className="block truncate text-sm font-medium after:absolute after:inset-0 after:content-['']"
                  >
                    {run.issue_number != null && (
                      <span className="text-muted-foreground">#{run.issue_number} </span>
                    )}
                    {run.issue_title}
                  </Link>
                  <span className="block truncate text-xs text-muted-foreground">
                    {run.repo_full_name}, {formatRelative(run.created_at)}
                  </span>
                </span>
                <span role="cell" className="justify-self-end md:justify-self-start">
                  <StatusBadge status={run.status} />
                </span>
                <span
                  role="cell"
                  className="text-xs tabular-nums text-muted-foreground md:text-right md:text-sm md:text-foreground"
                >
                  <span className="md:hidden">Steps </span>
                  {run.steps}
                </span>
                <span
                  role="cell"
                  className="justify-self-end text-xs tabular-nums text-muted-foreground md:text-right md:text-sm md:text-foreground"
                >
                  {formatCost(run.cost_usd)}
                </span>
                <span role="cell" className="hidden text-right text-sm tabular-nums md:block">
                  {formatDuration(run.wall_s)}
                </span>
                <span role="cell" className="relative z-10 hidden md:block">
                  {run.pr_url ? (
                    <a
                      href={run.pr_url}
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                    >
                      <GitPullRequestDraft className="size-4" aria-hidden="true" /> #{run.pr_number}
                    </a>
                  ) : (
                    <span className="text-sm text-muted-foreground">None</span>
                  )}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {loadingMore && <p className="border-t px-4 py-3 text-sm text-muted-foreground">Loading more runs…</p>}
    </div>
  );
}
