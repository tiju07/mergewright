"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { mode } from "app-mode";
import { ArrowLeft, ExternalLink, GitPullRequestDraft, Square } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { StatusBadge } from "@/components/runs/status-badge";
import { Dialog } from "@/components/workspace/dialog";
import { Simulated } from "@/components/workspace/sim";
import { toast } from "@/components/workspace/toast";
import { Badge, Button, Callout, LinkButton } from "@/design-system";
import type { RunDetail } from "@/lib/api/types";
import { formatRelative } from "@/lib/format";

const TRIGGER: Record<RunDetail["trigger"], string> = {
  label: "label",
  comment: "comment",
  review: "review follow-up",
  eval: "evaluation",
};

export function RunHeader({ run }: { run: RunDetail }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const cancel = useMutation({
    mutationFn: () => mode.data.cancelRun(run.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["run", run.id] });
      void qc.invalidateQueries({ queryKey: ["runs"] });
      toast(
        mode.isDemo
          ? "Simulated: run cancelled. Its steps so far stay on this page."
          : "Cancelling. The run stops after its current step.",
      );
    },
    onError: (e) => toast(`Couldn't cancel: ${e.message}`, "danger"),
  });
  return (
    <header className="grid gap-3">
      <Link
        href={mode.paths.runs}
        className="inline-flex w-fit items-center gap-1 text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeft className="size-4" aria-hidden /> Runs
      </Link>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-medium tracking-tight text-balance text-fg sm:text-2xl">
            {run.issue_number != null && <span className="text-fg-muted">#{run.issue_number} </span>}
            {run.issue_title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-fg-muted">
            <StatusBadge status={run.status} />
            {run.repo_full_name && <span className="font-mono text-[13px]">{run.repo_full_name}</span>}
            <span>
              Started by {TRIGGER[run.trigger]}
              {run.triggered_by ? ` from ${run.triggered_by}` : ""}, {formatRelative(run.created_at)}
            </span>
            <Badge mono>model: {run.model}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {run.issue_url && (
            <LinkButton
              href={run.issue_url}
              variant="outline"
              size="sm"
              leading={<ExternalLink className="size-4" aria-hidden />}
            >
              Issue
            </LinkButton>
          )}
          {run.pr_number != null &&
            (run.pr_url ? (
              <LinkButton
                href={run.pr_url}
                size="sm"
                leading={<GitPullRequestDraft className="size-4" aria-hidden />}
              >
                Draft PR #{run.pr_number}
              </LinkButton>
            ) : (
              <span className="inline-flex h-8 items-center gap-2 rounded-md border border-line bg-surface-2 px-3 text-[13px] font-medium text-fg">
                <GitPullRequestDraft className="size-4 text-success" aria-hidden /> Draft PR #{run.pr_number}
                <Simulated />
              </span>
            ))}
          {run.can_cancel && (
            <Button
              variant="outline"
              size="sm"
              className="text-danger"
              disabled={cancel.isPending}
              onClick={() => setConfirm(true)}
              leading={<Square className="size-4" aria-hidden />}
            >
              {cancel.isPending ? "Cancelling" : "Cancel run"}
            </Button>
          )}
        </div>
      </div>
      {run.failure_reason && (
        <Callout
          tone={run.status === "blocked" ? "warning" : run.status === "cancelled" ? "info" : "danger"}
          title="Why it stopped"
        >
          <span className="break-words">{run.failure_reason}</span>
        </Callout>
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        role="alertdialog"
        title="Cancel this run?"
        description="The agent stops after its current step. No pull request is opened, and the partial trajectory stays available here."
      >
        <div className="flex justify-end gap-2 px-5 pt-3 pb-5">
          <Button variant="outline" onClick={() => setConfirm(false)}>
            Keep running
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirm(false);
              cancel.mutate();
            }}
          >
            Cancel run
          </Button>
        </div>
      </Dialog>
    </header>
  );
}
