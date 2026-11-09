"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, unwrap, type RunDetail, type Step } from "@/lib/api/client";
import { streamEvents, type StreamState } from "@/lib/sse";
import { STATUS } from "@/lib/status";
import { describeStep } from "@/components/runs/step-meta";

async function fetchAllSteps(runId: string): Promise<Step[]> {
  const out: Step[] = [];
  let cursor = -1;
  for (;;) {
    const page = await unwrap(
      api.GET("/api/runs/{run_id}/steps", {
        params: { path: { run_id: runId }, query: { cursor, limit: 1000 } },
      }),
    );
    out.push(...page.items);
    if (!page.next_cursor) return out;
    cursor = Number(page.next_cursor);
  }
}

function mergeStep(steps: Step[] | undefined, step: Step): Step[] {
  const list = steps ?? [];
  if (list.some((s) => s.idx === step.idx)) return list;
  const last = list.at(-1);
  return !last || last.idx < step.idx ? [...list, step] : [...list, step].sort((a, b) => a.idx - b.idx);
}

const ANNOUNCE_EVERY_MS = 5000;

/** Run detail + steps, kept live over SSE while the run is active. */
export function useRun(runId: string) {
  const qc = useQueryClient();
  const run = useQuery({
    queryKey: ["run", runId],
    queryFn: () => unwrap(api.GET("/api/runs/{run_id}", { params: { path: { run_id: runId } } })),
  });
  const steps = useQuery({ queryKey: ["steps", runId], queryFn: () => fetchAllSteps(runId) });
  const [stream, setStream] = useState<StreamState>("closed");
  const [announcement, setAnnouncement] = useState("");
  const lastAnnounce = useRef(0);

  const active = run.data ? STATUS[run.data.status].active : false;
  const ready = steps.isSuccess;

  useEffect(() => {
    if (!active || !ready) return;
    const ctrl = new AbortController();
    const initialAfter = qc.getQueryData<Step[]>(["steps", runId])?.at(-1)?.idx ?? -1;
    void streamEvents({
      url: (after) => `/api/runs/${runId}/steps/stream?after=${after}`,
      initialAfter,
      signal: ctrl.signal,
      onState: setStream,
      isTerminal: (m) => m.event === "done",
      onMessage: (msg) => {
        const data: unknown = JSON.parse(msg.data);
        if (msg.event === "step") {
          const step = data as Step;
          qc.setQueryData<Step[]>(["steps", runId], (prev) => mergeStep(prev, step));
          // Screen readers get a summary at most every few seconds, not every step.
          const now = Date.now();
          if (now - lastAnnounce.current > ANNOUNCE_EVERY_MS) {
            lastAnnounce.current = now;
            setAnnouncement(`Step ${step.idx + 1}: ${describeStep(step)}`);
          }
        } else if (msg.event === "budget") {
          const b = data as { steps?: number; cost_usd?: string };
          qc.setQueryData<RunDetail>(["run", runId], (prev) =>
            prev ? { ...prev, steps: b.steps ?? prev.steps, cost_usd: b.cost_usd ?? prev.cost_usd } : prev,
          );
        } else if (msg.event === "status" || msg.event === "done") {
          void qc.invalidateQueries({ queryKey: ["run", runId] });
          if (msg.event === "done") {
            void qc.invalidateQueries({ queryKey: ["steps", runId] });
            const status = (data as { status?: string }).status;
            setAnnouncement(
              `Run finished: ${status ? (STATUS[status as keyof typeof STATUS]?.label ?? status) : "done"}`,
            );
          }
        }
      },
    });
    return () => ctrl.abort();
  }, [active, ready, runId, qc]);

  return { run, steps, stream: active ? stream : ("closed" as const), announcement };
}
