"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { RefreshCw, Search } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

import { SignInPrompt } from "@/components/layout/sign-in-prompt";
import { RunTable } from "@/components/runs/run-table";
import { RunListSkeleton } from "@/components/runs/run-skeletons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, unwrap, type RunStatus } from "@/lib/api/client";
import { useMe } from "@/lib/hooks/use-me";
import { STATUS } from "@/lib/status";

const ALL = "all";

export function RunsView() {
  const me = useMe();
  const [status, setStatus] = useState<string>(ALL);
  const [repo, setRepo] = useState<string>(ALL);
  const [q, setQ] = useState("");
  const query = useDeferredValue(q.trim());
  const signedIn = Boolean(me.data?.user);

  const runs = useInfiniteQuery({
    queryKey: ["runs", status, repo, query],
    enabled: signedIn,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/runs", {
          params: {
            query: {
              limit: 50,
              ...(pageParam && { cursor: pageParam }),
              ...(status !== ALL && { status: status as RunStatus }),
              ...(repo !== ALL && { repo }),
              ...(query && { q: query }),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    // Live status: poll while anything on screen is still running.
    refetchInterval: (q) =>
      q.state.data?.pages.some((p) => p.items.some((r) => STATUS[r.status].active)) ? 5000 : false,
  });
  const items = useMemo(() => runs.data?.pages.flatMap((p) => p.items) ?? [], [runs.data]);
  const repos = useMemo(
    () => [...new Set(items.map((r) => r.repo_full_name).filter(Boolean))] as string[],
    [items],
  );

  if (me.isPending) return <RunListSkeleton />;
  if (!signedIn) return <SignInPrompt next="/runs" what="your runs" />;
  const filtered = status !== ALL || repo !== ALL || query !== "";

  return (
    <div className="flex flex-col gap-4">
      <div role="search" className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by title or #issue number"
            aria-label="Search runs"
            className="h-11 pl-9 sm:h-9"
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-11 w-full sm:h-9 sm:w-44" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            {Object.entries(STATUS).map(([value, meta]) => (
              <SelectItem key={value} value={value}>
                {meta.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={repo} onValueChange={setRepo}>
          <SelectTrigger className="h-11 w-full sm:h-9 sm:w-56" aria-label="Filter by repository">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All repositories</SelectItem>
            {repos.map((r) => (
              <SelectItem key={r} value={r}>
                {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {runs.isPending ? (
        <RunListSkeleton />
      ) : runs.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-md border p-6">
          <p className="font-medium">Couldn't load runs.</p>
          <p className="text-sm text-muted-foreground">{runs.error.message}</p>
          <Button variant="outline" onClick={() => void runs.refetch()}>
            <RefreshCw aria-hidden="true" /> Retry
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-md border p-6">
          <p className="font-medium">{filtered ? "No runs match these filters." : "No runs yet."}</p>
          <p className="max-w-prose text-sm text-muted-foreground">
            {filtered
              ? "Clear the search or pick another status."
              : "Add the agent:attempt label to an issue, or comment /agent attempt, on a repository where the app is installed."}
          </p>
          {!filtered && me.data?.install_url && (
            <Button asChild className="mt-2 h-11 sm:h-9">
              <a href={me.data.install_url}>Install the app on a repository</a>
            </Button>
          )}
        </div>
      ) : (
        <RunTable
          runs={items}
          label="Runs"
          hasMore={Boolean(runs.hasNextPage)}
          loadingMore={runs.isFetchingNextPage}
          onLoadMore={() => void runs.fetchNextPage()}
        />
      )}
    </div>
  );
}
