"use client";

import { useQuery } from "@tanstack/react-query";
import { mode } from "app-mode";
import { WifiOff } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useReducer, useState } from "react";

import { BudgetMeters } from "@/components/runs/budget-meters";
import { ReplayControls } from "@/components/runs/replay-controls";
import { RunHeader } from "@/components/runs/run-header";
import { RunDetailSkeleton } from "@/components/runs/run-skeletons";
import { SafetyPanel } from "@/components/runs/safety-panel";
import { StepDetail } from "@/components/runs/step-detail";
import { StepTimeline } from "@/components/runs/step-timeline";
import { SummaryPanel } from "@/components/runs/summary-panel";
import { TestsPanel } from "@/components/runs/tests-panel";
import { Dialog } from "@/components/workspace/dialog";
import { LoadError } from "@/components/workspace/states";
import { Skeleton, Tabs, buttonClass } from "@/design-system";
import { ApiError } from "@/lib/api/types";
import { useIsDesktop, useIsMobile } from "@/lib/hooks/use-media-query";
import { useRun } from "@/lib/hooks/use-run";
import { initialReplay, intervalFor, replayReducer } from "@/lib/replay";
import { STATUS } from "@/lib/status";

const DiffView = dynamic(() => import("@/components/runs/diff-view"), {
  loading: () => <Skeleton className="h-64 w-full" />,
});

type Tab = "timeline" | "diff" | "tests" | "summary" | "safety";

export function RunDetailView({ runId }: { runId: string }) {
  const { run, steps, stream, announcement } = useRun(runId);
  const desktop = useIsDesktop();
  const mobile = useIsMobile();
  const [selected, setSelected] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("timeline");
  const allSteps = useMemo(() => steps.data ?? [], [steps.data]);
  const finished = run.data ? !STATUS[run.data.status].active : false;

  const [replay, dispatch] = useReducer(replayReducer, 0, initialReplay);
  useEffect(() => {
    if (finished) dispatch({ type: "reset", total: allSteps.length });
  }, [finished, allSteps.length]);
  useEffect(() => {
    if (replay.status !== "playing") return;
    const t = setInterval(() => dispatch({ type: "tick" }), intervalFor(replay.speed));
    return () => clearInterval(t);
  }, [replay.status, replay.speed]);
  const visible = finished ? allSteps.slice(0, replay.position) : allSteps;
  // During playback the newest revealed step is the selected one.
  // Otherwise the reader's choice, defaulting to the latest step so the detail panel is never blank.
  const activeIdx =
    replay.status === "playing" ? (visible.at(-1)?.idx ?? null) : (selected ?? visible.at(-1)?.idx ?? null);

  const patch = useQuery({
    queryKey: ["patch", runId],
    queryFn: () => mode.data.getPatch(runId),
    enabled: tab === "diff" && Boolean(run.data?.has_patch),
    staleTime: Infinity,
  });

  if (run.isPending || steps.isPending) return <RunDetailSkeleton />;
  if (run.isError || steps.isError) {
    const error = (run.error ?? steps.error)!;
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div className="mx-auto grid max-w-xl justify-items-start gap-3 px-4 py-16">
        <h1 className="text-xl tracking-tight">{notFound ? "Run not found" : "Couldn't load this run"}</h1>
        {notFound ? (
          <>
            <p className="text-fg-2">
              {mode.isDemo
                ? "The demo workspace has no run with this address."
                : "It doesn't exist, or it's on a repository your GitHub account can't see. Sign in with an account that has access."}
            </p>
            <Link href={mode.paths.runs} className={buttonClass("outline", "md")}>
              Back to runs
            </Link>
          </>
        ) : (
          <LoadError
            what="the run"
            error={error}
            onRetry={() => void Promise.all([run.refetch(), steps.refetch()])}
          />
        )}
      </div>
    );
  }
  const data = run.data;
  const current = allSteps.find((s) => s.idx === activeIdx) ?? null;
  const open = (idx: number) => {
    setSelected(idx);
    if (!desktop) setSheetOpen(true);
  };

  const timeline = (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {finished && allSteps.length > 0 && <ReplayControls state={replay} dispatch={dispatch} />}
      {visible.length === 0 ? (
        <p className="px-2 py-6 text-sm text-fg-muted">
          {finished
            ? "Press play to replay the run step by step."
            : "Waiting for the first step. Setup and the baseline test run come first."}
        </p>
      ) : (
        <StepTimeline
          steps={visible}
          selectedIdx={activeIdx}
          onSelect={setSelected}
          onOpen={open}
          live={!finished}
          className={desktop ? "min-h-0 flex-1 overflow-y-auto" : undefined}
        />
      )}
    </div>
  );

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "timeline", label: "Timeline", count: allSteps.length },
    { id: "diff", label: "Diff" },
    { id: "tests", label: "Tests" },
    { id: "summary", label: "Summary" },
    { id: "safety", label: "Safety", count: data.scanner_findings?.length || undefined },
  ];

  return (
    <div className="mx-auto grid w-full max-w-[1400px] gap-5 px-4 py-6 sm:px-6">
      <RunHeader run={data} />
      <BudgetMeters run={data} />
      {stream === "reconnecting" && (
        <p role="status" className="flex items-center gap-2 text-sm text-warning">
          <WifiOff className="size-4" aria-hidden /> Reconnecting. New steps will catch up automatically.
        </p>
      )}
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <div className="grid min-w-0 gap-4">
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          <Tabs items={tabs} value={tab} onChange={setTab} label="Run views" className="min-w-max" />
        </div>
        <div role="tabpanel" aria-label={tabs.find((t) => t.id === tab)?.label} className="min-w-0">
          {tab === "timeline" &&
            (desktop ? (
              <div className="grid h-[calc(100dvh-19rem)] min-h-[30rem] grid-cols-[minmax(0,42fr)_minmax(0,58fr)] overflow-hidden rounded-lg border border-line bg-surface">
                <div className="min-h-0 border-r border-line p-2">{timeline}</div>
                <div className="min-h-0 overflow-y-auto p-5">
                  {current ? (
                    <StepDetail runId={runId} step={current} />
                  ) : (
                    <p className="text-sm text-fg-muted">Select a step to see its arguments and output.</p>
                  )}
                </div>
              </div>
            ) : (
              <>
                {timeline}
                <Dialog
                  open={sheetOpen && current !== null}
                  onClose={() => setSheetOpen(false)}
                  placement={mobile ? "bottom" : "right"}
                  title={`Step ${current ? allSteps.indexOf(current) + 1 : ""} of ${allSteps.length}`}
                  description="Arguments and output"
                >
                  <div className="px-5 pt-2 pb-6">
                    {current && <StepDetail runId={runId} step={current} />}
                  </div>
                </Dialog>
              </>
            ))}
          {tab === "diff" &&
            (!data.has_patch ? (
              <p className="text-sm text-fg-muted">
                {finished
                  ? "This run did not produce a patch."
                  : "No patch yet. It appears here when the run finishes."}
              </p>
            ) : patch.isPending ? (
              <Skeleton className="h-64 w-full" />
            ) : patch.isError ? (
              <LoadError what="the patch" error={patch.error} onRetry={() => void patch.refetch()} />
            ) : (
              <DiffView patch={patch.data} />
            ))}
          {tab === "tests" && <TestsPanel run={data} />}
          {tab === "summary" && <SummaryPanel run={data} steps={allSteps} />}
          {tab === "safety" && <SafetyPanel run={data} />}
        </div>
      </div>
    </div>
  );
}
