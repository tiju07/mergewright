"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, GitPullRequestDraft, Square } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { StatusBadge } from "@/components/runs/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api, unwrap, type RunDetail } from "@/lib/api/client";
import { formatRelative } from "@/lib/format";

const TRIGGER: Record<RunDetail["trigger"], string> = {
  label: "label",
  comment: "comment",
  review: "review follow-up",
  eval: "evaluation",
};

export function RunHeader({ run }: { run: RunDetail }) {
  const qc = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => unwrap(api.POST("/api/runs/{run_id}/cancel", { params: { path: { run_id: run.id } } })),
    onSuccess: () => {
      toast.success("Cancelling. The run stops after its current step.");
      void qc.invalidateQueries({ queryKey: ["run", run.id] });
    },
    onError: (e) => toast.error(`Couldn't cancel: ${e.message}`),
  });
  return (
    <header className="flex flex-col gap-3">
      <Link
        href="/runs"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Runs
      </Link>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-balance sm:text-2xl">
            {run.issue_number != null && <span className="text-muted-foreground">#{run.issue_number} </span>}
            {run.issue_title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            <StatusBadge status={run.status} />
            {run.repo_full_name && <span>{run.repo_full_name}</span>}
            <span>
              Started by {TRIGGER[run.trigger]}
              {run.triggered_by ? ` from ${run.triggered_by}` : ""}, {formatRelative(run.created_at)}
            </span>
            <span className="font-mono text-xs">{run.model}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {run.issue_url && (
            <Button asChild variant="outline" size="sm" className="h-11 sm:h-9">
              <a href={run.issue_url} rel="noreferrer">
                <ExternalLink aria-hidden="true" /> Issue
              </a>
            </Button>
          )}
          {run.pr_url && (
            <Button asChild size="sm" className="h-11 sm:h-9">
              <a href={run.pr_url} rel="noreferrer">
                <GitPullRequestDraft aria-hidden="true" /> Draft PR #{run.pr_number}
              </a>
            </Button>
          )}
          {run.can_cancel && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-11 text-bad sm:h-9"
                  disabled={cancel.isPending}
                >
                  <Square aria-hidden="true" /> Cancel run
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Cancel this run?</AlertDialogTitle>
                  <AlertDialogDescription>
                    The agent stops after its current step. No pull request is opened, and the partial
                    trajectory stays available here.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep running</AlertDialogCancel>
                  <AlertDialogAction onClick={() => cancel.mutate()}>Cancel run</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>
      {run.failure_reason && (
        <p role="note" className="rounded-md bg-muted px-3 py-2 text-sm">
          <span className="font-medium">Why it stopped: </span>
          <span className="break-words">{run.failure_reason}</span>
        </p>
      )}
    </header>
  );
}
