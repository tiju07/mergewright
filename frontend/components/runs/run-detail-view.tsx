"use client";

import { useQuery } from "@tanstack/react-query";
import { RefreshCw, WifiOff } from "lucide-react";
import dynamic from "next/dynamic";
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
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, fetchText } from "@/lib/api/client";
import { useIsDesktop, useIsMobile } from "@/lib/hooks/use-media-query";
import { useRun } from "@/lib/hooks/use-run";
import { initialReplay, intervalFor, replayReducer } from "@/lib/replay";
import { STATUS } from "@/lib/status";

const DiffView = dynamic(() => import("@/components/runs/diff-view"), {
  loading: () => <p className="text-sm text-muted-foreground">Loading diff viewer…</p>,
});

export function RunDetailView({ runId }: { runId: string }) {
  const { run, steps, stream, announcement } = useRun(runId);
  const desktop = useIsDesktop();
  const mobile = useIsMobile();
  const [selected, setSelected] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [tab, setTab] = useState("timeline");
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
    queryFn: () => fetchText(`/api/runs/${runId}/patch`),
    enabled: tab === "diff" && Boolean(run.data?.has_patch),
    staleTime: Infinity,
  });

  if (run.isPending || steps.isPending) return <RunDetailSkeleton />;
  if (run.isError) {
    const notFound = run.error instanceof ApiError && run.error.status === 404;
    return (
      <div className="mx-auto flex max-w-xl flex-col items-start gap-3 px-4 py-16">
        <h1 className="text-xl font-semibold">{notFound ? "Run not found" : "Couldn't load this run"}</h1>
        <p className="text-muted-foreground">
          {notFound
            ? "It doesn't exist, or it's on a repository your GitHub account can't see. Sign in with an account that has access."
            : run.error.message}
        </p>
        {!notFound && (
          <Button onClick={() => void run.refetch()}>
            <RefreshCw aria-hidden="true" /> Retry
          </Button>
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
        <p className="px-2 py-6 text-sm text-muted-foreground">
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
          className={desktop ? "min-h-0 flex-1 overflow-y-auto" : "max-h-[70dvh] overflow-y-auto"}
        />
      )}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
      <RunHeader run={data} />
      <BudgetMeters run={data} />
      {stream === "reconnecting" && (
        <p role="status" className="flex items-center gap-2 text-sm text-warn">
          <WifiOff className="size-4" aria-hidden="true" /> Reconnecting… new steps will catch up
          automatically.
        </p>
      )}
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="sticky top-14 z-30 -mx-4 overflow-x-auto border-b bg-background px-4 py-2 sm:static sm:mx-0 sm:border-0 sm:p-0">
          <TabsList aria-label="Run views">
            <TabsTrigger value="timeline" className="min-h-11 sm:min-h-8">
              Timeline
            </TabsTrigger>
            <TabsTrigger value="diff" className="min-h-11 sm:min-h-8">
              Diff
            </TabsTrigger>
            <TabsTrigger value="tests" className="min-h-11 sm:min-h-8">
              Tests
            </TabsTrigger>
            <TabsTrigger value="summary" className="min-h-11 sm:min-h-8">
              Summary
            </TabsTrigger>
            <TabsTrigger value="safety" className="min-h-11 sm:min-h-8">
              Safety
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="timeline" className="min-h-0 flex-1">
          {desktop ? (
            <ResizablePanelGroup
              orientation="horizontal"
              className="h-[calc(100dvh-20rem)] min-h-[28rem] rounded-md border"
            >
              <ResizablePanel defaultSize="42%" minSize="28%" className="p-2">
                {timeline}
              </ResizablePanel>
              <ResizableHandle withHandle />
              <ResizablePanel defaultSize="58%" minSize="30%">
                <div className="h-full overflow-y-auto p-4">
                  {current ? (
                    <StepDetail runId={runId} step={current} />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Select a step to see its arguments and output.
                    </p>
                  )}
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          ) : (
            <>
              {timeline}
              <Sheet open={sheetOpen && current !== null} onOpenChange={setSheetOpen}>
                <SheetContent
                  side={mobile ? "bottom" : "right"}
                  className={mobile ? "h-[100dvh] max-h-[100dvh]" : "w-full sm:max-w-xl"}
                >
                  <SheetHeader>
                    <SheetTitle>
                      Event {current ? allSteps.indexOf(current) + 1 : ""} of {allSteps.length}
                    </SheetTitle>
                    <SheetDescription>Arguments and output</SheetDescription>
                  </SheetHeader>
                  <div className="min-h-0 overflow-y-auto px-4 pb-6">
                    {current && <StepDetail runId={runId} step={current} />}
                  </div>
                </SheetContent>
              </Sheet>
            </>
          )}
        </TabsContent>
        <TabsContent value="diff">
          {!data.has_patch ? (
            <p className="text-sm text-muted-foreground">
              No patch yet. It appears here when the run finishes.
            </p>
          ) : patch.isPending ? (
            <p className="text-sm text-muted-foreground">Loading patch…</p>
          ) : patch.isError ? (
            <p role="alert" className="text-sm text-bad">
              Couldn't load the patch.{" "}
              <Button variant="link" className="h-auto p-0" onClick={() => void patch.refetch()}>
                Retry
              </Button>
            </p>
          ) : (
            <DiffView patch={patch.data} />
          )}
        </TabsContent>
        <TabsContent value="tests">
          <TestsPanel run={data} />
        </TabsContent>
        <TabsContent value="summary">
          <SummaryPanel run={data} steps={allSteps} />
        </TabsContent>
        <TabsContent value="safety">
          <SafetyPanel run={data} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
