"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { mode } from "app-mode";
import { useEffect, useRef, useState } from "react";

import { describeStep } from "@/components/runs/step-meta";
import type { RunDetail, Step } from "@/lib/api/types";
import type { StreamState } from "@/lib/sse";
import { STATUS } from "@/lib/status";

function mergeStep(steps: Step[] | undefined, step: Step): Step[] {
  const list = steps ?? [];
  if (list.some((s) => s.idx === step.idx)) return list;
  const last = list.at(-1);
  return !last || last.idx < step.idx ? [...list, step] : [...list, step].sort((a, b) => a.idx - b.idx);
}

const ANNOUNCE_EVERY_MS = 5000;

/** Run detail and steps, kept live over the run's stream while it is active. */
export function useRun(runId: string) {
  const qc = useQueryClient();
  const run = useQuery({ queryKey: ["run", runId], queryFn: () => mode.data.getRun(runId) });
  const steps = useQuery({ queryKey: ["steps", runId], queryFn: () => mode.data.listSteps(runId) });
  const [stream, setStream] = useState<StreamState>("closed");
  const [announcement, setAnnouncement] = useState("");
  const lastAnnounce = useRef(0);

  const active = run.data ? STATUS[run.data.status].active : false;
  const ready = steps.isSuccess;

  useEffect(() => {
    if (!active || !ready) return;
    const ctrl = new AbortController();
    const after = qc.getQueryData<Step[]>(["steps", runId])?.at(-1)?.idx ?? -1;
    void mode.data.streamRun(runId, {
      after,
      signal: ctrl.signal,
      onState: setStream,
      onEvent: (e) => {
        if (e.event === "step") {
          qc.setQueryData<Step[]>(["steps", runId], (prev) => mergeStep(prev, e.data));
          // Screen readers get a summary at most every few seconds, not every step.
          const now = Date.now();
          if (now - lastAnnounce.current > ANNOUNCE_EVERY_MS) {
            lastAnnounce.current = now;
            setAnnouncement(`Step ${e.data.idx + 1}: ${describeStep(e.data)}`);
          }
        } else if (e.event === "budget") {
          const b = e.data;
          qc.setQueryData<RunDetail>(["run", runId], (prev) =>
            prev ? { ...prev, steps: b.steps ?? prev.steps, cost_usd: b.cost_usd ?? prev.cost_usd } : prev,
          );
        } else {
          void qc.invalidateQueries({ queryKey: ["run", runId] });
          if (e.event === "done") {
            void qc.invalidateQueries({ queryKey: ["steps", runId] });
            void qc.invalidateQueries({ queryKey: ["runs"] });
            setAnnouncement(`Run finished: ${STATUS[e.data.status]?.label ?? e.data.status}`);
          }
        }
      },
    });
    return () => ctrl.abort();
  }, [active, ready, runId, qc]);

  return { run, steps, stream: active ? stream : ("closed" as const), announcement };
}
