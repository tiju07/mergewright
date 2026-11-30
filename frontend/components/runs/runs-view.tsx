"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { mode } from "app-mode";
import { ListChecks, Search } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

import { RunListSkeleton } from "@/components/runs/run-skeletons";
import { RunTable } from "@/components/runs/run-table";
import { Select } from "@/components/workspace/select";
import { LoadError } from "@/components/workspace/states";
import { Button, EmptyState, Input } from "@/design-system";
import type { RunStatus } from "@/lib/api/types";
import { STATUS } from "@/lib/status";

const ALL = "all";
const PAGE = 50;

export function RunsView() {
  const [status, setStatus] = useState<string>(ALL);
  const [repo, setRepo] = useState<string>(ALL);
  const [q, setQ] = useState("");
  const query = useDeferredValue(q.trim());

  const runs = useInfiniteQuery({
    queryKey: ["runs", status, repo, query],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      mode.data.listRuns({
        limit: PAGE,
        cursor: pageParam,
        status: status === ALL ? undefined : (status as RunStatus),
        repo: repo === ALL ? undefined : repo,
        q: query || undefined,
      }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    // Live status: poll while anything on screen is still running.
    refetchInterval: (q) =>
      q.state.data?.pages.some((p) => p.items.some((r) => STATUS[r.status].active)) ? 5000 : false,
  });
  const items = useMemo(() => runs.data?.pages.flatMap((p) => p.items) ?? [], [runs.data]);
  // The selected repository stays in the list even when the current page has no run from it.
  const repos = useMemo(
    () =>
      [
        ...new Set([...items.map((r) => r.repo_full_name ?? ""), repo === ALL ? "" : repo].filter(Boolean)),
      ].sort(),
    [items, repo],
  );
  const filtered = status !== ALL || repo !== ALL || query !== "";

  return (
    <div className="grid gap-4">
      <div role="search" className="grid gap-2 sm:grid-cols-[1fr_11rem_14rem]">
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by title or #issue number"
            aria-label="Search runs"
            className="pl-9"
          />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value={ALL}>All statuses</option>
          {Object.entries(STATUS).map(([value, meta]) => (
            <option key={value} value={value}>
              {meta.label}
            </option>
          ))}
        </Select>
        <Select value={repo} onChange={(e) => setRepo(e.target.value)} aria-label="Filter by repository">
          <option value={ALL}>All repositories</option>
          {repos.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>
      </div>
      {runs.isPending ? (
        <RunListSkeleton />
      ) : runs.isError ? (
        <LoadError what="runs" error={runs.error} onRetry={() => void runs.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="size-5" aria-hidden />}
          title={filtered ? "No runs match these filters" : "No runs yet"}
          description={
            filtered
              ? "Clear the search or pick another status or repository."
              : "Add the agent:attempt label to an issue, or comment /agent attempt, on a repository where the app is installed."
          }
          action={
            filtered ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setQ("");
                  setStatus(ALL);
                  setRepo(ALL);
                }}
              >
                Clear filters
              </Button>
            ) : (
              <mode.InstallAction />
            )
          }
        />
      ) : (
        <>
          <RunTable runs={items} label="Runs" />
          {runs.hasNextPage ? (
            <div>
              <Button
                variant="outline"
                size="sm"
                disabled={runs.isFetchingNextPage}
                onClick={() => void runs.fetchNextPage()}
              >
                {runs.isFetchingNextPage ? "Loading more runs" : "Load more runs"}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
