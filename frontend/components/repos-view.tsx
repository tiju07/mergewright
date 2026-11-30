"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { mode } from "app-mode";
import { AlertTriangle, CheckCircle2, FolderGit2, Lock } from "lucide-react";

import { CodeBlock } from "@/components/runs/code-block";
import { RunListSkeleton } from "@/components/runs/run-skeletons";
import { LoadError } from "@/components/workspace/states";
import { toast } from "@/components/workspace/toast";
import { Badge, EmptyState, cn } from "@/design-system";
import type { Repo } from "@/lib/api/types";

type Config = { raw?: string | null; errors?: string[] } | null;

function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      aria-label={label}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        // A 44 px invisible hit area around the 20 px track (WCAG 2.5.8) without resizing it.
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60",
        "before:absolute before:-inset-x-1 before:-inset-y-3 before:content-['']",
        checked ? "border-transparent bg-accent" : "border-line-strong bg-surface-3",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "inline-block size-4 rounded-full bg-white shadow-xs transition-transform",
          checked ? "translate-x-4" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

function RepoRow({ repo }: { repo: Repo }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => mode.data.updateRepo(repo.id, enabled),
    onSuccess: (r) => {
      qc.setQueryData<Repo[]>(["repos"], (prev) => prev?.map((p) => (p.id === r.id ? r : p)));
      toast(`${mode.isDemo ? "Simulated: " : ""}${r.enabled ? "enabled on" : "disabled on"} ${r.full_name}`);
    },
    onError: (e) => toast(`Couldn't update ${repo.full_name}: ${e.message}`, "danger"),
  });
  const config = repo.config as Config;
  const errors = config?.errors ?? [];
  const enabled = toggle.isPending ? !repo.enabled : repo.enabled;
  return (
    <li className="grid gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 truncate font-mono text-sm font-medium text-fg">
            {repo.full_name}
            {repo.private ? (
              <Badge>
                <Lock className="size-3" aria-hidden /> Private
              </Badge>
            ) : (
              <Badge tone="accent">Public demo</Badge>
            )}
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">Default branch {repo.default_branch}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="text-sm text-fg-2">
            {toggle.isPending ? "Saving" : enabled ? "Enabled" : "Disabled"}
          </span>
          <Switch
            label={`Agent enabled on ${repo.full_name}`}
            checked={enabled}
            disabled={toggle.isPending}
            onChange={(v) => toggle.mutate(v)}
          />
        </div>
      </div>
      {config?.raw ? (
        <details className="group">
          <summary className="w-fit cursor-pointer text-sm text-fg-muted hover:text-fg">
            <span className="inline-flex items-center gap-1.5">
              {errors.length ? (
                <AlertTriangle className="size-4 text-warning" aria-hidden />
              ) : (
                <CheckCircle2 className="size-4 text-success" aria-hidden />
              )}
              .agent.yml{" "}
              {errors.length ? `has ${errors.length} problem${errors.length > 1 ? "s" : ""}` : "is valid"}
            </span>
          </summary>
          <div className="mt-3 grid gap-3">
            {errors.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-warning">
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
        <p className="text-sm text-fg-muted">
          No .agent.yml read yet. Defaults apply; it's read at the start of each run.
        </p>
      )}
    </li>
  );
}

export function ReposView() {
  const repos = useQuery({ queryKey: ["repos"], queryFn: () => mode.data.listRepos() });
  if (repos.isPending) return <RunListSkeleton rows={4} label="Loading repositories" />;
  if (repos.isError)
    return <LoadError what="repositories" error={repos.error} onRetry={() => void repos.refetch()} />;
  if (repos.data.length === 0)
    return (
      <EmptyState
        icon={<FolderGit2 className="size-5" aria-hidden />}
        title="The app isn't installed on any repository you can access"
        description="Install the GitHub App on a repository, then come back to turn the agent on."
        action={<mode.InstallAction />}
      />
    );
  return (
    <ul className="grid divide-y divide-line rounded-lg border border-line bg-surface">
      {repos.data.map((r) => (
        <RepoRow key={r.id} repo={r} />
      ))}
    </ul>
  );
}
