"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { SignInPrompt } from "@/components/layout/sign-in-prompt";
import { CodeBlock } from "@/components/runs/code-block";
import { RunListSkeleton } from "@/components/runs/run-skeletons";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api, unwrap, type Repo } from "@/lib/api/client";
import { useMe } from "@/lib/hooks/use-me";

type Config = { raw?: string | null; errors?: string[] } | null;

function RepoRow({ repo }: { repo: Repo }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      unwrap(
        api.PATCH("/api/repos/{repo_id}", { params: { path: { repo_id: repo.id } }, body: { enabled } }),
      ),
    onSuccess: (r) => {
      toast.success(r.enabled ? `Enabled on ${r.full_name}` : `Disabled on ${r.full_name}`);
      void qc.invalidateQueries({ queryKey: ["repos"] });
    },
    onError: (e) => toast.error(`Couldn't update ${repo.full_name}: ${e.message}`),
  });
  const config = repo.config as Config;
  const errors = config?.errors ?? [];
  const switchId = `repo-${repo.id}-enabled`;
  return (
    <li className="flex flex-col gap-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 truncate font-medium">
            {repo.full_name}
            {repo.private && (
              <Lock className="size-3.5 text-muted-foreground" aria-label="Private repository" />
            )}
          </h2>
          <p className="text-xs text-muted-foreground">Default branch {repo.default_branch}</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor={switchId} className="text-sm">
            {repo.enabled ? "Enabled" : "Disabled"}
          </label>
          <Switch
            id={switchId}
            checked={repo.enabled}
            disabled={toggle.isPending}
            onCheckedChange={(v) => toggle.mutate(v)}
          />
        </div>
      </div>
      {config?.raw ? (
        <details className="group">
          <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
            <span className="inline-flex items-center gap-1.5">
              {errors.length ? (
                <AlertTriangle className="size-4 text-warn" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4 text-ok" aria-hidden="true" />
              )}
              .agent.yml{" "}
              {errors.length ? `has ${errors.length} problem${errors.length > 1 ? "s" : ""}` : "is valid"}
            </span>
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            {errors.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-warn">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
            <CodeBlock
              code={config.raw}
              lang="yaml"
              label={`.agent.yml for ${repo.full_name}`}
              maxHeight="20rem"
            />
          </div>
        </details>
      ) : (
        <p className="text-sm text-muted-foreground">
          No .agent.yml read yet. Defaults apply; it's read at the start of each run.
        </p>
      )}
    </li>
  );
}

export function ReposView() {
  const me = useMe();
  const signedIn = Boolean(me.data?.user);
  const repos = useQuery({
    queryKey: ["repos"],
    queryFn: () => unwrap(api.GET("/api/repos")),
    enabled: signedIn,
  });
  if (me.isPending) return <RunListSkeleton rows={3} />;
  if (!signedIn) return <SignInPrompt next="/repos" what="your repositories" />;
  if (repos.isPending) return <RunListSkeleton rows={3} />;
  if (repos.isError)
    return (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p>Couldn't load repositories.</p>
        <Button variant="outline" onClick={() => void repos.refetch()}>
          <RefreshCw aria-hidden="true" /> Retry
        </Button>
      </div>
    );
  if (repos.data.length === 0)
    return (
      <div className="flex flex-col items-start gap-2 rounded-md border p-6">
        <p className="font-medium">The app isn't installed on any repository you can access.</p>
        {me.data?.install_url && (
          <Button asChild className="mt-1 h-11 sm:h-9">
            <a href={me.data.install_url}>Install on GitHub</a>
          </Button>
        )}
      </div>
    );
  return (
    <ul className="flex flex-col gap-3">
      {repos.data.map((r) => (
        <RepoRow key={r.id} repo={r} />
      ))}
    </ul>
  );
}
